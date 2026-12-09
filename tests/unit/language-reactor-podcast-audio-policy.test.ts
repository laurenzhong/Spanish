import { describe, expect, it } from "vitest";

import { buildLanguageReactorPodcastAudioPolicy } from "../../scripts/register-language-reactor-audio-hosts";

const evidence = "https://example.test/approved-scope";
const grant = {
  version: 1,
  allowedOperations: ["acquire-audio", "asr", "translate"],
  audience: "shared-learning",
  thirdPartyProcessing: true,
  evidenceUrl: evidence,
  expiresAt: null,
};
const policy = {
  provider: "language-reactor",
  directoryUrl: "https://example.test/podcasts",
  license: "licensed",
  attribution: "Publisher",
  licenseEvidence: evidence,
  allowedAudioHosts: ["audio.example.test"],
  allowedAudioMimeTypes: ["audio/mpeg"],
  maxEnclosureBytes: 10_000_000,
  cefr: "B1",
  topics: ["topic.daily-life"],
  temporaryMediaProcessing: "source-audio",
};
const now = new Date("2026-12-09");

describe("Language Reactor podcast audio policy", () => {
  it("adds the explicitly configured grant without replacing the existing host policy", () => {
    const actual = buildLanguageReactorPodcastAudioPolicy(policy, {
      LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING: JSON.stringify(grant),
    }, now);

    expect(actual).toMatchObject({ ...policy, mediaProcessing: grant });
  });

  it("leaves the existing grant and processing mode intact for a host-only update", () => {
    const actual = buildLanguageReactorPodcastAudioPolicy({ ...policy, mediaProcessing: grant }, {
      LANGUAGE_REACTOR_PODCAST_AUDIO_HOSTS: "NEW.example.test, audio.example.test",
    }, now);

    expect(actual).toMatchObject({ temporaryMediaProcessing: "source-audio", mediaProcessing: grant });
    expect(actual.allowedAudioHosts).toEqual(["audio.example.test", "new.example.test"]);
  });

  it("does not infer a processing grant from the legacy source-audio setting", () => {
    const actual = buildLanguageReactorPodcastAudioPolicy(policy, {
      LANGUAGE_REACTOR_PODCAST_AUDIO_HOSTS: "audio.example.test",
    }, now);

    expect(actual.mediaProcessing).toBeUndefined();
  });

  it.each([
    { ...grant, audience: "owner-private" },
    { ...grant, allowedOperations: ["asr"] },
    { ...grant, thirdPartyProcessing: false },
    { ...grant, expiresAt: "2026-12-08T00:00:00Z" },
  ])("rejects a grant that does not authorize the scheduled processing chain", (invalid) => {
    expect(() => buildLanguageReactorPodcastAudioPolicy(policy, {
      LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING: JSON.stringify(invalid),
    }, now)).toThrow("LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING_INVALID");
  });

  it("rejects a different transcription provider when the configured grant covers MiniMax", () => {
    expect(() => buildLanguageReactorPodcastAudioPolicy(policy, {
      LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING: JSON.stringify(grant),
      CONTENT_MEDIA_STT_PROVIDER: "openai",
    }, now)).toThrow("LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING_PROVIDER_MISMATCH");
  });
});
