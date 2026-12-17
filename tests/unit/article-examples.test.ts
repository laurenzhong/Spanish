import { describe, expect, it } from "vitest";

import type { TatoebaExample } from "@/src/modules/lexicon-corpus/application/tatoeba-examples";
import { articleExamples } from "@/src/modules/reading/application/article-examples";

const pair = {
  text: "Prefiero café.", translation: "我更喜欢咖啡。",
  sentenceId: 1288279, translationId: 334987,
  sentenceOwner: "enteka", translationOwner: "fucongcong",
  sentenceLicense: "CC BY 2.0 FR", translationLicense: "CC BY 2.0 FR",
};
const source: TatoebaExample = { ...pair, matchedForm: "café", tags: ["script-hans"], isDirect: false, audio: null };

describe("article examples", () => {
  it("projects only glossary headwords from the article, preserving spelling and both credits", () => {
    const result = articleExamples([{ text: "¿CAFÉS?" }, { text: "cafetería" }], {
      cafe: [source], casa: [source], cafeteria: [source],
    });
    expect(result).toStrictEqual({ "café": [pair] });
  });

  it("keeps at most two distinct, complete pairs per headword in source order", () => {
    const second = {
      ...pair, text: "¿Bebéis café?", translation: "你喝咖啡吗？",
      sentenceId: 1395597, translationId: 924920, sentenceOwner: "Shishir", translationOwner: "Covered",
    };
    const result = articleExamples([{ text: "Café café" }], {
      cafe: [
        { ...source, sentenceOwner: null }, source, source,
        { ...source, ...second }, { ...source, sentenceId: 4 },
      ],
    });
    expect(result).toStrictEqual({ "café": [pair, second] });
  });

  it("omits missing, untranslated or uncredited examples and unsupported licences", () => {
    const invalid: Partial<TatoebaExample>[] = [
      { text: " " }, { translation: "" }, { translation: "Coffee" },
      { sentenceId: 0 }, { translationId: 1.5 },
      { sentenceOwner: " " }, { translationOwner: null },
      { sentenceLicense: null }, { translationLicense: "unknown" },
    ];
    expect(articleExamples([{ text: "Café casa" }], {
      cafe: invalid.map((override) => ({ ...source, ...override })),
    })).toStrictEqual({});
  });
});
