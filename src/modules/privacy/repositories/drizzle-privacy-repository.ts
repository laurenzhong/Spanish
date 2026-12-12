import { and, asc, count, eq, inArray, isNull, isNotNull, ne, or, sql } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

import { RELATIONSHIP_RULE_VERSION } from "@/src/modules/character-network/domain/relationship-state";
import { readRelationshipConversationContext } from "@/src/modules/character-network/repositories/relationship-context";
import { deleteRelationshipHeads } from "@/src/modules/character-network/repositories/relationship-source-invalidation";
import * as schema from "@/src/shared/db/schema";

import type {
  PrivacyRepository,
  AccountDataSummary,
  CharacterDataDeletionResult,
  StorageCleanupTask,
} from "./privacy-repository";

type PrivacyDatabase<TResult extends PgQueryResultHKT> = PgDatabase<
  TResult,
  typeof schema
>;

export function createDrizzlePrivacyRepository<
  TResult extends PgQueryResultHKT,
>(database: PrivacyDatabase<TResult>): PrivacyRepository {
  return {
    async transaction(work, options) {
      return database.transaction(
        (transaction) => work(createDrizzlePrivacyRepository(transaction)),
        options?.readOnly ? { isolationLevel: "repeatable read", accessMode: "read only" } : undefined,
      );
    },

    async readLuciaRelationship(userId) {
      const [identity] = await database.select({ id: schema.characterIdentities.id })
        .from(schema.characterIdentities).where(eq(schema.characterIdentities.stableKey, "lucia"));
      if (!identity) return null;
      const identityId = identity.id;
      // The shared reader also checks the catalog before querying a pre-0056 database.
      const context = await readRelationshipConversationContext(database, { userId, identityId });
      if (!context) return null;

      const { relationshipHeads: heads, relationshipEvents: events, relationshipBoundaries: boundaries,
        relationshipEventSources: sources, messages } = schema;
      const [head] = await database.select({ id: heads.id, revision: heads.controlRevision }).from(heads)
        .where(and(eq(heads.userId, userId), eq(heads.identityId, identityId)));
      if (!head) return null;

      // Never export the text, private memory, internal payload, pending candidates
      // or topic/nickname target. A reference must still belong to this account and
      // character even when a stale source link points to a different message.
      const limit = 100;
      const controls = await database.select({ scope: boundaries.scope, status: boundaries.status })
        .from(boundaries)
        .where(and(eq(boundaries.headId, head.id), eq(boundaries.userId, userId), eq(boundaries.identityId, identityId)))
        .orderBy(asc(boundaries.revision), asc(boundaries.id)).limit(limit + 1);
      const evidence = await database.select({
        kind: events.eventKind,
        sequence: events.sequence,
        certainty: events.certainty,
        sourceMessageIds: sql<string[]>`json_agg(${messages.id} order by ${sources.position})`,
      }).from(events)
        .innerJoin(sources, eq(sources.eventId, events.id))
        .innerJoin(messages, eq(messages.id, sources.messageId))
        .where(and(
          eq(events.headId, head.id), eq(events.userId, userId), eq(events.identityId, identityId),
          eq(sources.tombstoned, false), isNull(sources.sourceDeletedAt),
          eq(messages.userId, userId), eq(messages.identityId, identityId), eq(messages.status, "completed"),
        ))
        .groupBy(events.id).orderBy(asc(events.sequence)).limit(limit + 1);

      return {
        schemaVersion: 1,
        ruleVersion: RELATIONSHIP_RULE_VERSION,
        familiarity: context.relationshipStage,
        boundaryRevision: head.revision,
        boundaries: controls.slice(0, limit),
        evidence: evidence.slice(0, limit),
        truncated: evidence.length > limit || controls.length > limit,
      };
    },

    async deleteAccountData(userId) {
      const audio = await database
        .select({
          id: schema.privacyCleanupTasks.id,
          storageBucket: schema.audioAssets.storageBucket,
          storagePath: schema.audioAssets.storagePath,
        })
        .from(schema.audioAssets)
        .leftJoin(
          schema.privacyCleanupTasks,
          and(
            eq(
              schema.privacyCleanupTasks.storageBucket,
              schema.audioAssets.storageBucket,
            ),
            eq(
              schema.privacyCleanupTasks.storagePath,
              schema.audioAssets.storagePath,
            ),
          ),
        )
        .where(eq(schema.audioAssets.userId, userId));

      const cleanupTasks: StorageCleanupTask[] = [];
      for (const asset of audio) {
        const [task] = await database
          .insert(schema.privacyCleanupTasks)
          .values({
            storageBucket: asset.storageBucket,
            storagePath: asset.storagePath,
            status: "pending",
            nextAttemptAt: new Date(),
          })
          .onConflictDoNothing({
            target: [
              schema.privacyCleanupTasks.storageBucket,
              schema.privacyCleanupTasks.storagePath,
            ],
          })
          .returning({
            id: schema.privacyCleanupTasks.id,
            storageBucket: schema.privacyCleanupTasks.storageBucket,
            storagePath: schema.privacyCleanupTasks.storagePath,
          });
        if (task) {
          cleanupTasks.push(task);
        } else {
          const [existing] = await database
            .select({
              id: schema.privacyCleanupTasks.id,
              storageBucket: schema.privacyCleanupTasks.storageBucket,
              storagePath: schema.privacyCleanupTasks.storagePath,
            })
            .from(schema.privacyCleanupTasks)
            .where(
              and(
                eq(
                  schema.privacyCleanupTasks.storageBucket,
                  asset.storageBucket,
                ),
                eq(
                  schema.privacyCleanupTasks.storagePath,
                  asset.storagePath,
                ),
              ),
            )
            .limit(1);
          if (existing) cleanupTasks.push(existing);
        }
      }

      const providerCalls = await database
        .update(schema.providerCalls)
        .set({
          userId: null,
          metadata: { anonymized: true },
          updatedAt: new Date(),
        })
        .where(eq(schema.providerCalls.userId, userId))
        .returning({ id: schema.providerCalls.id });

      let profile: { publicUid: string; avatarPath: string | null } | undefined;
      const accountColumns = await database.execute<{ column_name: string }>(sql`
        select column_name
        from information_schema.columns
        where table_schema = 'public' and table_name = 'profiles'
          and column_name in ('public_uid', 'avatar_path')
      `);
      if ((accountColumns as unknown as readonly unknown[]).length === 2) {
        [profile] = await database
          .select({ publicUid: schema.profiles.publicUid, avatarPath: schema.profiles.avatarPath })
          .from(schema.profiles)
          .where(eq(schema.profiles.id, userId))
          .limit(1);
      }
      if (profile) {
        await database
          .insert(schema.reservedPublicUids)
          .values({ publicUid: profile.publicUid, reason: "account-deleted" })
          .onConflictDoNothing({ target: schema.reservedPublicUids.publicUid });
        if (profile.avatarPath) {
          const [task] = await database
            .insert(schema.privacyCleanupTasks)
            .values({ storageBucket: "profile-avatars", storagePath: profile.avatarPath, status: "pending", nextAttemptAt: new Date() })
            .onConflictDoNothing({ target: [schema.privacyCleanupTasks.storageBucket, schema.privacyCleanupTasks.storagePath] })
            .returning({ id: schema.privacyCleanupTasks.id, storageBucket: schema.privacyCleanupTasks.storageBucket, storagePath: schema.privacyCleanupTasks.storagePath });
          if (task) cleanupTasks.push(task);
        }
      }

      const evidence = await database
        .delete(schema.evidenceEvents)
        .where(eq(schema.evidenceEvents.userId, userId))
        .returning({ id: schema.evidenceEvents.id });

      await deleteRelationshipHeads(database, { userId });
      const deletedProfile = await database
        .delete(schema.profiles)
        .where(eq(schema.profiles.id, userId))
        .returning({ id: schema.profiles.id });

      return {
        alreadyDeleted: deletedProfile.length === 0,
        cleanupTasks,
        evidenceDeleted: evidence.length,
        providerCallsAnonymized: providerCalls.length,
      };
    },

    async deleteCharacterData(userId, characterKey) {
      // One identity, every revision. All of this user's state for the stable
      // key hangs off `identity_id`, so the deletion no longer tries to guess
      // which revision rows were written under: the 2026-10-12 v1 -> v2
      // rollover moved the conversation to a new revision row while the
      // relationship stayed on the old one, and resolving revisions by
      // `character_id` could only catch one of the two.
      const [identity] = await database
        .select({ id: schema.characterIdentities.id })
        .from(schema.characterIdentities)
        .where(eq(schema.characterIdentities.stableKey, characterKey))
        .limit(1);
      if (!identity) throw new Error("CHARACTER_UNAVAILABLE");

      const conversationRows = await database
        .select({ id: schema.conversations.id })
        .from(schema.conversations)
        .where(and(
          eq(schema.conversations.userId, userId),
          eq(schema.conversations.identityId, identity.id),
        ));
      const conversationIds = conversationRows.map((row) => row.id);

      // A fresh contact must not inherit old mute/read state or introduction
      // offers whose reason/context was derived from the previous relationship.
      await database.delete(schema.conversationPreferences).where(and(
        eq(schema.conversationPreferences.userId, userId),
        eq(schema.conversationPreferences.identityId, identity.id),
      ));
      await database.delete(schema.characterIntroductionOffers).where(and(
        eq(schema.characterIntroductionOffers.userId, userId),
        or(
          eq(schema.characterIntroductionOffers.sourceIdentityId, identity.id),
          eq(schema.characterIntroductionOffers.targetIdentityId, identity.id),
        ),
      ));

      // Resetting a relationship must revoke inbound sharing grants to Lucía;
      // the source memories themselves remain untouched when they belong to
      // another character.
      const permissions = await database
        .delete(schema.memorySharingPermissions)
        .where(and(
          eq(schema.memorySharingPermissions.userId, userId),
          eq(schema.memorySharingPermissions.targetIdentityId, identity.id),
        ))
        .returning({ id: schema.memorySharingPermissions.id });

      const memories = await database
        .delete(schema.relationshipMemories)
        .where(and(
          eq(schema.relationshipMemories.userId, userId),
          eq(schema.relationshipMemories.identityId, identity.id),
        ))
        .returning({ id: schema.relationshipMemories.id });

      await deleteRelationshipHeads(database, { userId, identityId: identity.id });
      let messages: { id: string }[] = [];
      if (conversationIds.length > 0) {
        messages = await database
          .delete(schema.messages)
          .where(and(
            eq(schema.messages.userId, userId),
            inArray(schema.messages.conversationId, conversationIds),
          ))
          .returning({ id: schema.messages.id });
      }

      const relationships = await database
        .delete(schema.characterRelationships)
        .where(and(
          eq(schema.characterRelationships.userId, userId),
          eq(schema.characterRelationships.identityId, identity.id),
        ))
        .returning({ id: schema.characterRelationships.id });

      const conversations = await database
        .delete(schema.conversations)
        .where(and(
          eq(schema.conversations.userId, userId),
          eq(schema.conversations.identityId, identity.id),
        ))
        .returning({ id: schema.conversations.id });

      return {
        characterKey,
        conversationsDeleted: conversations.length,
        messagesDeleted: messages.length,
        relationshipMemoriesDeleted: memories.length,
        memoryPermissionsRevoked: permissions.length,
        relationshipSnapshotsDeleted: relationships.length,
      } satisfies CharacterDataDeletionResult;
    },

    async getAccountDataSummary(userId) {
      const [sessions, attempts, evidence, conversations, memories, audio, transcripts] =
        await Promise.all([
          database
            .select({ count: count() })
            .from(schema.practiceSessions)
            .where(eq(schema.practiceSessions.userId, userId)),
          database
            .select({ count: count() })
            .from(schema.practiceAttempts)
            .where(eq(schema.practiceAttempts.userId, userId)),
          database
            .select({ count: count() })
            .from(schema.evidenceEvents)
            .where(eq(schema.evidenceEvents.userId, userId)),
          database
            .select({ count: count() })
            .from(schema.conversations)
            .where(eq(schema.conversations.userId, userId)),
          database
            .select({ count: count() })
            .from(schema.relationshipMemories)
            .where(eq(schema.relationshipMemories.userId, userId)),
          database
            .select({ count: count() })
            .from(schema.audioAssets)
            .where(
              and(
                eq(schema.audioAssets.userId, userId),
                isNull(schema.audioAssets.deletedAt),
                ne(schema.audioAssets.retentionPolicy, "ephemeral"),
              ),
            ),
          database
            .select({ count: count() })
            .from(schema.practiceAttempts)
            .where(
              and(
                eq(schema.practiceAttempts.userId, userId),
                eq(schema.practiceAttempts.modality, "speech"),
                isNotNull(schema.practiceAttempts.responseText),
              ),
            ),
        ]);
      return {
        sessions: Number(sessions[0]?.count ?? 0),
        practiceAttempts: Number(attempts[0]?.count ?? 0),
        evidenceEvents: Number(evidence[0]?.count ?? 0),
        conversations: Number(conversations[0]?.count ?? 0),
        relationshipMemories: Number(memories[0]?.count ?? 0),
        savedAudio: Number(audio[0]?.count ?? 0),
        savedTranscripts: Number(transcripts[0]?.count ?? 0),
      } satisfies AccountDataSummary;
    },

    async listSavedAudio(userId) {
      const rows = await database
        .select({
          createdAt: schema.audioAssets.createdAt,
          durationMs: schema.audioAssets.durationMs,
          id: schema.audioAssets.id,
          mimeType: schema.audioAssets.mimeType,
          purpose: schema.audioAssets.purpose,
          retentionPolicy: schema.audioAssets.retentionPolicy,
          sizeBytes: schema.audioAssets.sizeBytes,
        })
        .from(schema.audioAssets)
        .where(
          and(
            eq(schema.audioAssets.userId, userId),
            isNull(schema.audioAssets.deletedAt),
            ne(schema.audioAssets.retentionPolicy, "ephemeral"),
          ),
        )
        .orderBy(asc(schema.audioAssets.createdAt));
      return rows;
    },

    async listTranscripts(userId) {
      const rows = await database
        .select({
          attemptId: schema.practiceAttempts.id,
          createdAt: schema.practiceAttempts.createdAt,
          text: schema.practiceAttempts.responseText,
        })
        .from(schema.practiceAttempts)
        .where(
          and(
            eq(schema.practiceAttempts.userId, userId),
            eq(schema.practiceAttempts.modality, "speech"),
          ),
        )
        .orderBy(asc(schema.practiceAttempts.createdAt));
      return rows.filter(
        (row): row is typeof row & { text: string } =>
          typeof row.text === "string" && row.text.trim().length > 0,
      );
    },

    async deleteSavedAudio(userId, audioAssetId) {
      const deleted = await database
        .update(schema.audioAssets)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(schema.audioAssets.id, audioAssetId),
            eq(schema.audioAssets.userId, userId),
            isNull(schema.audioAssets.deletedAt),
            ne(schema.audioAssets.retentionPolicy, "ephemeral"),
          ),
        )
        .returning({ id: schema.audioAssets.id });
      return deleted.length > 0;
    },

    async deleteTranscript(userId, attemptId) {
      const deleted = await database
        .update(schema.practiceAttempts)
        .set({ responseText: null, updatedAt: new Date() })
        .where(
          and(
            eq(schema.practiceAttempts.id, attemptId),
            eq(schema.practiceAttempts.userId, userId),
            eq(schema.practiceAttempts.modality, "speech"),
          ),
        )
        .returning({ id: schema.practiceAttempts.id });
      return deleted.length > 0;
    },

    async updateStorageCleanupTask(taskId, status, errorMessage) {
      const now = new Date();
      const updated = await database
        .update(schema.privacyCleanupTasks)
        .set(
          status === "completed"
            ? {
                status,
                attempts: sql`${schema.privacyCleanupTasks.attempts} + 1`,
                lastError: null,
                completedAt: now,
                nextAttemptAt: null,
                updatedAt: now,
              }
            : {
                status,
                attempts: sql`${schema.privacyCleanupTasks.attempts} + 1`,
                lastError: errorMessage?.slice(0, 240) ?? "Storage cleanup failed.",
                nextAttemptAt: new Date(now.getTime() + 60_000),
                updatedAt: now,
              },
        )
        .where(eq(schema.privacyCleanupTasks.id, taskId))
        .returning({ id: schema.privacyCleanupTasks.id });
      return updated.length > 0;
    },
  };
}
