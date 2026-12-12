import { describe, expect, it, vi } from "vitest";
import type { ConversationProviderInput } from "@/src/modules/providers/conversation";

import {
  formatNaturalDate,
  runProactiveSlot,
  proactiveResultReason,
  getDueLuciaProactiveSlots,
  getLuciaProactiveSlots,
  parseLuciaProactiveUserIds,
  proactiveFailurePayload,
  scheduledProactiveDatabaseUrl,
} from "@/src/modules/conversation/application/proactive-runner-utils";

describe("Lucía proactive daily runner", () => {
  it("requires an explicit UUID allowlist and removes duplicate ids", () => {
    const first = "00000000-0000-4000-8000-000000000001";
    const second = "00000000-0000-4000-8000-000000000002";
    expect(parseLuciaProactiveUserIds(`${first}, ${first},${second}`)).toEqual([first, second]);
    expect(() => parseLuciaProactiveUserIds("")).toThrow("LUCIA_PROACTIVE_USER_IDS");
    expect(() => parseLuciaProactiveUserIds("not-a-uuid")).toThrow("comma-separated list of UUIDs");
  });

  it("uses Lucía's Madrid timezone for the daily dedupe date", () => {
    expect(formatNaturalDate(new Date("2026-09-24T01:00:00.000Z"))).toBe("2026-09-24");
    expect(formatNaturalDate(new Date("2026-09-24T22:00:00.000Z"))).toBe("2026-09-25");
  });

  it("assigns stable multiple daily slots per user", () => {
    const slots = getLuciaProactiveSlots("00000000-0000-4000-8000-000000000001", "2026-09-24");
    expect(slots).toHaveLength(3);
    expect(slots).toEqual(getLuciaProactiveSlots("00000000-0000-4000-8000-000000000001", "2026-09-24"));
    expect(slots.map((slot) => slot.sourceEventId)).toEqual(["2026-09-24:slot-1", "2026-09-24:slot-2", "2026-09-24:slot-3"]);
    expect(getDueLuciaProactiveSlots({ userId: "00000000-0000-4000-8000-000000000001", now: new Date("2026-09-24T08:00:00.000Z") }).length).toBe(1);
  });

  it("bounds provider calls across transport retries and internal safety rewrites", async () => {
    const generate = vi.fn();
    const failed = { status: "failed", reason: "provider-unavailable", candidate: null, message: null } as const;
    const retry = vi.fn(async () => failed);
    await runProactiveSlot({ generate }, retry);
    expect(retry).toHaveBeenCalledTimes(3);
    const input = {} as ConversationProviderInput;
    await runProactiveSlot({ generate }, async (bounded) => {
      await bounded.generate(input);
      if (generate.mock.calls.length === 1) await bounded.generate(input);
      return failed;
    });
    expect(generate).toHaveBeenCalledTimes(3);
    const blocked = vi.fn(async () => ({ ...failed, reason: "safety-gate" }));
    await runProactiveSlot({ generate }, blocked);
    expect(blocked).toHaveBeenCalledTimes(1);
  });

  it("reports safety classifications without including generated text or exception details", () => {
    expect(proactiveResultReason({ reason: "safety-gate", detail: "safety-gate-english-fragment" })).toBe("safety-gate-english-fragment");
    expect(proactiveResultReason({ reason: "safety-gate", detail: "safety-gate-english-fragment: private" })).toBe("safety-gate");
    expect(proactiveResultReason({ reason: "provider-unavailable", detail: "internal text" })).toBe("provider-unavailable");
  });

  it("disables postgres.js's internal type fetch without disturbing the connection parameters", () => {
    const raw = "postgresql://postgres.project:pa%40ss@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?sslmode=require";
    const url = new URL(scheduledProactiveDatabaseUrl(raw));
    // fetch_types is a postgres.js connection-URL option; disabling it stops the
    // unretained pg_type catalog query that crashed the 2026-10-22 scheduled run.
    expect(url.searchParams.get("fetch_types")).toBe("false");
    expect(url.searchParams.get("sslmode")).toBe("require");
    expect(url.username).toBe("postgres.project");
    // postgres.js decodes the userinfo itself, so the round-tripped URL must
    // decode back to the original password.
    expect(decodeURIComponent(url.password)).toBe("pa@ss");
    expect(url.hostname).toBe("aws-0-ap-southeast-1.pooler.supabase.com");
    expect(url.port).toBe("6543");
    expect(url.pathname).toBe("/postgres");

    const repeated = scheduledProactiveDatabaseUrl("postgresql://u:p@h:5432/db?fetch_types=true&application_name=runner");
    expect(new URL(repeated).searchParams.get("fetch_types")).toBe("false");
    expect(new URL(repeated).searchParams.get("application_name")).toBe("runner");
    expect(new URL(scheduledProactiveDatabaseUrl(repeated)).searchParams.get("fetch_types")).toBe("false");
  });

  it("reports process-level failures as one JSON line with the Postgres SQLSTATE", () => {
    const postgresError = Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" });
    expect(JSON.parse(proactiveFailurePayload("unhandled-rejection", postgresError))).toEqual({
      code: "LUCIA_PROACTIVE_FAILED",
      reason: "unhandled-rejection",
      message: "canceling statement due to statement timeout",
      pgCode: "57014",
    });
    expect(JSON.parse(proactiveFailurePayload("uncaught-exception", "boom"))).toEqual({
      code: "LUCIA_PROACTIVE_FAILED",
      reason: "uncaught-exception",
      message: "Lucía proactive run failed.",
    });
    expect(JSON.parse(proactiveFailurePayload("run-failed", new Error("x".repeat(600)))).message).toHaveLength(500);
    // Application error codes are not SQLSTATEs and must not be reported as one.
    const applicationError = Object.assign(new Error("CHARACTER_RUNTIME_UNAVAILABLE"), { code: "CHARACTER_RUNTIME_UNAVAILABLE" });
    expect(JSON.parse(proactiveFailurePayload("run-failed", applicationError))).not.toHaveProperty("pgCode");
  });
});
