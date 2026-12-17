import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyRequestUser: vi.fn(),
  getCurrentUser: vi.fn(),
  explain: vi.fn(),
  explainStream: undefined as unknown,
}));

vi.mock("@/src/shared/auth/server", () => ({
  verifyRequestUser: mocks.verifyRequestUser,
  getCurrentUser: mocks.getCurrentUser,
}));
vi.mock("@/src/modules/providers/word-explanation/server", () => ({
  createMiniMaxWordExplanationProvider: () => ({ explain: mocks.explain, explainStream: mocks.explainStream }),
  WordExplanationError: class WordExplanationError extends Error {
    code: string;
    retryable: boolean;
    constructor(code: string, message: string, retryable: boolean) {
      super(message);
      this.code = code;
      this.retryable = retryable;
    }
  },
}));

import { POST } from "@/app/api/v1/read/word-explanation/route";

import { WordExplanationError } from "@/src/modules/providers/word-explanation";

const user = { id: "00000000-0000-4000-8000-000000000001" };

function request(body: unknown, init: { headers?: HeadersInit } = {}) {
  return new NextRequest("http://localhost/api/v1/read/word-explanation", {
    ...init,
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": "word_12345678", ...(init.headers ?? {}) },
    body: JSON.stringify(body),
  });
}

describe("word explanation route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.explainStream = undefined;
    mocks.verifyRequestUser.mockResolvedValue(user);
    mocks.explain.mockResolvedValue({
      partOfSpeech: "名词",
      meaning: "咖啡",
      contextualMeaning: "这里指咖啡馆。",
      example: "Nos vemos en el café.",
      provider: "minimax",
      modelVersion: "MiniMax-M3",
      providerRequestId: "request-1",
      latencyMs: 20,
      estimatedCostMicros: null,
    });
  });

  it("requires a session and validates input before calling MiniMax", async () => {
    mocks.verifyRequestUser.mockResolvedValue(null);
    const unauthorized = await POST(request({ word: "café", context: "Nos vemos en el café.", locale: "es-ES" }));
    expect(unauthorized.status).toBe(401);

    mocks.verifyRequestUser.mockResolvedValue(user);
    const invalid = await POST(request({ word: "", context: "", locale: "es-ES" }));
    expect(invalid.status).toBe(400);
    expect(mocks.explain).not.toHaveBeenCalled();
  });

  it("returns the validated MiniMax explanation with the request id", async () => {
    const response = await POST(request({ word: "café", context: "Nos vemos en el café.", locale: "es-ES" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-request-id")).toBe("word_12345678");
    await expect(response.json()).resolves.toMatchObject({ apiVersion: "v1", data: { modelVersion: "MiniMax-M3", contextualMeaning: "这里指咖啡馆。" } });
    expect(mocks.explain).toHaveBeenCalledWith(
      { word: "café", context: "Nos vemos en el café.", locale: "es-ES", selectionType: "word" },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("accepts only the explicit article detail option and forwards it to the provider", async () => {
    const body = { word: "fue", context: "Marta ⟦fue⟧ a clase ayer.", locale: "es-ES", selectionType: "word" };
    const invalid = await POST(request({ ...body, detail: "unknown" }));
    expect(invalid.status).toBe(400);
    expect(mocks.explain).not.toHaveBeenCalled();

    const fields = {
      exampleTranslation: "她去上课了。",
      conjugation: { infinitive: "ir", reason: "主语是 Marta，ayer 表示过去的动作，所以用直陈式简单过去时第三人称单数。" },
    };
    mocks.explain.mockResolvedValueOnce({
      partOfSpeech: "动词", meaning: "去", contextualMeaning: "昨天去上课了。", example: "Fue a clase.", ...fields,
    });
    const response = await POST(request({ ...body, detail: "article" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.explain).toHaveBeenCalledWith(
      { ...body, detail: "article" }, expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await expect(response.json()).resolves.toMatchObject({ data: fields });
  });

  it.each([true, false])("preserves the upstream wait without blaming the reader (stream=%s)", async (stream) => {
    const failure = new WordExplanationError("provider-rate-limited", "private upstream message", true, 17);
    if (stream) mocks.explainStream = async function* () { yield await Promise.reject(failure); };
    else mocks.explain.mockRejectedValueOnce(failure);

    const response = await POST(request({ word: "cafetería", context: "En la cafetería.", locale: "es-ES" }));
    expect(response.status).toBe(stream ? 200 : 429);
    if (!stream) expect(response.headers.get("retry-after")).toBe("17");
    const payload = await response.json();
    if (stream) expect(payload.type).toBe("error");
    expect(payload.error).toEqual({
      requestId: "word_12345678", code: "RATE_LIMITED", retryable: true,
      message: "AI 解释服务繁忙，请稍后重试。", details: { retryAfterSeconds: 17 },
    });
  });

  it.each([undefined, 180])("distinguishes exhausted provider quota and preserves the wait of %s", async (wait) => {
    mocks.explain.mockRejectedValueOnce(new WordExplanationError("provider-quota-exhausted", "private upstream message", false, wait));
    const response = await POST(request({ word: "cafetería", context: "En la cafetería.", locale: "es-ES" }));
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe(wait ? String(wait) : null);
    expect((await response.json()).error).toEqual({
      requestId: "word_12345678", code: "PROVIDER_UNAVAILABLE", retryable: false,
      message: "AI 解释服务的可用额度已用完，请等待额度恢复。",
      details: { reason: "quota_exhausted", retryAfterSeconds: wait },
    });
  });

  it("returns NDJSON deltas and a done event when the provider streams", async () => {
    mocks.explainStream = async function* () {
      yield { type: "delta", text: '{"meaning":"咖' } as const;
      yield { type: "delta", text: '啡"}' } as const;
      yield { type: "done", explanation: { meaning: "咖啡" } } as const;
    };
    const response = await POST(request({ word: "café", context: "Nos vemos en el café.", locale: "es-ES" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    const lines = (await response.text()).trim().split("\n").map((line) => JSON.parse(line) as { type?: string });
    expect(lines.map((line) => line.type)).toEqual(["delta", "delta", "done"]);
    expect(mocks.explain).not.toHaveBeenCalled();
  });
});
