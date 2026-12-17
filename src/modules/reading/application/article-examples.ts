import type { TatoebaExampleAsset } from "@/src/modules/lexicon-corpus/application/tatoeba-examples";
import { articleWord, localArticleEntry } from "../domain/article-dictionary";
import { normalizeGlossarySurface } from "../domain/common-glossary";

export type ArticleExample = Readonly<{
  text: string;
  translation: string;
  sentenceId: number;
  translationId: number;
  sentenceOwner: string;
  translationOwner: string;
  sentenceLicense: string;
  translationLicense: string;
}>;
export type ArticleExamples = Readonly<Record<string, readonly ArticleExample[]>>;

function supportedLicense(license: string | null): license is "CC BY 2.0 FR" | "CC0 1.0" {
  return license === "CC BY 2.0 FR" || license === "CC0 1.0";
}

// Keep the server-side asset and its audio metadata out of the reader payload.
export function articleExamples(
  segments: readonly { text: string }[],
  examples: TatoebaExampleAsset["examples"],
): ArticleExamples {
  const matches: Record<string, ArticleExample[]> = {};
  for (const segment of segments) {
    for (const token of segment.text.split(/\s+/u)) {
      const entry = localArticleEntry(articleWord(token));
      if (!entry || Object.hasOwn(matches, entry.headword)) continue;
      const selected: ArticleExample[] = [];
      for (const example of examples[normalizeGlossarySurface(entry.headword)] ?? []) {
        const { text, translation, sentenceId, translationId, sentenceOwner, translationOwner, sentenceLicense, translationLicense } = example;
        if (!text.trim() || !/\p{Script=Han}/u.test(translation)) continue;
        if (!Number.isSafeInteger(sentenceId) || sentenceId < 1 || !Number.isSafeInteger(translationId) || translationId < 1) continue;
        if (!sentenceOwner?.trim() || !translationOwner?.trim()) continue;
        if (!supportedLicense(sentenceLicense) || !supportedLicense(translationLicense)) continue;
        if (selected.some((pair) => pair.sentenceId === sentenceId)) continue;
        selected.push({ text, translation, sentenceId, translationId, sentenceOwner, translationOwner, sentenceLicense, translationLicense });
        if (selected.length === 2) break;
      }
      if (selected.length) matches[entry.headword] = selected;
    }
  }
  return matches;
}
