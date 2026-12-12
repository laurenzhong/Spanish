import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { configuredConversationProvider } from "@/src/modules/providers/conversation/configured-conversation";

import {
  ConversationProviderError,
  OpenAIConversationProvider,
  createOpenAIConversationProvider,
  type ConversationProviderInput,
} from "@/src/modules/providers/conversation/server";

const input: ConversationProviderInput = {
  userMessage: "Hoy he tenido un día difícil.",
  unansweredUserMessages: ["Me gusta leer.", "Hoy he tenido un día difícil."],
  recentMessages: [{ role: "character", content: "¿Cómo te ha ido?" }],
  rollingSummary: "Hablamos de fotografía y de los planes de esta semana.",
  openTopics: [{ topicKey: "daily:meal", label: "¿Qué comiste?", status: "answered", lastMentionedBy: "user", lastAnswer: "Una ensalada." }],
  openCommitments: [{ commitmentKey: "user:plan:puerto", owner: "user", statement: "Esta tarde voy al puerto a hacer fotos.", dueHint: "later-today", status: "open" }],
  character: {
    characterKey: "lucia",
    characterVersion: 1,
    displayName: "Lucía Martín",
    homeLocation: "Madrid",
    initiative: "balanced",
    tone: ["cercana", "natural"],
    topics: ["fotografía urbana", "Madrid"],
    facts: [{ factKey: "boundary.ai-identity", statement: "Soy un personaje de IA.", sensitivity: "normal", reveal: "direct" }],
  },
  relationshipStage: "familiar",
  relationshipSummary: "Hablamos de fotografía.",
  memories: [{ factKey: "interest.preference", category: "interest", content: "la fotografía", confidence: 0.9, sensitivity: "normal", shareScope: "private" }],
  teachingOpportunity: null,
};

function response(body: unknown, status = 200, headers: HeadersInit = { "x-request-id": "oa-chat-123" }): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("OpenAIConversationProvider", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("scopes the Lucía override and uses the dedicated key only on the official service", async () => {
    vi.stubEnv("LUCIA_CONVERSATION_PROVIDER", "deepseek");
    vi.stubEnv("CONVERSATION_PROVIDER", "openai");
    vi.stubEnv("OPENAI_API_ENDPOINT", "https://other.example/v1/responses");
    vi.stubEnv("OPENAI_API_KEY", "other-key");
    vi.stubEnv("DEEPSEEK_API_KEY", "dedicated");
    const fetch = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>().mockResolvedValue(response({
      choices: [{ finish_reason: "stop", message: { content: "¿Qué tal?", reasoning_content: "hidden" } }],
    }));
    vi.stubGlobal("fetch", fetch);
    const selected = configuredConversationProvider("lucia");
    expect(configuredConversationProvider("mateo")?.name).toBe("openai");
    await expect(selected?.provider.generate(input)).resolves.toMatchObject({
      text: "¿Qué tal?", provider: "deepseek", modelVersion: "deepseek-flash",
    });
    const [url, request] = fetch.mock.calls[0]!;
    expect(url).toBe("https://api.deepseek.com/v1/chat/completions");
    expect(request?.redirect).toBe("error");
    expect(request?.headers).toMatchObject({ authorization: "Bearer dedicated" });
    expect(JSON.parse(String(request?.body))).toMatchObject({
      model: "deepseek-flash", reasoning_effort: "high", stream: false, max_tokens: 4896,
      messages: [{ role: "system" }, { role: "user" }],
    });
  });

  it.each(["", "https://api.openai.com/v1/responses", "https://api.deepseek.com.invalid/v1", "https://api.deepseek.com@other.test/v1", "http://api.deepseek.com/v1"])(
    "refuses an unpaired legacy credential and cross-provider fallback for %s", (endpoint) => {
      vi.stubEnv("LUCIA_CONVERSATION_PROVIDER", "deepseek");
      vi.stubEnv("OPENAI_API_KEY", "other-key");
      vi.stubEnv("DEEPSEEK_API_KEY", "");
      vi.stubEnv("MINIMAX_API_KEY", "other-key");
      vi.stubEnv("OPENAI_API_ENDPOINT", endpoint);
      expect(configuredConversationProvider("lucia")).toBeUndefined();
    },
  );

  it("keeps explicitly paired legacy DeepSeek credentials and rejects incomplete text", async () => {
    vi.stubEnv("CONVERSATION_PROVIDER", "deepseek");
    vi.stubEnv("OPENAI_API_ENDPOINT", "https://api.deepseek.com/v1/");
    vi.stubEnv("OPENAI_API_KEY", "legacy-key");
    vi.stubEnv("OPENAI_CONVERSATION_MODEL", "deepseek-flash");
    vi.stubEnv("DEEPSEEK_API_KEY", "");
    const fetch = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>().mockResolvedValue(response({
      choices: [{ finish_reason: "length", message: { content: "incomplete" } }],
    }));
    vi.stubGlobal("fetch", fetch);
    const selected = configuredConversationProvider("lucia");
    await expect(selected?.provider.generate(input)).rejects.toMatchObject({ code: "provider-response-invalid" });
    expect(fetch.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "Bearer legacy-key" });
  });

  it("keeps proactive morning guidance in Spanish and forbids copying English from the instructions", async () => {
    let body: Record<string, unknown> = {};
    const provider = new OpenAIConversationProvider({
      apiKey: "test-key",
      fetchImplementation: vi.fn(async (_url, init) => {
        body = JSON.parse(String(init?.body));
        return response({ output_text: "Me acabo de despertar." });
      }),
    });
    await provider.generate({ ...input, inputKind: "proactive", userMessage: "", dailyState: "waking" });
    const instructions = String(body.instructions);
    expect(instructions).toContain("Me acabo de despertar");
    expect(instructions).not.toContain("such as waking up");
    expect(instructions).toContain("never copy an English word or phrase");
  });

  it("sends provider-neutral context through the Responses API and maps output text", async () => {
    let request: RequestInit | undefined;
    const fetchImplementation = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      request = init;
      return response({ output_text: "Lo siento. ¿Quieres contarme qué ha pasado?" });
    });
    const clock = vi.fn<() => number>().mockReturnValueOnce(1000).mockReturnValueOnce(1042);
    const provider = new OpenAIConversationProvider({ apiKey: "test-openai-key", modelVersion: "gpt-5.6-sol", endpoint: "https://openai.test/v1/responses", fetchImplementation, clock });

    await expect(provider.generate(input)).resolves.toEqual({
      text: "Lo siento. ¿Quieres contarme qué ha pasado?",
      provider: "openai",
      modelVersion: "gpt-5.6-sol",
      providerRequestId: "oa-chat-123",
      latencyMs: 42,
      estimatedCostMicros: null,
    });
    const body = JSON.parse(String(request?.body)) as Record<string, unknown>;
    expect(request?.method).toBe("POST");
    expect((request?.headers as Record<string, string>).authorization).toBe("Bearer test-openai-key");
    expect(body.model).toBe("gpt-5.6-sol");
    expect(body.stream).toBe(false);
    expect(JSON.stringify(body)).toContain(input.userMessage);
    expect(JSON.parse(body.input as string).unansweredUserMessages).toEqual(input.unansweredUserMessages);
    expect(JSON.stringify(body)).toContain("la fotografía");
    expect(JSON.stringify(body)).toContain("daily:meal");
    expect(JSON.stringify(body)).toContain("puerto");
    expect(JSON.stringify(body)).not.toContain("test-openai-key");
  });

  it("keeps the latest declarative update and chronological history distinct from character rules", async () => {
    let body: Record<string, unknown> = {};
    const latest = "Por la tarde me fui a currar.";
    const history = [
      { role: "character" as const, content: "¿Prefieres pasear o tomar un café?", sentAt: "2026-10-16T08:18:00Z" },
      { role: "user" as const, content: "Sí, hoy es fin de semana.", sentAt: "2026-10-16T08:24:00Z" },
    ];
    const character = { ...input.character, responseStyle: ["responde primero a lo que la otra persona quiso decir"] };
    const provider = new OpenAIConversationProvider({ apiKey: "test-key", fetchImplementation: vi.fn(async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return response({ output_text: "Vaya, currando en finde." });
    }) });
    await provider.generate({ ...input, userMessage: latest, recentMessages: history, character });
    const sent = JSON.parse(body.input as string);
    expect(sent.userMessage).toBe(latest);
    expect(sent.recentMessages).toEqual(history);
    // A work update does not invite a return to the character's hobbies.
    expect(sent.character).toEqual({ ...character, topics: [] });
    expect(character.topics).toEqual(["fotografía urbana", "Madrid"]);
    expect(sent.openCommitments).toEqual(input.openCommitments);
  });

  it("extracts text blocks when output_text is absent", async () => {
    const provider = new OpenAIConversationProvider({
      apiKey: "test-key",
      fetchImplementation: vi.fn(async () => response({ output: [{ type: "message", content: [{ type: "output_text", text: "Hola.", annotations: [], logprobs: [], phase: "final_answer" }] }] })),
    });
    await expect(provider.generate(input)).resolves.toMatchObject({ text: "Hola.", provider: "openai" });
  });

  it("rejects missing configuration and malformed output", async () => {
    const noKey = new OpenAIConversationProvider({ apiKey: " ", fetchImplementation: vi.fn() });
    await expect(noKey.generate(input)).rejects.toMatchObject({ code: "provider-auth-failed", retryable: false });
    const malformed = new OpenAIConversationProvider({ apiKey: "test-key", fetchImplementation: vi.fn(async () => response({ output: [] })) });
    await expect(malformed.generate(input)).rejects.toMatchObject({ code: "provider-response-invalid", retryable: false });
  });

  it.each([
    [401, "provider-auth-failed", false],
    [429, "provider-rate-limited", true],
    [503, "provider-unavailable", true],
  ] as const)("maps HTTP %i to %s", async (status, code, retryable) => {
    const provider = new OpenAIConversationProvider({ apiKey: "test-key", fetchImplementation: vi.fn(async () => response({ error: "provider secret" }, status)) });
    await expect(provider.generate(input)).rejects.toMatchObject({ code, retryable });
  });

  it("maps timeout and caller cancellation", async () => {
    const fetchImplementation = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        if (init?.signal?.aborted) { reject(new Error("aborted")); return; }
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }));
    const timeoutProvider = new OpenAIConversationProvider({ apiKey: "test-key", timeoutMs: 5, fetchImplementation });
    await expect(timeoutProvider.generate(input)).rejects.toMatchObject({ code: "provider-timeout", retryable: true });
    const controller = new AbortController();
    controller.abort();
    const cancelledProvider = new OpenAIConversationProvider({ apiKey: "test-key", fetchImplementation });
    await expect(cancelledProvider.generate(input, { signal: controller.signal })).rejects.toMatchObject({ code: "provider-cancelled", retryable: false });
  });

  it("loads server configuration through its factory", async () => {
    vi.stubEnv("OPENAI_API_KEY", "env-key");
    vi.stubEnv("OPENAI_API_ENDPOINT", "https://env.test/responses");
    vi.stubEnv("OPENAI_CONVERSATION_MODEL", "gpt-5.6-sol");
    const fetchImplementation = vi.fn(async (url: RequestInfo | URL) => {
      void url;
      return response({ output_text: "Hola." });
    });
    const provider = createOpenAIConversationProvider({ fetchImplementation });
    await provider.generate(input);
    expect(fetchImplementation.mock.calls[0]?.[0]).toBe("https://env.test/responses");
    vi.unstubAllEnvs();
  });

  it("keeps the default endpoint when the configured value is blank", async () => {
    vi.stubEnv("OPENAI_API_KEY", "env-key");
    vi.stubEnv("OPENAI_API_ENDPOINT", "");
    const fetchImplementation = vi.fn(async (url: RequestInfo | URL) => {
      void url;
      return response({ output_text: "Hola." });
    });
    const provider = createOpenAIConversationProvider({ fetchImplementation });
    await provider.generate(input);
    expect(fetchImplementation.mock.calls[0]?.[0]).toBe("https://api.openai.com/v1/responses");
    vi.unstubAllEnvs();
  });

  it("exposes stable typed errors", () => {
    const error = new ConversationProviderError("provider-unavailable", "temporary", true);
    expect(error).toMatchObject({ code: "provider-unavailable", retryable: true });
  });
});
