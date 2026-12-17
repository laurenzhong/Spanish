import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  MiniMaxWordExplanationProvider,
  createMiniMaxWordExplanationProvider,
} from "@/src/modules/providers/word-explanation/server";
import type { WordExplanationInput } from "@/src/modules/providers/word-explanation";

const input: WordExplanationInput = {
  word: "café",
  context: "Nos vemos en el café mañana.",
  locale: "es-ES",
};

const sentenceInput: WordExplanationInput = {
  word: "Después de clase, Marta entra en una cafetería.",
  context: "Después de clase, Marta entra en una cafetería.",
  locale: "es-ES",
  selectionType: "sentence",
};

const articleInput: WordExplanationInput = {
  word: "fue", context: "Marta ⟦fue⟧ a clase ayer.", locale: "es-ES", selectionType: "word", detail: "article",
};
const articleResult = {
  partOfSpeech: "动词",
  meaning: "去",
  contextualMeaning: "玛尔塔昨天去上课了。",
  example: "Mi amiga fue a Madrid.",
  exampleTranslation: "我朋友去了马德里。",
  conjugation: {
    infinitive: "ir",
    reason: "a clase 表示去向，所以用 ir。主语 Marta 是第三人称单数，ayer 表明动作已结束，用直陈式简单过去时。",
  },
};

function response(body: unknown, status = 200, headers: HeadersInit = { "x-request-id": "mmx-word-123" }): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function streamResponse(chunks: string[], headers: HeadersInit = { "x-request-id": "mmx-stream-123" }): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers });
}

function successResponse() {
  return {
    content: [{ type: "text", text: JSON.stringify({
      partOfSpeech: "名词",
      meaning: "咖啡；也可以指喝咖啡的场所",
      contextualMeaning: "这里指见面的咖啡馆，而不是饮料本身。",
      example: "Nos vemos en el café mañana.",
    }) }],
  };
}

describe("MiniMaxWordExplanationProvider", () => {
  it("requests a bilingual example and the selected verb's contextual conjugation in one article call", async () => {
    let request: RequestInit | undefined;
    const fetchImplementation = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      request = init;
      return response({ content: [{ type: "text", text: JSON.stringify(articleResult) }] });
    });
    const provider = new MiniMaxWordExplanationProvider({ apiKey: "test-key", fetchImplementation });
    await expect(provider.explain(articleInput)).resolves.toMatchObject({ ...articleResult, provider: "minimax" });
    expect(fetchImplementation).toHaveBeenCalledOnce();
    const body = JSON.parse(String(request?.body));
    expect(body.system).toContain("exampleTranslation");
    expect(body.system).toContain("infinitive");
    expect(body.system).toContain("reason");
    expect(body.system).toContain("⟦");
    expect(JSON.parse(body.messages[0].content[0].text)).toMatchObject({
      word: "fue", context: articleInput.context, selectionType: "word",
    });
  });

  it("only completes a streamed article explanation with a validated bilingual pair", async () => {
    const result = {
      partOfSpeech: "动词", meaning: "笑", contextualMeaning: "安娜很爱笑。",
      example: "Se ríe mucho.", exampleTranslation: "她很爱笑。",
      conjugation: { infinitive: "reírse", reason: "Ana 是单数主语，描述现在的习惯，用直陈式现在时第三人称单数。" },
    };
    const payload = JSON.stringify(result);
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key",
      fetchImplementation: async () => streamResponse([
        'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","text":"PRIVATE_REASONING"}}\n\n',
        ...[payload.slice(0, 30), payload.slice(30)].map((text) =>
          "data: " + JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } }) + "\n\n"),
        'data: {"type":"message_stop"}\n\n',
      ]),
    });
    const events = [];
    for await (const event of provider.explainStream({ ...articleInput, word: "ríe", context: "Ana se ⟦ríe⟧ mucho." })) events.push(event);
    expect(JSON.stringify(events)).not.toContain("PRIVATE_REASONING");
    expect(events.at(-1)).toMatchObject({ type: "done", explanation: result });
  });

  it("never emits a successful article completion when the stream has only the legacy fields", async () => {
    const text = successResponse().content[0].text;
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key", fetchImplementation: async () => streamResponse([
        "data: " + JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } }) + "\n\n",
        'data: {"type":"message_stop"}\n\n',
      ]),
    });
    const events: string[] = [];
    const consume = async () => { for await (const event of provider.explainStream({ ...input, detail: "article" })) events.push(event.type); };
    await expect(consume()).rejects.toMatchObject({ code: "provider-response-invalid" });
    expect(events).toEqual(["delta"]);
  });

  it.each([input, sentenceInput])("allows a translated example without a conjugation for $word", async (selection) => {
    const value = { ...JSON.parse(successResponse().content[0].text), exampleTranslation: "我们明天在咖啡馆见。", conjugation: null };
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key", fetchImplementation: async () => response({ content: [{ type: "text", text: JSON.stringify(value) }] }),
    });
    await expect(provider.explain({ ...selection, detail: "article" })).resolves.toMatchObject(value);
  });

  it.each([
    { exampleTranslation: undefined },
    { exampleTranslation: "Spanish only" },
    { exampleTranslation: "文".repeat(501) },
    { conjugation: undefined },
    { conjugation: { infinitive: "fue", reason: "第三人称单数。" } },
    { conjugation: { infinitive: "ir", reason: "no Chinese" } },
    { conjugation: { infinitive: "ir" } },
    { conjugation: { ...articleResult.conjugation, extra: true } },
    { extra: true },
  ])("rejects incomplete or invalid article fields (case %#)", async (override) => {
    const text = JSON.stringify({ ...articleResult, ...override });
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key", fetchImplementation: async () => response({ content: [{ type: "text", text }] }),
    });
    await expect(provider.explain(articleInput)).rejects.toMatchObject({ code: "provider-response-invalid" });
  });

  it("rejects conjugations for sentence selections and preserves the four-field default contract", async () => {
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key", fetchImplementation: async () => response({ content: [{ type: "text", text: JSON.stringify(articleResult) }] }),
    });
    await expect(provider.explain({ ...sentenceInput, detail: "article" })).rejects.toMatchObject({ code: "provider-response-invalid" });
    await expect(provider.explain(input)).rejects.toMatchObject({ code: "provider-response-invalid" });
  });

  it("sends the word and sentence context without exposing secrets in the result", async () => {
    let request: RequestInit | undefined;
    const fetchImplementation = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      request = init;
      return response(successResponse());
    });
    const clock = vi.fn<() => number>().mockReturnValueOnce(1000).mockReturnValueOnce(1042);
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-minimax-key",
      endpoint: "https://minimax.test/anthropic/v1/messages",
      fetchImplementation,
      clock,
    });

    await expect(provider.explain(input)).resolves.toMatchObject({
      partOfSpeech: "名词",
      contextualMeaning: "这里指见面的咖啡馆，而不是饮料本身。",
      provider: "minimax",
      modelVersion: "MiniMax-M3",
      providerRequestId: "mmx-word-123",
      latencyMs: 42,
    });
    const body = JSON.parse(String(request?.body)) as Record<string, unknown>;
    expect(request?.method).toBe("POST");
    expect((request?.headers as Record<string, string>)["x-api-key"]).toBe("test-minimax-key");
    expect(body.model).toBe("MiniMax-M3");
    expect(JSON.stringify(body)).toContain(input.word);
    expect(JSON.stringify(body)).toContain(input.context);
  });

  it("rejects missing configuration and malformed output", async () => {
    const noKey = new MiniMaxWordExplanationProvider({ apiKey: " ", fetchImplementation: vi.fn() });
    await expect(noKey.explain(input)).rejects.toMatchObject({ code: "provider-auth-failed", retryable: false });

    const malformed = new MiniMaxWordExplanationProvider({
      apiKey: "test-key",
      fetchImplementation: vi.fn(async () => response({ content: [{ type: "text", text: "not json" }] })),
    });
    await expect(malformed.explain(input)).rejects.toMatchObject({ code: "provider-response-invalid", retryable: false });
  });

  it("marks sentence selections in the prompt", async () => {
    let request: RequestInit | undefined;
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-minimax-key",
      endpoint: "https://minimax.test/anthropic/v1/messages",
      fetchImplementation: vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        request = init;
        return response(successResponse());
      }),
    });

    await provider.explain(sentenceInput);
    const body = JSON.parse(String(request?.body)) as { messages?: Array<{ content?: Array<{ text?: string }> }> };
    const prompt = body.messages?.[0]?.content?.[0]?.text ?? "";
    expect(prompt).toContain('"selectionType":"sentence"');
    expect(prompt).toContain('"task":"explain_sentence"');
  });

  it("streams MiniMax deltas and validates the final explanation", async () => {
    let request: RequestInit | undefined;
    const json = JSON.stringify({
      partOfSpeech: "名词",
      meaning: "咖啡",
      contextualMeaning: "这里指咖啡馆。",
      example: "Nos vemos en el café.",
    });
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key",
      fetchImplementation: vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        request = init;
        return streamResponse([
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { text: json.slice(0, 28) } })}\n\n`,
          `data: ${JSON.stringify({ type: "content_block_delta", delta: { text: json.slice(28) } })}\n\n`,
          "data: [DONE]\n\n",
        ]);
      }),
    });

    const events = [];
    for await (const event of provider.explainStream(input)) events.push(event);
    expect((JSON.parse(String(request?.body)) as { stream?: boolean }).stream).toBe(true);
    expect(events.filter((event) => event.type === "delta").map((event) => event.type === "delta" ? event.text : "").join(""))
      .toBe(json);
    expect(events.at(-1)).toMatchObject({ type: "done", explanation: { meaning: "咖啡", provider: "minimax" } });
  });

  it.each(["max_tokens", "unexpected-eof"])("rejects %s without emitting successful completion", async (ending) => {
    const json = JSON.stringify({ partOfSpeech: "noun", meaning: "coffee", contextualMeaning: "cafe", example: "Un café." });
    const chunks = [`data: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: json } })}\n\n`];
    if (ending === "max_tokens") chunks.push(
      `data: ${JSON.stringify({ type: "message_delta", delta: { stop_reason: "max_tokens" } })}\n\n`,
      `data: ${JSON.stringify({ type: "message_stop" })}\n\n`,
    );
    const provider = new MiniMaxWordExplanationProvider({ apiKey: "test-key", fetchImplementation: vi.fn(async () => streamResponse(chunks)) });
    const events: Array<{ type: string }> = [];
    const consume = async () => { for await (const event of provider.explainStream(input)) events.push(event); };
    await expect(consume()).rejects.toMatchObject({ code: "provider-response-invalid" });
    expect(events.some((event) => event.type === "done")).toBe(false);
  });

  it("rejects malformed streams after collecting deltas", async () => {
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key",
      fetchImplementation: vi.fn(async () => streamResponse(["data: {\"delta\":{\"text\":\"not-json\"}}\n\n"])),
    });
    const consume = async () => {
      for await (const event of provider.explainStream(input)) void event;
    };
    await expect(consume()).rejects.toMatchObject({ code: "provider-response-invalid" });
  });

  it("maps timeout and caller cancellation for streaming requests", async () => {
    const pendingFetch = (signal?: AbortSignal) => new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    });
    const timeoutProvider = new MiniMaxWordExplanationProvider({ apiKey: "test-key", timeoutMs: 5, fetchImplementation: (_url, init) => pendingFetch(init?.signal ?? undefined) });
    const consumeTimeout = async () => { for await (const event of timeoutProvider.explainStream(input)) void event; };
    await expect(consumeTimeout()).rejects.toMatchObject({ code: "provider-timeout" });

    const caller = new AbortController();
    const cancelledProvider = new MiniMaxWordExplanationProvider({ apiKey: "test-key", timeoutMs: 1000, fetchImplementation: (_url, init) => pendingFetch(init?.signal ?? undefined) });
    const consumeCancelled = async () => { for await (const event of cancelledProvider.explainStream(input, { signal: caller.signal })) void event; };
    const promise = consumeCancelled();
    caller.abort();
    await expect(promise).rejects.toMatchObject({ code: "provider-cancelled" });
  });

  it.each([
    [401, "provider-auth-failed", false],
    [429, "provider-rate-limited", true],
    [503, "provider-unavailable", true],
  ] as const)("maps HTTP %i to %s", async (status, code, retryable) => {
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key",
      fetchImplementation: vi.fn(async () => response({ error: "provider secret" }, status)),
    });
    await expect(provider.explain(input)).rejects.toMatchObject({ code, retryable });
  });

  it.each([
    ["15", 15],
    ["Wed, 16 Dec 2026 10:00:12 GMT", 12],
    ["999999", 86_400],
    ["Wed, 16 Dec 2026 09:00:00 GMT", undefined],
    ["0", undefined],
    ["-7", undefined],
    ["2.5", undefined],
    ["invalid", undefined],
    [null, undefined],
  ] as const)("reports a bounded Retry-After for HTTP 429 (%s) without replaying", async (header, seconds) => {
    const fetchImplementation = vi.fn(async () => new Response("not JSON", {
      status: 429, headers: header === null ? {} : { "retry-after": header },
    }));
    const provider = new MiniMaxWordExplanationProvider({
      apiKey: "test-key", fetchImplementation, clock: () => Date.parse("2026-12-16T10:00:00Z"),
    });
    const expected = { code: "provider-rate-limited", retryable: true, retryAfterSeconds: seconds };
    await expect(provider.explain(input)).rejects.toMatchObject(expected);
    await expect(provider.explainStream(input)[Symbol.asyncIterator]().next()).rejects.toMatchObject(expected);
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it.each([
    { base_resp: { status_code: 1008 } },
    { error: { code: "2053" } },
    { error: { type: "rate_limit_error", message: "Limit reached (2056)" } },
    { code: 2067 },
    { error: { type: "insufficient_quota" } },
    { error: { message: "insufficient balance" } },
  ])("distinguishes explicit provider quota exhaustion on HTTP 429 (%j)", async (payload) => {
    const fetchImplementation = vi.fn(async () => response(
      { ...payload, request_id: "private-request" }, 429, { "retry-after": "4" },
    ));
    const provider = new MiniMaxWordExplanationProvider({ apiKey: "test-key", fetchImplementation });
    const expected = { code: "provider-quota-exhausted", retryable: false, retryAfterSeconds: 4 };
    await expect(provider.explain(input)).rejects.toMatchObject(expected);
    await expect(provider.explainStream(input)[Symbol.asyncIterator]().next()).rejects.toMatchObject(expected);
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["rate_limit_error", "private vendor diagnostic (1002)", "provider-rate-limited", 7],
    ["rate_limit_error", "private vendor diagnostic (1008)", "provider-quota-exhausted", 7],
    ["api_error", "private vendor diagnostic", "provider-response-invalid", undefined],
  ] as const)("stops and releases the stream on %s (%s), even after valid text", async (type, message, code, seconds) => {
    const cancel = vi.fn();
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const text = successResponse().content[0].text;
        const data = [
          { type: "content_block_delta", delta: { type: "text_delta", text } },
          { type: "error", error: { type, message } },
          { type: "message_stop" },
        ].map((event) => "data: " + JSON.stringify(event) + "\n\n").join("");
        controller.enqueue(new TextEncoder().encode(data));
      },
      cancel,
    });
    const fetchImplementation = vi.fn(async () => new Response(body, { headers: { "retry-after": "7" } }));
    const provider = new MiniMaxWordExplanationProvider({ apiKey: "test-key", fetchImplementation });
    const events: string[] = [];
    const consume = async () => { for await (const event of provider.explainStream(input)) events.push(event.type); };
    const result = consume();
    await expect(result).rejects.toMatchObject({ code, retryAfterSeconds: seconds });
    await expect(result).rejects.not.toThrow("private vendor diagnostic");
    expect(events).toEqual(["delta"]);
    expect(fetchImplementation).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  });

  it("loads endpoint and key from the server environment through its factory", async () => {
    vi.stubEnv("MINIMAX_API_KEY", "env-key");
    vi.stubEnv("MINIMAX_API_ENDPOINT", "https://env.test/messages");
    const fetchImplementation = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      void _url;
      void _init;
      return response(successResponse());
    });
    const provider = createMiniMaxWordExplanationProvider({ fetchImplementation });
    await provider.explain(input);
    const firstCall = fetchImplementation.mock.calls[0] as [RequestInfo | URL, RequestInit] | undefined;
    expect(firstCall?.[0]).toBe("https://env.test/messages");
    expect((firstCall?.[1]?.headers as Record<string, string>)["x-api-key"]).toBe("env-key");
    vi.unstubAllEnvs();
  });
});
