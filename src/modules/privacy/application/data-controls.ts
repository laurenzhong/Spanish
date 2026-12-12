import type { PrivacyRepository } from "../repositories";

export function listSavedAudio(repository: PrivacyRepository, userId: string) {
  return repository.listSavedAudio(userId);
}

export function listSavedTranscripts(repository: PrivacyRepository, userId: string) {
  return repository.listTranscripts(userId);
}

export function deleteSavedAudio(
  repository: PrivacyRepository,
  userId: string,
  audioAssetId: string,
) {
  return repository.deleteSavedAudio(userId, audioAssetId);
}

export function deleteSavedTranscript(
  repository: PrivacyRepository,
  userId: string,
  attemptId: string,
) {
  return repository.deleteTranscript(userId, attemptId);
}

export const LUCIA_DATA_RESET_CONFIRMATION = "RESET_LUCIA_DATA" as const;

export function exportLuciaRelationshipData(repository: PrivacyRepository, userId: string) {
  return repository.transaction(async (transaction) => ({
    characterKey: "lucia" as const,
    relationship: await transaction.readLuciaRelationship(userId),
  }), { readOnly: true });
}

export function deleteLuciaData(repository: PrivacyRepository, userId: string) {
  return repository.transaction((transaction) =>
    transaction.deleteCharacterData(userId, "lucia"),
  );
}
