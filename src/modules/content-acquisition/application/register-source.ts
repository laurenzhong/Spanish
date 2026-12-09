import type { ContentAcquisitionRepository, ContentSourceRecord } from "../repositories";
import { registerContentSourceSchema, type RegisterContentSourceInput } from "../schemas";

export function registerContentSource(
  repository: ContentAcquisitionRepository,
  input: RegisterContentSourceInput,
  expectedRevision?: number,
): Promise<ContentSourceRecord> {
  return repository.registerSource(registerContentSourceSchema.parse(input), expectedRevision);
}
