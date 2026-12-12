import "server-only";

import { DEFAULT_MINIMAX_TEXT_MODEL } from "../minimax/text-model";
import { defaultDeepSeekConversationModel, defaultOpenAIConversationModel } from "./openai-conversation";
import { createMiniMaxConversationProvider, createOpenAIConversationProvider } from "./server";
import type { CharacterReplyProvider } from "./conversation";

type ConfiguredConversation = Readonly<{
  provider: CharacterReplyProvider;
  name: "deepseek" | "openai" | "minimax";
  model: string;
}>;

/** The stream, manual proactive endpoint and scheduled runner share one selection policy. */
export function configuredConversationProvider(characterKey: string): ConfiguredConversation | undefined {
  const override = characterKey === "lucia" ? process.env.LUCIA_CONVERSATION_PROVIDER?.trim() : undefined;
  const name = (override || process.env.CONVERSATION_PROVIDER?.trim() || "minimax").toLowerCase();
  if (name === "minimax" && process.env.MINIMAX_API_KEY?.trim()) {
    return { name, model: DEFAULT_MINIMAX_TEXT_MODEL, provider: createMiniMaxConversationProvider() };
  }
  if (name === "openai" && process.env.OPENAI_API_KEY?.trim()) {
    const model = process.env.OPENAI_CONVERSATION_MODEL?.trim() || defaultOpenAIConversationModel;
    return { name, model, provider: createOpenAIConversationProvider({ providerName: name, modelVersion: model }) };
  }
  if (name !== "deepseek") return undefined;

  // Preview used the OpenAI-compatible interface. Only opt in to its old key
  // when the operator explicitly paired it with an official DeepSeek endpoint.
  const dedicatedKey = process.env.DEEPSEEK_API_KEY?.trim();
  const legacy = !dedicatedKey && /^https:\/\/api\.deepseek\.com(?:\/v1)?(?:\/chat\/completions)?\/?$/iu
    .test(process.env.OPENAI_API_ENDPOINT?.trim() ?? "");
  const apiKey = dedicatedKey || (legacy && process.env.OPENAI_API_KEY?.trim());
  if (!apiKey) return undefined;
  const model = process.env.DEEPSEEK_CONVERSATION_MODEL?.trim()
    || (legacy && process.env.OPENAI_CONVERSATION_MODEL?.trim()) || defaultDeepSeekConversationModel;
  const reasoningEffort = process.env.DEEPSEEK_REASONING_EFFORT?.trim().toLowerCase()
    || (legacy && process.env.OPENAI_REASONING_EFFORT?.trim().toLowerCase()) || "high";
  if (!/^deepseek-[a-z0-9.-]+$/iu.test(model)
      || (reasoningEffort !== "low" && reasoningEffort !== "medium" && reasoningEffort !== "high" && reasoningEffort !== "xhigh")) {
    return undefined;
  }
  const provider = createOpenAIConversationProvider({
    apiKey, providerName: name, modelVersion: model, apiStyle: "chat-completions", reasoningEffort,
  });
  return { name, model, provider };
}
