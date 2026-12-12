import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildLearningHeatmap } from "@/src/modules/profile/domain";
import { ProfileSections } from "@/src/modules/profile/ui/profile-sections";
import { LearningHeatmap } from "@/src/modules/profile/ui/learning-heatmap";

vi.mock("@/src/modules/profile/ui/profile-overview-panel", () => ({ ProfileOverviewPanel: () => null }));

// Regression: a failed heatmap read used to render the empty state, so a
// network error or a 503 was shown as "还没有有效学习记录" - a claim about the
// user's own learning history that the client cannot make when the read never
// succeeded. The successful-but-empty path is already covered by
// tests/unit/learning-heatmap-panel.test.tsx.
describe("LearningHeatmap when the read fails", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("offers a single retry in the profile and restores the summary after recovery", async () => {
    const request = vi.fn().mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", request);

    render(<ProfileSections />);
    await screen.findByTestId("learning-heatmap-unavailable");
    expect(screen.queryByLabelText("学习活动摘要")).not.toBeInTheDocument();
    request.mockResolvedValue({ ok: true, json: async () => ({ data: buildLearningHeatmap([]) }) });
    fireEvent.click(screen.getByRole("button", { name: "重试" }));

    expect(await screen.findByLabelText("学习活动摘要")).toBeVisible();
    expect(screen.queryByRole("button", { name: "重试" })).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])("shows one retry without claiming there is no activity (showError: %s)", async (showError) => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("offline"))));
    const onError = vi.fn();

    render(<LearningHeatmap onError={onError} showError={showError} />);

    await waitFor(() => expect(screen.getByTestId("learning-heatmap-unavailable")).toBeInTheDocument());
    expect(screen.queryByTestId("learning-heatmap-empty")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "最近 12 周学习活动" })).not.toBeInTheDocument();
    expect(screen.getByTestId("learning-heatmap-unavailable")).toHaveTextContent("暂时无法读取学习活动");
    expect(screen.getByRole("button", { name: "重试" })).toBeVisible();
    expect(screen.queryByLabelText("学习活动摘要")).not.toBeInTheDocument();
    expect(onError).toHaveBeenCalled();
  });
});
