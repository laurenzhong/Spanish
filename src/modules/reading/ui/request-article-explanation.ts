import { z } from "zod";
import type { WordExplanationInput } from "@/src/modules/providers/word-explanation";
import { articleExplanationSchema, articleSentenceExplanationSchema } from "@/src/modules/providers/word-explanation/article-explanation";

export type ArticleExplanation = z.infer<typeof articleExplanationSchema>;

const failure = z.object({
  code: z.string().optional(),
  message: z.string().min(1).max(500).optional(),
  retryable: z.boolean().optional(),
  details: z.object({
    retryAfterSeconds: z.number().int().positive().max(86_400).optional(),
    reason: z.string().optional(),
  }).optional(),
});

export class ArticleExplanationError extends Error {
  constructor(
    message = "解释暂时无法生成，请稍后重试。",
    readonly retryAt = 0,
    readonly retryable = true,
  ) {
    super(message);
  }
}

function responseError(response: Response, raw: unknown): ArticleExplanationError {
  const error = failure.safeParse(raw).data;
  const header = Number(response.headers.get("retry-after"));
  const wait = error?.details?.retryAfterSeconds ??
    (Number.isInteger(header) && header > 0 && header <= 86_400 ? header : undefined);
  if (error?.details?.reason === "quota_exhausted") {
    // Avoid repeating a rejected request on each new word. Allow a fresh check later.
    return new ArticleExplanationError(error.message, Date.now() + (wait ?? 60) * 1000, false);
  }
  if (response.status === 429 || error?.code === "RATE_LIMITED") {
    return new ArticleExplanationError("AI 解释服务繁忙，请稍后重试。", Date.now() + (wait ?? 5) * 1000);
  }
  return new ArticleExplanationError(error?.message, 0, error?.retryable);
}

export async function requestArticleExplanation(
  input: WordExplanationInput,
  signal: AbortSignal,
  preview: (text: string) => void,
): Promise<ArticleExplanation> {
  const explanation = input.selectionType === "sentence" ? articleSentenceExplanationSchema : articleExplanationSchema;
  const response = await fetch("/api/v1/read/word-explanation", {
    method: "POST", credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...input, detail: "article" }), signal,
  });
  signal.throwIfAborted();
  if (!response.ok || !response.headers.get("content-type")?.includes("application/x-ndjson")) {
    const payload = await response.json().catch(() => null);
    signal.throwIfAborted();
    if (!response.ok || !payload?.data) throw responseError(response, payload?.error);
    return explanation.parse(payload.data);
  }
  if (!response.body) throw new ArticleExplanationError();
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal.addEventListener("abort", cancel, { once: true });
  const decoder = new TextDecoder();
  let buffer = "";
  let generated = "";
  let received = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      signal.throwIfAborted();
      received += chunk.value?.byteLength ?? 0;
      if (received > 100_000) throw new ArticleExplanationError();
      buffer += decoder.decode(chunk.value, { stream: !chunk.done });
      const lines = buffer.split("\n");
      buffer = chunk.done ? "" : lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line);
        if (event?.type === "error" || event?.error) throw responseError(response, event.error);
        if (event?.type === "done") return explanation.parse(event.explanation);
        if (event?.type === "delta" && typeof event.text === "string") {
          generated += event.text;
          preview(generated);
        }
      }
      if (chunk.done) throw new ArticleExplanationError("解释连接中断，请重试。");
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
