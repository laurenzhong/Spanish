import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Lucía proactive workflow", () => {
  it("keeps user and message identifiers and raw exceptions out of public CI logs", () => {
    const runner = readFileSync("scripts/run-lucia-proactive.ts", "utf8");
    expect(runner).toContain("result.results.map(({ status, reason }) => ({ status, reason }))");
    expect(runner).not.toContain("JSON.stringify(result)");
    expect(runner).not.toContain("proactiveFailurePayload(reason, error)");
  });

  it("fails the workflow when proactive generation fails", () => {
    const workflow = readFileSync(".github/workflows/lucia-proactive-daily.yml", "utf8");

    expect(workflow).toContain("continue-on-error: false");
    expect(workflow).not.toContain("continue-on-error: true");
  });

  it("keeps the scheduled runner bounded, serialized, and explicitly configured", () => {
    const workflow = readFileSync(".github/workflows/lucia-proactive-daily.yml", "utf8");
    expect(workflow).toContain('cron: "*/15 * * * *"');
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("group: lucia-proactive-${{ github.ref }}");
    expect(workflow).toContain("cancel-in-progress: false");
    expect(workflow).toContain("timeout-minutes: 10");
    expect(workflow).toContain("DATABASE_URL: ${{ secrets.DATABASE_URL }}");
    expect(workflow).toContain("LUCIA_PROACTIVE_USER_IDS: ${{ vars.LUCIA_PROACTIVE_USER_IDS }}");
    expect(workflow).toContain("if: github.ref == 'refs/heads/main'");
    expect(workflow).toContain("uses: actions/checkout@v4");
    expect(workflow).not.toMatch(/^\s*ref:/mu);
    expect(workflow).toContain("CONVERSATION_PROVIDER: ${{ vars.CONVERSATION_PROVIDER || 'minimax' }}");
    expect(workflow).toContain("LUCIA_CONVERSATION_PROVIDER: ${{ vars.LUCIA_CONVERSATION_PROVIDER }}");
    expect(workflow).toContain("DEEPSEEK_API_KEY: ${{ secrets.DEEPSEEK_API_KEY }}");
    expect(workflow).toContain("OPENAI_API_ENDPOINT: ${{ vars.OPENAI_API_ENDPOINT }}");
    expect(workflow).toContain("OPENAI_API_STYLE: ${{ vars.OPENAI_API_STYLE }}");
    expect(workflow).toContain("OPENAI_REASONING_EFFORT: ${{ vars.OPENAI_REASONING_EFFORT }}");
    expect(workflow).toContain("OPENAI_CONVERSATION_MODEL: ${{ vars.OPENAI_CONVERSATION_MODEL }}");
    expect(workflow).toContain("run: pnpm conversation:proactive");
  });
});
