import { expect, test, type Locator } from "@playwright/test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { require as loadTsx } from "tsx/cjs/api";
import { installSeriesMedia } from "./fixtures/media-series";

// Use React's JSX transform for server markup. Playwright's own JSX transform
// builds component-test descriptors instead of React elements.
const { LearnLibrarySkeleton } = loadTsx("../../app/(product)/learn/learn-library-skeleton.tsx", import.meta.url);
const { ReadShelfSkeleton } = loadTsx("../../app/(product)/read/read-shelf-skeleton.tsx", import.meta.url);
const { VocabularyShelfSkeleton } = loadTsx("../../app/(product)/read/vocabulary/vocabulary-shelf-skeleton.tsx", import.meta.url);

test.beforeEach(async ({ page, baseURL, isMobile }) => {
  await installSeriesMedia(page, baseURL!);
  await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
});

// An immediate server response can omit a Suspense fallback altogether. Render
// its initial HTML in the same parent, with the page's real styles and fonts.
async function compareLoadingLayout(ready: Locator, markup: string, selectors: string[]) {
  await expect(ready).toBeVisible();
  const measurements = await ready.evaluate(async (content, { markup, selectors }) => {
    await document.fonts.ready;
    function measure(root: Element) {
      return selectors.map((selector) => {
        const { x, y, width, height } = root.querySelector(selector)!.getBoundingClientRect();
        return { x, y, width, height };
      });
    }
    const loaded = measure(content);
    const template = document.createElement("template");
    template.innerHTML = markup;
    const skeleton = template.content.firstElementChild!;
    content.before(skeleton);
    // Let content-visibility:auto replace the rank band's estimated height.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const loading = measure(skeleton);
    skeleton.remove();
    return { loaded, loading };
  }, { markup, selectors });

  for (const [index, selector] of selectors.entries()) {
    for (const axis of ["x", "y", "width", "height"] as const) {
      const delta = measurements.loading[index][axis] - measurements.loaded[index][axis];
      expect(Math.abs(delta), `${selector} ${axis}`).toBeLessThan(2);
    }
  }
}

test("fills the first screen of the library with aligned rows before hydration", async ({ page, isMobile }) => {
  const items = Array.from({ length: 24 }, (_, i) => ({
    id: `video.layout${i}@1`, stableKey: `video.layout${i}`, version: 1, kind: "video",
    title: "Una mañana en el mercado de Madrid y los caminos de la sierra",
    sourceName: "Radio ejemplo", region: "es-ES", cefr: "B1", durationMs: 600_000,
    summary: "Charlas cortas.", language: "es", topics: ["topic.daily-life"], progress: null,
    publishedAt: null, curatedAt: "2026-09-13T08:00:00.000Z", contentHash: "a".repeat(64),
  }));
  await page.route("**/api/v1/media?*", (route) => route.fulfill({
    json: { apiVersion: "v1", data: { items }, page: { hasMore: false, nextCursor: null } },
  }));
  await page.goto("/learn");
  await page.getByRole("button", { name: "重试", exact: true }).click();
  const library = page.getByTestId("media-library");
  await expect(library.locator(".media-card__link")).toHaveCount(24);
  // A staggered entrance can shift even a reduced-motion frame by 8px.
  await expect(library.locator(".media-card").first()).toHaveCSS("animation-name", "none");
  await compareLoadingLayout(library, renderToStaticMarkup(createElement(LearnLibrarySkeleton)), [
    ".media-library__topbar", ".media-library__toolbar", ".media-card__art", ".media-card__body",
    isMobile ? ".media-card:nth-child(7)" : ".media-card:nth-child(20)",
  ]);
});

test("keeps the article toolbar and first row in place", async ({ page }) => {
  await page.goto("/read");
  await expect(page.locator("article.read-article-row").first()).toBeVisible();
  await compareLoadingLayout(page.locator(".read-library"), renderToStaticMarkup(createElement(ReadShelfSkeleton)), [
    ".read-search__field", ".read-library__toolbar-actions", ".read-article-row",
  ]);
});

test("keeps the compact vocabulary columns and first rank band in place", async ({ page }) => {
  await page.goto("/read/vocabulary");
  const shelf = page.locator(".lexicon-shelf:not(.vocabulary-shelf-skeleton)");
  await compareLoadingLayout(shelf, renderToStaticMarkup(createElement(VocabularyShelfSkeleton)), [
    ".vocabulary-toolbar", ".vocabulary-recall", ".vocabulary-rank-rail", ".vocabulary-rank-band",
    ".vocabulary-study__word", ".vocabulary-study__grid > li:nth-child(9)",
  ]);
});

test("leaves the same space below the current sentence with or without an episode picker", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const gaps: number[] = [];
  for (const key of ["video.e2e-native", "video.e2e-long-transcript"]) {
    await page.goto(`/learn/media/${key}`);
    await expect(page.getByText("播放器已就绪")).toBeVisible();
    const segment = page.locator(".media-current-segment");
    const source = await segment.locator("p[lang=es]").boundingBox();
    const translation = await segment.locator(".media-current-segment__translation").boundingBox();
    expect(source!.width).toBeGreaterThan(240);
    expect(Math.abs(source!.x - translation!.x)).toBeLessThan(2);
    const current = await segment.boundingBox();
    const transcript = await page.locator(".media-learning-workbench__transcript").boundingBox();
    gaps.push(transcript!.y - current!.y - current!.height);
  }
  expect(Math.abs(gaps[0] - gaps[1])).toBeLessThan(2);
});
