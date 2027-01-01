import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

const catalog: { title: string; creator_id: string }[] = JSON.parse(
  readFileSync(new URL("../../../fixtures/catalog.json", import.meta.url), "utf8"),
);

const inventory: { items: { item_id: string; status: string; reason?: string }[] } = JSON.parse(
  readFileSync(new URL("../../../fixtures/inventory.json", import.meta.url), "utf8"),
);
const unavailable = inventory.items.filter((record) => record.status === "unavailable").map((record) => record.item_id);

async function navigate(page: Page, name: string) {
  const menu = page.getByRole("button", { name: "Open navigation" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true }).click();
}

test("viewer launches a profile, plays and saves a clip, reranks and resets", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Fresh Start/ }).click();
  await expect(page.getByRole("heading", { name: "For You" })).toBeVisible();
  await page.getByRole("button", { name: "Play The Blue Hour" }).click();
  const media = page.locator("video");
  await expect(media).toBeVisible();
  await expect.poll(() => media.evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(1);
  await media.evaluate(async (video: HTMLVideoElement) => { video.playbackRate = 8; await video.play(); });
  await expect(page.getByText("Clip finished · The Blue Hour").last()).toBeVisible();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: /Refresh for You/ }).click();
  await expect(page.getByText(/Feed refreshed/).last()).toBeVisible();
  await page.getByLabel("Freeze candidate pool").check();
  await page.getByLabel("Exploration", { exact: true }).focus();
  await page.keyboard.press("End");
  await expect(page.locator('output[for="feed-exploration"]')).toHaveText("100%");
  await expect(page.locator(".rank-change").first()).toBeVisible();
  await page.getByRole("link", { name: "Open full rank inspector" }).click();
  await expect(page.getByRole("heading", { name: "Score breakdown" })).toBeVisible();
  await navigate(page, "Preferences");
  await expect(page.getByRole("link", { name: "The Blue Hour" })).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByText("No activity yet.")).toBeVisible();
});

test("lab renders data and exports a reproducible synthetic comparison", async ({ page }, testInfo) => {
  await page.goto("/lab/evaluation/");
  await expect(page.getByRole("table")).toBeVisible();
  await page.getByLabel("Split").selectOption("validation");
  await expect(page.getByRole("caption")).toHaveText(/validation/);
  await page.getByLabel("Chart metric").selectOption("recall");
  await expect(page.getByLabel("Chart metric")).toHaveValue("recall");
  if (process.env.FEEDCRAFT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("evaluation.png"), fullPage: true });
  await navigate(page, "Policy Simulator");
  await page.getByRole("button", { name: "Play replay" }).click();
  await expect(page.getByRole("button", { name: "After event 1" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "After event 2" }).click();
  const creatorCheck = page.getByRole("region", { name: "Creator Exposure Guardrail" });
  await expect(creatorCheck.getByRole("row", { name: /Creator concentration/ }).getByRole("cell")).toHaveText(["0.340", "0.200"]);
  await expect(creatorCheck.getByRole("row", { name: /Simulated relevance/ }).getByRole("cell")).toHaveText(["0.927", "0.863"]);
  await creatorCheck.getByText("See clips and creators").press("Enter");
  await expect(creatorCheck.getByRole("listitem")).toHaveCount(20);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export experiment JSON" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("feedcraft-experiment.json");
  const report = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(report.comparisons).toHaveLength(2);
  expect(report.creator_exposure.policy.candidate_ids).toHaveLength(catalog.length - unavailable.length);
  expect(report.inventory_gate.gate_on.unavailable_shown).toBe(0);
  expect(report.inventory_gate.pools).toHaveLength(30);
  expect(report.creator_exposure.concentration_change).toBeLessThan(0);
  expect(typeof report.creator_exposure.ndcg_change).toBe("number");
});

test("unavailable clips stay out of the queue and cannot be played", async ({ page }, testInfo) => {
  await page.goto("/feed/");
  const queue = page.getByRole("region", { name: "Ranked clips" });
  await expect(queue.getByRole("listitem")).toHaveCount(12);
  await expect(page.getByText("12 picks from 90 eligible")).toBeVisible();
  // Open Flame would rank fifth on a cold start without the gate.
  await expect(queue.getByText("Open Flame")).toHaveCount(0);

  await page.goto("/why/current/");
  const removals = page.getByRole("listitem").filter({ hasText: "Open Flame" });
  await expect(removals).toContainText("unavailable: license expired");

  await page.goto("/catalog/");
  await page.getByLabel("Search clips").fill("open flame");
  await expect(page.locator(".catalog-card").filter({ hasText: "Open Flame" }).getByText("Unavailable")).toBeVisible();
  await page.goto("/watch/open-flame/");
  await expect(page.getByRole("status").filter({ hasText: "Not available to watch" })).toContainText("license expired");
  await expect(page.getByRole("button", { name: "Play Open Flame" })).toHaveCount(0);
  await expect(page.locator(".clip-actions")).toHaveCount(0);
  await expect(page.getByText("This clip is unavailable, so it was removed before ranking.")).toBeVisible();

  await page.goto("/lab/simulator/");
  const gate = page.getByRole("region", { name: "Inventory Availability Gate" });
  await expect(gate.getByRole("row", { name: /^Unavailable clips queued/ }).getByRole("cell")).toHaveText(["96", "0"]);
  await expect(gate.getByRole("row", { name: /Eligible fill rate/ }).getByRole("cell")).toHaveText(["63.0%", "81.0%"]);
  await gate.getByText("See unavailable clips").click();
  await expect(gate.getByRole("listitem")).toHaveCount(unavailable.length);
  if (process.env.FEEDCRAFT_SCREENSHOTS) await gate.screenshot({ path: testInfo.outputPath("inventory-gate.png") });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("search relevance scorecard compares rankers on frozen labels and exports reproducible results", async ({ page }, testInfo) => {
  await page.goto("/lab/evaluation/");
  await navigate(page, "Search Relevance");
  await expect(page.getByRole("heading", { name: "Search Relevance", level: 1 })).toBeVisible();
  const scorecard = page.getByRole("region", { name: "Scorecard", exact: true });
  await expect(scorecard.getByRole("row", { name: /MRR@10/ }).getByRole("cell")).toHaveText(["0.743", "0.833", "+0.090 (better)"]);
  await expect(scorecard.getByRole("row", { name: /Judged non-relevant/ }).getByRole("cell")).toHaveText(["4", "0", "-4 (better)"]);
  await expect(scorecard.getByText("Per query: 4 improved, 2 regressed, 24 unchanged.", { exact: false })).toBeVisible();

  const diagnostics = page.getByRole("region", { name: "Query diagnostics", exact: true });
  await diagnostics.getByLabel("Show").selectOption("regressed");
  await expect(diagnostics.getByRole("row")).toHaveCount(3);
  await diagnostics.getByRole("button", { name: "lap", exact: true }).click();
  const detail = page.getByRole("region", { name: /Query .lap./ });
  await expect(detail.getByText("Lamps & Laps (Grade 2)", { exact: false })).toBeVisible();
  if (process.env.FEEDCRAFT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("search-relevance.png"), fullPage: true });

  await page.getByLabel("Ranking method").selectOption("exact");
  await expect(scorecard.getByRole("row", { name: /MRR@10/ }).getByRole("cell")).toHaveText(["0.743", "0.743", "No change"]);
  await expect(page.getByText(/Exploratory settings/)).toBeVisible();
  await page.getByRole("button", { name: "Restore candidate v1" }).click();
  await expect(scorecard.getByRole("row", { name: /MRR@10/ }).getByRole("cell")).toHaveText(["0.743", "0.833", "+0.090 (better)"]);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export search scorecard JSON" }).click();
  const report = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(report.relevance_set).toBe("search-relevance-v1");
  expect(report.rows).toHaveLength(30);
  expect(report.changes).toEqual({ improved: 4, regressed: 2, unchanged: 24, order_changed: 8 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations).toEqual([]);
});

test("feed creator cap is optional, persists across reload, and can be disabled", async ({ page }) => {
  await page.goto("/feed/");
  await expect(page.getByRole("button", { name: "Refresh for You" })).toBeEnabled();
  const cap = page.getByRole("checkbox", { name: "Limit to 2 clips per creator" });
  const titles = page.getByRole("region", { name: "Ranked clips" }).locator(".lineup-copy strong");
  const baseline = await titles.allTextContents();
  await expect(cap).not.toBeChecked();
  await cap.press("Space");
  await expect(cap).toBeChecked();
  const guarded = await titles.allTextContents();
  expect(guarded).toHaveLength(12);
  expect(guarded).not.toEqual(baseline);
  const counts = new Map<string, number>();
  for (const title of guarded) {
    const creator = catalog.find((clip) => clip.title === title)!.creator_id;
    counts.set(creator, (counts.get(creator) ?? 0) + 1);
  }
  expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  await page.reload();
  await expect(cap).toBeChecked();
  await expect(titles).toHaveText(guarded);
  await cap.uncheck();
  await expect(titles).toHaveText(baseline);
});

test("viewer undoes refreshed and pending feedback and recovers the previous queue", async ({ page }) => {
  await page.goto("/feed/");
  const refresh = page.getByRole("button", { name: "Refresh for You" });
  await expect(refresh).toBeEnabled();
  const titles = page.getByRole("region", { name: "Ranked clips" }).locator(".lineup-copy strong");
  const baseline = await titles.allTextContents();
  const undo = page.getByRole("button", { name: /^Undo .* on / }).first();
  await expect(page.getByRole("button", { name: "No feedback to undo" }).first()).toBeDisabled();

  await page.getByRole("button", { name: "♡ Like", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await refresh.click();
  await expect(page.getByText(/Feed refreshed/).last()).toBeVisible();
  const changed = await titles.allTextContents();
  expect(changed).not.toEqual(baseline);

  await expect(undo).toHaveAccessibleName(`Undo save on ${baseline[0]}`);
  await undo.click();
  await expect(page.getByText(/Undid save .* queue re-ranked/).last()).toBeVisible();
  await expect(page.getByRole("button", { name: "Saved" })).toHaveCount(0);
  await page.getByRole("button", { name: `Undo like on ${baseline[0]}` }).first().click();
  await expect(titles).toHaveText(baseline);
  await expect(page.getByRole("button", { name: "♡ Like", exact: true })).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "Dislike", exact: true }).click();
  const toast = page.locator(".status-note").last();
  await expect(toast).toContainText("Disliked");
  if (process.env.FEEDCRAFT_SCREENSHOTS) await page.screenshot({ path: test.info().outputPath("feedback-undo.png") });
  await toast.getByRole("button", { name: `Undo dislike on ${baseline[0]}` }).click();
  await expect(page.getByText(/Undid dislike .* had not reached your queue/).last()).toBeVisible();
  await expect(refresh.locator(".pending-count")).toHaveCount(0);
  await expect(titles).toHaveText(baseline);

  await page.reload();
  await expect(titles).toHaveText(baseline);
  await expect(page.getByRole("button", { name: "No feedback to undo" }).first()).toBeDisabled();
});

test("discovery passes automated accessibility checks and fits the viewport", async ({ page }, testInfo) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Discover", level: 1 })).toBeVisible();
  // The score fades in from partial opacity; scan contrast after the transition settles.
  await expect(page.locator(".score-head strong")).toHaveCSS("opacity", "1");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations).toEqual([]);
  if (process.env.FEEDCRAFT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("discovery.png"), fullPage: true });
});

test("the optional API retries only unaccepted events and preserves progress across reloads", async ({ page }) => {
  test.skip(!process.env.FEEDCRAFT_TEST_API, "Local API integration fixture is disabled");
  const uploads: string[] = [];
  await page.route("**/api/interactions", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    uploads.push(route.request().postDataJSON().event_type);
    if (uploads.length === 2) {
      await route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": "*" } });
    } else {
      await route.continue();
    }
  });
  await page.goto("/profile/");
  await page.getByLabel(/Use local API/).check();
  await navigate(page, "For You");
  await page.getByRole("button", { name: "♡ Like", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  const refresh = page.getByRole("button", { name: /Refresh for You/ });
  await refresh.click();
  await expect(page.getByRole("status").filter({ hasText: /local API is unavailable/ })).toBeVisible();
  await refresh.click();
  await expect(page.getByText("synthetic-als-v1", { exact: true })).toBeVisible();
  expect(uploads).toEqual(["like", "save", "save"]);

  await page.reload();
  await expect(refresh).toBeEnabled();
  await page.getByRole("checkbox", { name: "Limit to 2 clips per creator" }).check();
  const refreshed = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/recommendations"));
  await refresh.click();
  const response = await refreshed;
  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON().ranking_policy.creator_cap).toBe(2);
  expect(uploads).toEqual(["like", "save", "save"]);
  await navigate(page, "Preferences");
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.getByText("No activity yet.")).toBeVisible();
});

test("undo is unavailable while an API refresh is in flight", async ({ page }) => {
  test.skip(!process.env.FEEDCRAFT_TEST_API, "Local API integration fixture is disabled");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/recommendations", async (route) => {
    if (route.request().method() === "POST") await pending;
    await route.continue();
  });
  try {
    await page.goto("/profile/");
    await page.getByLabel(/Use local API/).check();
    await page.goto("/feed/");
    await page.getByRole("button", { name: "♡ Like", exact: true }).click();
    await page.getByRole("button", { name: "Save" }).click();
    const toastUndo = page.locator(".status-note").last().getByRole("button", { name: /^Undo save on / });
    await expect(toastUndo).toBeEnabled();
    const started = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/recommendations"));
    await page.getByRole("button", { name: /Refresh for You/ }).click();
    await started;
    await expect(page.getByRole("button", { name: /^Undo save on / }).first()).toBeDisabled();
    await expect(toastUndo).toBeDisabled();
    release();
    await expect(page.getByText("synthetic-als-v1", { exact: true })).toBeVisible();
    await expect(page.getByText("Earlier feedback was sent to the local API")).toBeVisible();
    await expect(page.getByRole("button", { name: "No feedback to undo" }).first()).toBeDisabled();
  } finally {
    release();
    await page.goto("/profile/");
    await page.getByRole("button", { name: "Reset demo" }).click();
  }
});

test("leaving the feed cancels an in-flight API refresh", async ({ page }) => {
  test.skip(!process.env.FEEDCRAFT_TEST_API, "Local API integration fixture is disabled");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/recommendations", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    await pending;
    await route.abort().catch(() => { /* request was already cancelled */ });
  });

  try {
    await page.goto("/profile/");
    await page.getByLabel(/Use local API/).check();
    await navigate(page, "For You");
    const started = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/recommendations"));
    await page.getByRole("button", { name: /Refresh for You/ }).click();
    const request = await started;
    const [cancelled] = await Promise.all([
      page.waitForEvent("requestfailed", { predicate: (failed) => failed === request, timeout: 3500 }),
      navigate(page, "Preferences"),
    ]);
    expect(cancelled).toBe(request);
    await expect(page.getByText("No activity yet.")).toBeVisible();
  } finally {
    release();
  }
});

test("carousel supports keyboard navigation and touch swipes", async ({ page }, testInfo) => {
  await page.goto("/feed/");
  await expect(page.getByRole("button", { name: "Refresh for You" })).toBeEnabled();
  const carousel = page.getByLabel(/Clip carousel/);
  if (testInfo.project.name === "mobile") {
    await carousel.evaluate((target) => {
      const start = new Touch({ identifier: 1, target, clientX: 270, clientY: 300 });
      const end = new Touch({ identifier: 1, target, clientX: 110, clientY: 308 });
      target.dispatchEvent(new TouchEvent("touchstart", { touches: [start], bubbles: true }));
      target.dispatchEvent(new TouchEvent("touchend", { changedTouches: [end], bubbles: true }));
    });
  } else {
    await carousel.focus();
    await page.keyboard.press("ArrowRight");
  }
  await expect(page.getByRole("button", { name: /Night Shift/, pressed: true })).toBeVisible();
  await page.getByRole("button", { name: "Previous clip" }).click();
  await expect(page.getByRole("button", { name: /The Blue Hour/, pressed: true })).toBeVisible();
});

test("genre guide filters the catalog and opens a playable clip", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Browse all clips" }).click();
  await expect(page.getByText("12 of 102 matching clips")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(accessibility.violations).toEqual([]);
  if (process.env.FEEDCRAFT_SCREENSHOTS) await page.screenshot({ path: testInfo.outputPath("catalog-guide.png"), fullPage: false });
  await page.getByRole("button", { name: "Show more clips" }).click();
  await expect(page.getByText("24 of 102 matching clips")).toBeVisible();
  const guide = page.getByRole("region", { name: "Explore by genre" });
  await expect(guide.getByRole("button")).toHaveCount(10);
  await guide.getByRole("button", { name: /^Travel/ }).click();
  await expect(page.getByRole("heading", { name: "Travel clips" })).toBeFocused();
  await expect(page.getByRole("combobox", { name: "Genre", exact: true })).toHaveValue("Travel");
  await page.getByRole("searchbox", { name: "Search clips" }).fill("oasis road");
  await expect(page.getByText("1 of 1 matching clip")).toBeVisible();
  const clip = page.getByRole("link", { name: /Oasis Road/ });
  await expect(clip.locator(".genre-label").first()).toHaveText("Travel");
  await expect(clip.locator(".genre-label-secondary")).toHaveText("Nature");
  await clip.click();
  await page.getByRole("button", { name: "Play Oasis Road" }).click();
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Next clip" }).click();
  await expect(page).toHaveURL(/\/watch\/blue-hour\/$/);
});

test("catalog recovers from a filtered search, synonyms, a typo, and an unmatched query", async ({ page }) => {
  await page.goto("/catalog/");
  const search = page.getByRole("searchbox", { name: "Search clips" });
  const genre = page.getByRole("combobox", { name: "Genre", exact: true });
  const recovery = page.getByRole("region", { name: "No clips match your search" });
  await genre.selectOption("Food");
  await search.fill("oasis road");
  await expect(recovery).toContainText("The Food filter excludes results found in other genres.");
  await expect(genre).toHaveValue("Food");
  await recovery.getByRole("button", { name: "Search all genres (1 clip)" }).press("Enter");
  await expect(search).toHaveValue("oasis road");
  await expect(genre).toHaveValue("");
  await expect(page.getByRole("heading", { name: "All clips" })).toBeFocused();
  await expect(page.getByRole("link", { name: /Oasis Road/ })).toBeVisible();

  await genre.selectOption("Food");
  await search.fill("space documentary");
  await recovery.getByRole("button", { name: /Explore related clips across all genres/ }).click();
  await expect(search).toHaveValue("space documentary");
  await expect(genre).toHaveValue("");
  await expect(page.getByRole("heading", { name: "Related clips" })).toBeFocused();
  await expect(page.getByRole("link", { name: /Dome After Dark/ })).toBeVisible();

  await genre.selectOption("Travel");
  await search.fill("oasis raod");
  await recovery.getByRole("button", { name: /Search for “Oasis Road”/ }).click();
  await expect(genre).toHaveValue("Travel");
  await expect(page.getByRole("link", { name: /Oasis Road/ })).toBeVisible();
  await search.fill("oasis road unicorn");
  await expect(recovery).toContainText("No related clips were found");
  await expect(recovery.getByRole("button", { name: /Explore related clips/ })).toHaveCount(0);
  await expect(recovery.getByRole("button", { name: /Search all genres/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  const accessibility = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(accessibility.violations).toEqual([]);
  await recovery.getByRole("button", { name: /Browse Travel/ }).click();
  await expect(search).toHaveValue("");
  await expect(genre).toHaveValue("Travel");
});

test("fresh test link restores the cold-start order and still accepts feedback", async ({ page }) => {
  await page.goto("/feed/");
  const refresh = page.getByRole("button", { name: /Refresh for You/ });
  await expect(refresh).toBeEnabled();
  const ranked = page.getByRole("region", { name: "Ranked clips" });
  const titles = () => ranked.locator(".lineup-copy strong").allTextContents();
  const baseline = await titles();
  expect(baseline).toHaveLength(12);

  async function giveFeedback() {
    await page.getByRole("button", { name: "♡ Like", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await refresh.click();
    await expect(page.getByRole("status").filter({ hasText: /Feed refreshed.*positions changed/ })).toBeVisible();
  }

  await giveFeedback();
  const personalized = await titles();
  expect(personalized).not.toEqual(baseline);
  await page.getByLabel("Freeze candidate pool").check();
  await page.getByLabel("Exploration", { exact: true }).press("End");

  await page.goto("/test/");
  await expect(page).toHaveURL(/\/feed\/$/);
  await expect(refresh).toBeEnabled();
  await expect(page.getByLabel("Freeze candidate pool")).not.toBeChecked();
  await expect(page.locator('output[for="feed-exploration"]')).toHaveText("25%");
  await expect(page.getByRole("button", { name: "♡ Like", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  expect(await titles()).toEqual(baseline);

  await giveFeedback();
  expect(await titles()).toEqual(personalized);
  await page.reload();
  await expect(refresh).toBeEnabled();
  expect(await titles()).toEqual(personalized);
});
