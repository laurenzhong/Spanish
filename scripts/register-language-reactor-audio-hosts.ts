import "dotenv/config";

import { pathToFileURL } from "node:url";

import {
  createDrizzleContentAcquisitionRepository,
  registerContentSource,
} from "../src/modules/content-acquisition";
import { languageReactorRightsPolicySchema } from "../src/modules/content-acquisition/adapters";
import { isMediaProcessingAuthorized } from "../src/modules/media-processing/domain/processing-authorization";
import { mediaProcessingAuthorizationSchema } from "../src/modules/media-processing/schemas/processing-authorization";
import { createDatabaseConnection } from "../src/shared/db/client";

const PODCAST_SOURCE = "language-reactor.podcast-mix-es";
const confirmation = "I_HAVE_AUTHORIZATION";

export function buildLanguageReactorPodcastAudioPolicy(
  current: unknown,
  environment: Readonly<Record<string, string | undefined>>,
  now = new Date(),
) {
  const policy = languageReactorRightsPolicySchema.parse(current);
  const hosts = (environment.LANGUAGE_REACTOR_PODCAST_AUDIO_HOSTS ?? "").split(",")
    .map((host) => host.trim().toLowerCase()).filter(Boolean);
  const temporaryMediaProcessing = environment.LANGUAGE_REACTOR_PODCAST_TEMPORARY_MEDIA_PROCESSING?.trim().toLowerCase()
    || policy.temporaryMediaProcessing;
  if (temporaryMediaProcessing !== "disabled" && temporaryMediaProcessing !== "source-audio") {
    throw new Error("LANGUAGE_REACTOR_TEMPORARY_MEDIA_PROCESSING_INVALID");
  }
  const next = {
    ...policy,
    allowedAudioHosts: [...new Set([...policy.allowedAudioHosts, ...hosts])],
    temporaryMediaProcessing,
  };
  const configuredGrant = environment.LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING?.trim();
  if (!configuredGrant) return languageReactorRightsPolicySchema.parse(next);

  if ((environment.CONTENT_MEDIA_STT_PROVIDER?.trim() || "minimax") !== "minimax" ||
      (environment.CONTENT_MEDIA_TRANSLATION_PROVIDER?.trim() || "minimax") !== "minimax") {
    throw new Error("LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING_PROVIDER_MISMATCH");
  }
  let rawGrant: unknown;
  try {
    rawGrant = JSON.parse(configuredGrant);
  } catch {
    throw new Error("LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING_INVALID");
  }
  const grant = mediaProcessingAuthorizationSchema.safeParse(rawGrant);
  if (!grant.success || temporaryMediaProcessing !== "source-audio" || !isMediaProcessingAuthorized({
    sourceEnabled: true,
    rightsStatus: "verified",
    authorization: grant.data,
    audience: "shared-learning",
    operations: ["acquire-audio", "asr", "translate"],
    now,
  })) {
    throw new Error("LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING_INVALID");
  }
  return languageReactorRightsPolicySchema.parse({ ...next, mediaProcessing: grant.data });
}

export async function updateLanguageReactorPodcastAudioHosts() {
  if (process.env.MEDIA_VIDEO_HOSTING_CONFIRM !== confirmation) throw new Error("MEDIA_AUTHORIZATION_REQUIRED");
  const configuredGrant = Boolean(process.env.LANGUAGE_REACTOR_PODCAST_MEDIA_PROCESSING?.trim());
  if (!process.env.LANGUAGE_REACTOR_PODCAST_AUDIO_HOSTS?.trim() && !configuredGrant) {
    throw new Error("LANGUAGE_REACTOR_PODCAST_AUDIO_HOSTS_OR_PROCESSING_REQUIRED");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !/^postgres(?:ql)?:\/\//u.test(databaseUrl)) throw new Error("DATABASE_URL_REQUIRED");
  const connection = createDatabaseConnection(databaseUrl);
  try {
    const repository = createDrizzleContentAcquisitionRepository(connection.db);
    const source = await repository.findSourceByStableKey(PODCAST_SOURCE);
    if (!source || source.adapterType !== "language-reactor" || source.sourceKind !== "podcast-feed") throw new Error("LANGUAGE_REACTOR_PODCAST_SOURCE_NOT_FOUND");
    if (configuredGrant && (!source.enabled || source.rightsStatus !== "verified")) {
      throw new Error("LANGUAGE_REACTOR_PODCAST_SOURCE_NOT_AUTHORIZED");
    }
    const nextPolicy = buildLanguageReactorPodcastAudioPolicy(source.rightsPolicy, process.env);
    const cursorReset = process.env.LANGUAGE_REACTOR_PODCAST_RESET_CURSOR === "true";
    const updated = await registerContentSource(repository, {
      id: source.id,
      stableKey: source.stableKey,
      adapterType: source.adapterType,
      sourceKind: source.sourceKind,
      externalSourceId: source.externalSourceId,
      displayName: source.displayName,
      language: source.language,
      region: source.region,
      enabled: source.enabled,
      rightsStatus: source.rightsStatus,
      rightsPolicy: nextPolicy,
      schedule: { mode: "daily" },
      rateLimit: { requestsPerMinute: 10 },
      cursor: cursorReset ? null : source.cursor,
    }, source.revision);
    return { stableKey: updated.stableKey, revision: updated.revision, mediaProcessingConfigured: configuredGrant, temporaryMediaProcessing: nextPolicy.temporaryMediaProcessing, cursorReset };
  } finally {
    await connection.client.end();
  }
}

const entryPoint = process.argv[1];
if (entryPoint && import.meta.url === pathToFileURL(entryPoint).href) {
  updateLanguageReactorPodcastAudioHosts()
    .then((result) => process.stdout.write(`${JSON.stringify(result)}\n`))
    .catch((error: unknown) => { process.stderr.write(`${error instanceof Error ? error.message : "LANGUAGE_REACTOR_POLICY_UPDATE_FAILED"}\n`); process.exitCode = 1; });
}
