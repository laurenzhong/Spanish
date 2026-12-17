import { z } from "zod";

export const wordExplanationSchema = z.object({
  partOfSpeech: z.string().trim().min(1).max(120),
  meaning: z.string().trim().min(1).max(500),
  contextualMeaning: z.string().trim().min(1).max(700),
  example: z.string().trim().min(1).max(500),
});

const chineseText = z.string().trim().min(1).max(500).regex(/\p{Script=Han}/u);
const conjugation = z.object({
  infinitive: z.string().trim().min(1).max(80).regex(/^(?:ir|[a-záéíóúüñ]+(?:ar|er|ir|ír))(?:se)?$/u),
  reason: chineseText,
}).strict();

// Clients extract only teaching fields from the response, which also carries provider metadata.
export const articleExplanationSchema = wordExplanationSchema.extend({
  exampleTranslation: chineseText,
  conjugation: conjugation.nullable(),
});

export const articleSentenceExplanationSchema = articleExplanationSchema.extend({ conjugation: z.null() });

export type ExplanationFields = z.infer<typeof wordExplanationSchema> | z.infer<typeof articleExplanationSchema>;
