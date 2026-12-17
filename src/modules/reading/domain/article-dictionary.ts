import { findCommonGlossaryEntry } from "./common-glossary";

export type ArticleDictionary = Readonly<Record<string, readonly string[]>>;

export function articleWord(text: string): string {
  return text.normalize("NFC").toLocaleLowerCase("es").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
}

// These noun/adjective entries can be verbs too, e.g. "Trabajo en casa".
// Accent folding also merges forms like "como" and "cómo". A glossary
// match alone cannot identify the verb or explain the selected inflection.
const verbHomographs = new Set(["trabajo", "casa", "calle", "libro", "comida", "cansado"]);

export function localArticleEntry(word: string) {
  const entry = findCommonGlossaryEntry(word);
  if (!entry || verbHomographs.has(entry.headword)) return null;
  if (entry.partOfSpeech.includes("动词") && word !== entry.headword) return null;
  return entry;
}

// ReaderParagraph counts the whitespace separators as tokens too. Mark the
// exact occurrence, since the same spelling can represent different verbs.
export function articleWordContext(paragraph: string, tokenIndex: number): string {
  const tokens = paragraph.split(/(\s+)/u);
  const start = tokens.slice(0, tokenIndex).join("").length;
  tokens[tokenIndex] = "⟦" + tokens[tokenIndex] + "⟧";
  const marked = tokens.join("");
  const offset = Math.max(0, Math.min(start - 900, marked.length - 2_000));
  return marked.slice(offset, offset + 2_000);
}

// Only ship exact matches from this article. Accent folding would mix e.g. té and te.
export function articleDictionary(
  segments: readonly { text: string }[],
  meanings: ArticleDictionary,
): ArticleDictionary {
  const matches: Record<string, readonly string[]> = {};
  for (const segment of segments) {
    for (const token of segment.text.split(/\s+/u)) {
      const word = articleWord(token);
      if (word && Object.hasOwn(meanings, word) && meanings[word].length) matches[word] = meanings[word];
    }
  }
  return matches;
}
