import { expect, test, type Page } from "@playwright/test";

const e2eBaseUrl = `http://127.0.0.1:${process.env.PLAYWRIGHT_PORT ?? "3100"}`;

async function authenticate(page: Page) {
  await page.context().addCookies([
    {
      name: "spanish-e2e-user",
      value: "00000000-0000-4000-8000-000000000001",
      url: e2eBaseUrl,
    },
  ]);
}

test("keeps the translator pin available at the desktop threshold", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");
  await authenticate(page);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto("/read/article/article.sueno-first-cafe@1");
  await page.getByRole("button", { name: /^café/ }).click();

  await expect(page.getByRole("button", { name: "固定翻译器" })).toBeVisible();
});

test("keeps the desktop translator beside the article at maximized viewport widths", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-chromium");
  await authenticate(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/read/article/article.sueno-first-cafe@1");
  await page.getByRole("button", { name: /^cafetería/ }).click();
  const tools = page.getByRole("dialog", { name: "解释" });
  await expect(tools).toBeVisible();

  for (const width of [960, 1024, 1280, 1600, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await Promise.all([
      page.locator(".article-reader__content").boundingBox(),
      tools.boundingBox(),
    ]);
    expect(boxes[0], `article content should render at ${width}px`).not.toBeNull();
    expect(boxes[1], `translator should render at ${width}px`).not.toBeNull();
    if (!boxes[0] || !boxes[1]) continue;
    expect(boxes[0].x + boxes[0].width, `article must end before translator at ${width}px`).toBeLessThanOrEqual(boxes[1].x);
    expect(boxes[1].x + boxes[1].width, `translator must stay inside viewport at ${width}px`).toBeLessThanOrEqual(width);
  }
});

test("moves an explicit article transfer into the oral practice context", async ({ page }) => {
  await authenticate(page);
  await page.goto("/read/article/article.sueno-first-cafe@1");

  await expect(page.getByTestId("article-transfer")).toHaveCount(0);
  await page.getByText("读完后练口语", { exact: true }).click();
  await expect(page.getByTestId("article-transfer")).toBeVisible();
  await expect(page.getByRole("button", { name: /说说文章讲了什么/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /说说你的看法/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /联系到自己的生活/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /和角色聊两句/ })).toBeVisible();

  await page.getByRole("button", { name: /说说你的看法/ }).click();
  await expect(page.getByLabel("口语迁移草稿")).toBeVisible();
  await expect(page.getByRole("link", { name: "进入口语复核" })).toHaveAttribute(
    "href",
    "/learn/practice?article=article.sueno-first-cafe%401&transfer=opinion",
  );

  await page.getByRole("link", { name: "进入口语复核" }).click();
  await expect(page).toHaveURL(/\/learn\/practice\?article=article\.sueno-first-cafe%401&transfer=opinion$/);
  await expect(page.getByTestId("article-transfer-context")).toContainText("说说你的看法");
  await expect(page.getByTestId("article-transfer-context")).toContainText("只有你主动用声音回答时");
});

test("opens reader tools on demand and explains a selected word", async ({ page }) => {
  await authenticate(page);
  const wideDesktop = (page.viewportSize()?.width ?? 0) >= 1200;
  let explanationApiCalled = false;
  await page.route("**/api/v1/read/word-explanation", async (route) => {
    explanationApiCalled = true;
    await route.abort();
  });
  await page.goto("/read/article/article.sueno-first-cafe@1");

  const topbar = page.locator(".article-reader__topbar");
  const title = page.locator(".article-reader__topbar-title");
  const actions = page.locator(".article-reader__topbar-actions");
  await expect(topbar).toHaveCSS("position", "sticky");
  await expect(topbar).toHaveCSS("top", "0px");
  await expect(topbar).toHaveCSS("min-height", "64px");
  await expect(title).toContainText("Una conversación que empieza con un café");
  await expect(title).toHaveCSS("text-overflow", "ellipsis");
  if (wideDesktop) {
    await topbar.evaluate(async (node) => {
      await Promise.all(node.closest(".page-stack")?.getAnimations().map((animation) => animation.finished.catch(() => undefined)) ?? []);
    });
    const centers = await Promise.all([topbar, title].map((locator) => locator.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return box.left + box.width / 2;
    })));
    expect(Math.abs(centers[0] - centers[1])).toBeLessThan(2);
  }
  await expect(actions.getByRole("button")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Una conversación que empieza con un café" })).toBeVisible();
  await expect(page.getByText("Marta conoce a una compañera nueva en la cafetería del campus y descubre que una conversación sencilla puede abrir una relación inesperada.")).toHaveCount(0);
  await expect(page.getByText("来源已审核")).toHaveCount(0);
  await expect(page.locator(".article-reader__content")).toHaveCSS("border-top-width", "0px");
  await expect(page.locator(".article-reader__content")).toHaveCSS("box-shadow", "none");
  await expect(page.getByRole("progressbar", { name: "文章阅读进度" })).toBeVisible();

  await expect(page.getByRole("button", { name: "朗读" })).toBeVisible();
  await expect(page.getByRole("button", { name: "收藏" })).toBeVisible();
  await expect(page.getByRole("button", { name: "设置" })).toBeVisible();
  await expect(page.getByRole("button", { name: "解释" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "词典" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "口语" })).toHaveCount(0);
  await expect(page.locator(".article-reader__document-header")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const selectedWord = page.getByRole("button", { name: /^café/ });
  await selectedWord.click();
  await expect(selectedWord).toHaveClass(/is-translation-selection/u);
  const tools = page.getByRole("dialog", { name: "解释" });
  await expect(tools).toContainText("咖啡这种饮料；咖啡馆");
  await expect(tools.locator('[lang="zh-Hans"]').first()).toContainText(/\p{Script=Han}/u);
  await expect(tools.getByRole("link", { name: /Tatoeba/ }).first()).toHaveAttribute("href", /^https:\/\/tatoeba\.org\//u);
  expect(explanationApiCalled).toBe(false);
  const activeTools = page.getByRole("dialog", { name: "解释" });
  const sidebarOverflow = await activeTools.evaluate((node) => ({ panel: node.scrollWidth <= node.clientWidth }));
  expect(sidebarOverflow.panel).toBe(true);

  if (wideDesktop) {
    const bodyWidthBeforePin = await page.locator(".article-reader__body").evaluate((node) => node.getBoundingClientRect().width);
    const toolsBoxBeforeDrag = await activeTools.boundingBox();
    const dragHandle = page.getByTestId("translator-drag-handle");
    if (toolsBoxBeforeDrag) {
      await dragHandle.hover({ position: { x: 24, y: 20 } });
      await page.mouse.down();
      await page.mouse.move(toolsBoxBeforeDrag.x - 120, toolsBoxBeforeDrag.y + 150);
      await page.mouse.up();
      const toolsBoxAfterDrag = await activeTools.boundingBox();
      expect(toolsBoxAfterDrag?.x).not.toBe(toolsBoxBeforeDrag.x);
    }
    const pin = page.getByRole("button", { name: "固定翻译器" });
    await pin.click();
    await expect(page.locator(".article-reader")).toHaveClass(/article-reader--tools-pinned/u);
    const pinnedBoxes = await Promise.all([page.locator(".article-reader__content"), activeTools].map((locator) => locator.boundingBox()));
    expect(pinnedBoxes[0]).not.toBeNull();
    expect(pinnedBoxes[1]).not.toBeNull();
    if (pinnedBoxes[0] && pinnedBoxes[1]) expect(pinnedBoxes[0].x + pinnedBoxes[0].width).toBeLessThanOrEqual(pinnedBoxes[1].x);
    const bodyWidthAfterPin = await page.locator(".article-reader__body").evaluate((node) => node.getBoundingClientRect().width);
    expect(bodyWidthAfterPin).toBeGreaterThanOrEqual(bodyWidthBeforePin - 1);
    await page.getByRole("heading", { name: "Una conversación que empieza con un café" }).click();
    await expect(activeTools).toBeVisible();
    await page.getByRole("button", { name: "取消固定翻译器" }).click();
    await page.getByRole("heading", { name: "Una conversación que empieza con un café" }).click();
    await expect(activeTools).toHaveCount(0);
    await expect(selectedWord).not.toHaveClass(/is-translation-selection/u);
  } else {
    await expect(page.getByRole("button", { name: "固定翻译器" })).toBeHidden();
    await page.locator(".article-reader__scrim").click({ position: { x: 8, y: 8 } });
  }

  await page.getByRole("button", { name: "朗读" }).click();
  const listenPanel = page.getByRole("dialog", { name: "朗读" });
  await expect(listenPanel).toContainText(/当前：第 \d+ 段/u);
  const currentParagraphText = await listenPanel.textContent();
  const currentParagraph = Number(currentParagraphText?.match(/当前：第 (\d+) 段/u)?.[1]);
  expect(currentParagraph).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: `朗读第 ${currentParagraph} 段` })).toBeVisible();
  await expect(page.locator(`[data-reader-position="${currentParagraph - 1}"]`)).toHaveClass(/is-listen-target/u);
  if (wideDesktop) await page.getByRole("heading", { name: "Una conversación que empieza con un café" }).click();
  else await page.locator(".article-reader__scrim").click({ position: { x: 8, y: 8 } });

  await page.getByRole("button", { name: "设置" }).click();
  const settings = page.getByRole("dialog", { name: "设置" });
  await expect(settings.getByRole("heading", { name: "Serene Woman 女声" })).toBeVisible();
  await expect(settings.getByText(/Serene Woman/u)).toHaveCount(1);
  await expect(settings.getByRole("button", { name: "试听 Serene Woman 女声" })).toBeVisible();
  await expect(settings.getByRole("combobox", { name: "字号" })).toBeVisible();

  if (wideDesktop) await page.getByRole("heading", { name: "Una conversación que empieza con un café" }).click();
  else await page.locator(".article-reader__scrim").click({ position: { x: 8, y: 8 } });
  await expect(page.getByRole("button", { name: "设置" })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("keeps a dictionary meaning during a rate limit and reuses the retried explanation", async ({ page }) => {
  await authenticate(page);
  let requests = 0;
  const contextualMeaning = "这里指玛尔塔走进的校园咖啡馆。";
  await page.route("**/api/v1/read/word-explanation", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ word: "cafetería", selectionType: "word" });
    requests += 1;
    const event = requests === 1
      ? { type: "error", error: {
        code: "RATE_LIMITED", message: "AI 解释服务繁忙，请稍后重试。", retryable: true,
        details: { retryAfterSeconds: 2 },
      } }
      : { type: "done", explanation: {
        partOfSpeech: "名词", meaning: "咖啡馆", contextualMeaning, example: "Voy a la cafetería.", exampleTranslation: "我去咖啡馆。", conjugation: null,
        provider: "minimax", modelVersion: "MiniMax-M3.1-Flash", providerRequestId: "e2e-retry",
        latencyMs: 1, estimatedCostMicros: null,
      } };
    await route.fulfill({ status: 200, contentType: "application/x-ndjson", body: JSON.stringify(event) + "\n" });
  });

  // Wait for the reader's mount effect before selecting text, then control the retry clock.
  await Promise.all([
    page.waitForRequest("**/api/v1/read/articles/*/state"),
    page.goto("/read/article/article.sueno-first-cafe@1"),
  ]);
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 60_000);
  const word = page.getByRole("button", { name: /^cafetería/ });
  const tools = page.getByRole("dialog", { name: "解释" });
  const retry = tools.getByRole("button", { name: /重试解释/ });
  await word.click();
  await expect(tools).toContainText("词典释义");
  await expect(tools).toContainText("咖啡馆");
  await expect(retry).toBeDisabled();
  await page.clock.runFor(1_000);
  await expect(retry).toBeDisabled();
  await page.clock.runFor(1_000);
  await expect(retry).toBeEnabled();
  expect(requests).toBe(1);

  await retry.click();
  await expect(tools).toContainText(contextualMeaning);
  await expect(retry).toHaveCount(0);
  await expect(tools).toContainText("我去咖啡馆。");
  expect(requests).toBe(2);
  await page.keyboard.press("Escape");
  await expect(tools).toHaveCount(0);
  await word.click();
  await expect(tools).toContainText(contextualMeaning);
  expect(requests).toBe(2);
});

test("explains a selected sentence", async ({ page }) => {
  await authenticate(page);
  await page.route("**/api/v1/read/word-explanation", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ selectionType: "sentence" });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ apiVersion: "v1", data: {
        partOfSpeech: "句子",
        meaning: "下课后，玛尔塔走进校园里的咖啡馆。",
        contextualMeaning: "这句话交代了人物进入咖啡馆的时间、地点和原因。",
        example: "Después de clase, voy a una cafetería.", exampleTranslation: "下课后，我去一家咖啡馆。", conjugation: null,
        provider: "minimax",
        modelVersion: "MiniMax-M3",
        providerRequestId: "e2e-sentence-explanation",
        latencyMs: 1,
        estimatedCostMicros: null,
      } }),
    });
  });
  await page.goto("/read/article/article.sueno-first-cafe@1");
  await page.getByRole("button", { name: "设置" }).click();
  await page.getByRole("dialog", { name: "设置" }).waitFor();
  await page.keyboard.press("Escape");
  const paragraph = page.locator('[data-reader-position="0"]');
  const selectedText = await paragraph.evaluate((node) => {
    const tokens = node.querySelectorAll<HTMLElement>(".reader-token");
    const start = tokens[1]?.firstChild;
    const end = tokens[3]?.firstChild;
    if (!start || !end) throw new Error("sentence tokens missing");
    const range = document.createRange();
    range.setStart(start, 0);
    range.setEnd(end, end.textContent?.length ?? 0);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const value = range.toString();
    node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    return value;
  });
  expect(selectedText).toContain("clase");
  await expect(page.getByRole("button", { name: "解析所选句子" })).toHaveCount(0);
  await expect(paragraph.locator(".reader-token.is-translation-selection")).toHaveCount(3);
  await expect(page.getByRole("dialog", { name: "解释" })).toContainText("这句话交代了人物进入咖啡馆的时间、地点和原因。");
});

test("translates a sentence dragged backwards from a word boundary", async ({ page }) => {
  await authenticate(page);
  await page.route("**/api/v1/read/word-explanation", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ selectionType: "sentence" });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ apiVersion: "v1", data: {
        partOfSpeech: "句子",
        meaning: "从词边界开始的真实鼠标拖拽也必须解析整句。",
        contextualMeaning: "按下点落在单词左边界时不能丢失选择。",
        example: "Después de clase, voy a una cafetería.", exampleTranslation: "下课后，我去一家咖啡馆。", conjugation: null,
        provider: "minimax",
        modelVersion: "MiniMax-M3",
        providerRequestId: "e2e-mouse-drag",
        latencyMs: 1,
        estimatedCostMicros: null,
      } }),
    });
  });
  await page.goto("/read/article/article.sueno-first-cafe@1");
  const paragraph = page.locator('[data-reader-position="0"]');
  const tokens = paragraph.locator(".reader-token");
  await expect(tokens.first()).toBeVisible();
  await page.waitForTimeout(200);
  const press = await tokens.nth(4).boundingBox();
  const release = await tokens.nth(1).boundingBox();
  if (!press || !release) throw new Error("sentence tokens missing");
  const y = press.y + press.height / 2;
  // Pressing on the left edge of a word is the case Chrome used to cancel when
  // every word token was a tab stop.
  await page.mouse.move(press.x + 1, y);
  await page.mouse.down();
  const steps = 8;
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(press.x + 1 + ((release.x - press.x) * step) / steps, y);
    await page.waitForTimeout(10);
  }
  await page.mouse.up();

  await expect(page.getByRole("dialog", { name: "解释" })).toContainText("从词边界开始的真实鼠标拖拽也必须解析整句。");
  const selected = paragraph.locator(".reader-token.is-translation-selection");
  expect(await selected.count()).toBeGreaterThan(1);
  await expect(selected.first()).toBeVisible();
});

test("explains a dragged sentence whose selection stops between words", async ({ page }) => {
  await authenticate(page);
  await page.route("**/api/v1/read/word-explanation", async (route) => {
    expect(route.request().postDataJSON()).toMatchObject({ selectionType: "sentence" });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ apiVersion: "v1", data: {
        partOfSpeech: "句子",
        meaning: "下课后，玛尔塔走进校园里的咖啡馆。",
        contextualMeaning: "拖选停在词间空白时也必须解析整句。",
        example: "Después de clase, voy a una cafetería.", exampleTranslation: "下课后，我去一家咖啡馆。", conjugation: null,
        provider: "minimax",
        modelVersion: "MiniMax-M3",
        providerRequestId: "e2e-whitespace-boundary",
        latencyMs: 1,
        estimatedCostMicros: null,
      } }),
    });
  });
  await page.goto("/read/article/article.sueno-first-cafe@1");
  const paragraph = page.locator('[data-reader-position="0"]');
  // A real drag commonly releases the pointer on the space after a word, which
  // must not cancel the sentence translation.
  const selectedText = await paragraph.evaluate((node) => {
    const tokens = node.querySelectorAll<HTMLElement>(".reader-token");
    const start = tokens[1]?.nextSibling;
    const end = tokens[4]?.nextSibling;
    if (!start || !end) throw new Error("whitespace boundaries missing");
    const range = document.createRange();
    range.setStart(start, 0);
    range.setEnd(end, end.textContent?.length ?? 0);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    const value = range.toString();
    node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    return value;
  });
  expect(selectedText.trim()).toBe("clase, Marta entra");
  await expect(paragraph.locator(".reader-token.is-translation-selection")).toHaveCount(3);
  await expect(page.getByRole("dialog", { name: "解释" })).toContainText("拖选停在词间空白时也必须解析整句。");
});
