// @vitest-environment node
import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";

function schema(name: string) {
  return JSON.parse(readFileSync(`contracts/schemas/v1/${name}.schema.json`, "utf8"));
}

const input = { word: "tiene", context: "Marta tiene tiempo.", locale: "es-ES" };
const basic = {
  partOfSpeech: "动词", meaning: "有", contextualMeaning: "玛尔塔有时间。", example: "Luis tiene tiempo.",
  provider: "fake", modelVersion: "fixture", providerRequestId: null, latencyMs: 0, estimatedCostMicros: null,
};
const article = {
  ...basic, exampleTranslation: "路易斯有时间。",
  conjugation: { infinitive: "tener", reason: "主语 Marta 是第三人称单数，描述当前情况，用直陈式现在时。" },
};

describe("word explanation contract", () => {
  it("accepts the existing media request and the article detail mode only", () => {
    const validate = new Ajv2020().compile(schema("word-explanation-request"));
    expect(validate(input)).toBe(true);
    expect(validate({ ...input, detail: "article" })).toBe(true);
    expect(validate({ ...input, detail: "article", selectionType: "sentence", word: "a".repeat(121) })).toBe(true);
    expect(validate({ ...input, word: "a".repeat(121) })).toBe(false);
    expect(validate({ ...input, detail: "other" })).toBe(false);
    expect(validate({ ...input, userId: "not-client-owned" })).toBe(false);
  });

  it("validates the same bilingual explanation in a JSON response and a terminal frame", () => {
    const ajv = new Ajv2020({ strict: true }).addSchema(schema("api-error"));
    const contract = schema("word-explanation-response");
    const response = ajv.compile(contract);
    const frame = ajv.compile(schema("word-explanation-frame"));
    const detail = ajv.compile({ $ref: `${contract.$id}#/$defs/article` });
    expect(detail(basic)).toBe(false);
    expect(detail(article)).toBe(true);
    expect(detail({ ...article, conjugation: null })).toBe(true);
    for (const data of [basic, article, { ...article, conjugation: null }]) {
      expect(response({ apiVersion: "v1", data })).toBe(true);
      expect(frame({ type: "done", explanation: data })).toBe(true);
    }
    for (const invalid of [
      { ...basic, conjugation: null }, { ...basic, exampleTranslation: "例句" },
      { ...article, exampleTranslation: article.example },
      { ...article, conjugation: { ...article.conjugation, infinitive: "tiene" } },
      { ...article, conjugation: { infinitive: "tener", reason: "presente" } },
      { ...article, conjugation: { infinitive: "tener" } },
    ]) {
      expect(response({ apiVersion: "v1", data: invalid })).toBe(false);
      expect(frame({ type: "done", explanation: invalid })).toBe(false);
    }
    expect(frame({ type: "delta", text: '{"meaning":"有' })).toBe(true);
    expect(frame({ type: "error", error: { code: "RATE_LIMITED", message: "请稍后重试。", retryable: true, details: { retryAfterSeconds: 5 } } })).toBe(true);
    expect(frame({ type: "done" })).toBe(false);
  });

  it("publishes both response formats on the authenticated endpoint", () => {
    const api = JSON.parse(readFileSync("contracts/openapi/v1/openapi.json", "utf8"));
    const route = api.paths["/read/word-explanation"].post;
    expect(route.security).toEqual([{ bearerAuth: [] }]);
    expect(route.requestBody.content["application/json"].schema.$ref).toContain("word-explanation-request");
    expect(route.responses["200"].content["application/json"].schema.$ref).toContain("word-explanation-response");
    expect(route.responses["200"].content["application/x-ndjson"].schema.$ref).toContain("word-explanation-frame");
  });
});
