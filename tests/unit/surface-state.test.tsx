import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SurfaceState } from "@/src/shared/ui/surface-state";

describe("SurfaceState", () => {
  it.each([
    ["loading", "正在准备内容"],
    ["empty", "这里还没有内容"],
    ["error", "暂时无法载入"],
    ["offline", "当前处于离线状态"],
  ] as const)("renders an accessible %s state", (state, message) => {
    render(<SurfaceState state={state} />);

    expect(screen.getByText(message)).toBeVisible();
  });

  it("renders an animated three-dot marker only while loading", () => {
    const { container, rerender } = render(<SurfaceState state="loading" />);

    expect(container.querySelectorAll(".surface-state__dot")).toHaveLength(3);

    rerender(<SurfaceState state="empty" />);

    expect(container.querySelectorAll(".surface-state__dot")).toHaveLength(0);
  });

  it("shows only one loading message, using the specific one when available", () => {
    const { container, rerender } = render(<SurfaceState state="loading" />);
    expect(container.textContent).toBe("正在准备内容");

    rerender(<SurfaceState state="loading" description="正在读取学习活动。" />);
    expect(container.textContent).toBe("正在读取学习活动。");
    expect(screen.getByRole("heading", { name: "正在读取学习活动。" }).closest("section")).toHaveAttribute("aria-live", "polite");
  });
});
