/*
 * Screenshots of the editor's views of one record, in light and dark,
 * for the README's gallery and the docs: the form, the record tree, the
 * preview, the list of unsaved changes, the JSON comparison, the quality
 * check and the ML suggestions; and of the Patch2Vuln batch pages.
 *
 * The ML gateway's and Patch2Vuln's answers are made up here (see FAKE),
 * so neither service is needed, and the pictures show no real data.
 *
 * Needs a running Vulniverse in local mode (no login). Without RECORD,
 * it first saves scripts/demo-record.json (a made-up advisory) as a new
 * draft and uses that. The edits for the change views are never saved:
 * each view starts from a fresh load. From frontend/:
 *   node scripts/take-screenshots.mjs
 *
 * Options (environment variables):
 *   RECORD    an existing record to show instead of the demo record
 *   BASE      the editor's address     (default http://localhost:5173)
 *   OUT       where the .webp files go (default ../docs/docs/images/screenshots)
 *   CHROMIUM  path to a Chromium binary, if Playwright's own isn't installed
 *   ONLY      only these pictures, comma-separated, e.g. ONLY=batch,batch-form
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { chromium } from "@playwright/test";

const BASE = process.env.BASE ?? "http://localhost:5173";
const OUT = process.env.OUT ?? "../docs/docs/images/screenshots";
const SIZE = { width: 1600, height: 1000 };

const pngs = mkdtempSync(join(tmpdir(), "vulniverse-shots-"));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });

/** Opens a section or panel from the editor's sidebar. */
async function open(page, name) {
  await page.getByRole("button", { name, exact: true }).first().click();
}

/** Saves the demo record as a new draft; its id. */
async function createDemoRecord() {
  const page = await browser.newPage({ viewport: SIZE });
  page.setDefaultTimeout(15_000);
  const json = readFileSync(new URL("./demo-record.json", import.meta.url), "utf8");

  await page.goto(`${BASE}/editor/new`);
  await page.getByRole("button", { name: "Create as GCVE" }).click();
  await open(page, "Advanced JSON");
  await page.locator("textarea.json-source").fill(json);
  await page.getByRole("button", { name: "Apply JSON" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL(/\/editor\/\d+$/);

  const id = page.url().split("/").pop();
  await page.close();
  return id;
}

/**
 * Two unsaved edits, written for demo-record.json: a reworded title and
 * a removed problem type (its second one).
 */
async function edit(page) {
  await page.getByRole("button", { name: "Summary" }).click();
  await page.getByLabel("Title", { exact: true }).first()
    .fill("FlowIntel deadline notifications disclose private case and task titles");
  await page.getByRole("button", { name: "Classification" }).click();
  await page.locator(".card[data-path$='problemTypes.1'] > .card-header").getByRole("button", { name: "Remove" }).click();
}

/*
 * Made-up answers of the ML gateway and Patch2Vuln, served in place of
 * the backend's: plausible for the demo record, with placeholder
 * repositories and commit hashes.
 */
const commit = (repository, hash) => `https://github.com/example-org/${repository}/commit/${hash}`;

const FAKE = {
  "ml-gateway/severity": { severity: "Medium", confidence: 0.78, model: null },
  "ml-gateway/attack-techniques": {
    model: null,
    techniques: [
      { id: "T1213", name: "Data from Information Repositories", score: 0.74, predicted: true },
      { id: "T1078", name: "Valid Accounts", score: 0.61, predicted: true },
      { id: "T1087", name: "Account Discovery", score: 0.34, predicted: false },
      { id: "T1083", name: "File and Directory Discovery", score: 0.21, predicted: false },
      { id: "T1190", name: "Exploit Public-Facing Application", score: 0.17, predicted: false },
    ],
  },
  batches: {
    batches: [
      {
        id: 7, name: "Widget 2.4 security fixes", profile: "gcve-bcp-05-1.7",
        createdAt: "2026-11-28T09:12:00Z", createdBy: "Alex", total: 5, open: 1, completed: 4, reviewed: 2,
      },
      {
        id: 6, name: "Gadget backports", profile: "cve-5.2.0",
        createdAt: "2026-11-21T15:40:00Z", createdBy: "Sam", total: 3, open: 0, completed: 3, reviewed: 3,
      },
    ],
  },
  batch: {
    id: 7, name: "Widget 2.4 security fixes", profile: "gcve-bcp-05-1.7",
    createdAt: "2026-11-28T09:12:00Z", createdBy: "Alex", total: 5, open: 1, completed: 4, reviewed: 2,
    refreshError: null,
    candidates: [
      {
        id: 31, status: "completed", dismissed: false, recordId: 12,
        title: "Path traversal in Widget's file export allows reading arbitrary files",
        commitUrls: [commit("widget", "4f1c2a9d")],
      },
      {
        id: 32, status: "completed", dismissed: false, recordId: null,
        title: "Stored XSS in Widget comment rendering via crafted Markdown links",
        commitUrls: [commit("widget", "a83e77b0"), commit("widget", "c19d0e42")],
      },
      {
        id: 33, status: "completed", dismissed: false, recordId: null,
        title: "Widget API tokens are not invalidated when a user is removed",
        commitUrls: [commit("widget", "0be5d613")],
      },
      {
        id: 34, status: "completed", dismissed: true, recordId: null,
        title: "Typo fix in Widget's login error message",
        commitUrls: [commit("widget", "77ac1f08")],
      },
      {
        id: 35, status: "running", dismissed: false, recordId: null, title: null,
        commitUrls: [commit("widget-plugins", "e2f9b354"), commit("widget", "9d40c7aa"), commit("widget", "15bb6e21")],
      },
    ],
  },
};

/** Answers the editor's calls of `path` (under /api/v1/) with `body`. */
async function fake(page, path, body) {
  await page.route(`**/api/v1/${path}`, (route) => route.fulfill({ json: body }));
}

/** The views, each: get there from a freshly loaded record. */
const VIEWS = {
  editor: async (page) => {
    await page.getByRole("button", { name: "Affected products" }).click();
    const versions = page.locator("[data-path$='affected.0.versions']");
    // Open the first version, unless it already is (a single one opens by itself).
    const toggle = versions.locator(".card-header button").first();
    if ((await toggle.innerText()).includes("▸")) {
      await toggle.click();
    }
    // The versions at the top, below the editor's header.
    await versions.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await page.mouse.wheel(0, -24);
  },
  tree: async (page) => {
    await open(page, "Tree");
  },
  preview: async (page) => {
    await open(page, "Preview");
  },
  changes: async (page) => {
    await edit(page);
    await page.locator(".editor-unsaved-toggle").click();
  },
  "json-changes": async (page) => {
    await edit(page);
    await open(page, "Advanced JSON");
    await page.getByRole("button", { name: /^Changes/ }).click();
  },
  quality: async (page) => {
    await open(page, "Record Quality");
  },
  "ml-suggestions": async (page) => {
    await fake(page, "ml-gateway/severity", FAKE["ml-gateway/severity"]);
    await fake(page, "ml-gateway/attack-techniques", FAKE["ml-gateway/attack-techniques"]);
    await open(page, "ML suggestions");
    await page.getByRole("button", { name: "Classify", exact: true }).click();
    await page.getByText("Data from Information Repositories").waitFor();
  },
};

/** App pages, each: its address, and how to set it up once there. */
const PAGES = {
  "batch-form": {
    path: "/patch2vuln",
    async show(page) {
      await page.getByLabel("Name").fill("Widget 2.4 security fixes");
      // One vulnerability per line; two commits of one fix on the same line;
      // the last line isn't a commit, to show how the preview marks it.
      await page.getByLabel("GitHub commit URLs").fill([
        commit("widget", "4f1c2a9d"),
        `${commit("widget", "a83e77b0")} ${commit("widget", "c19d0e42")}`,
        commit("widget", "0be5d613"),
        "https://github.com/example-org/widget/pull/1288",
      ].join("\n"));
    },
  },
  batch: {
    path: "/patch2vuln/7",
    async show(page) {
      await page.getByText("Stored XSS in Widget").waitFor();
    },
  },
};

async function fakePatch2Vuln(page) {
  await fake(page, "patch2vuln/batches", FAKE.batches);
  await fake(page, "patch2vuln/batches/7", FAKE.batch);
}

const only = process.env.ONLY ? new Set(process.env.ONLY.split(",")) : null;
const wanted = ([name]) => !only || only.has(name);

/**
 * Saves the picture of `locator`'s box, from its top to the window's
 * bottom; with `fit`, only as far down as its content goes.
 */
async function shoot(page, locator, name, theme, fit = false) {
  const box = await locator.first().boundingBox();
  const top = Math.max(box.y, 0);
  const bottom = fit ? Math.min(box.y + box.height + 16, SIZE.height - 16) : SIZE.height - 16;
  const png = join(pngs, `${name}-${theme}.png`);
  await page.screenshot({
    path: png,
    clip: { x: box.x, y: top, width: box.width, height: bottom - top },
  });

  const webp = join(OUT, `${name}-${theme}.webp`);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", png, "-c:v", "libwebp", "-quality", "85", webp]);
  console.log(webp);
}

try {
  const views = Object.entries(VIEWS).filter(wanted);
  const pages = Object.entries(PAGES).filter(wanted);
  const record = views.length ? process.env.RECORD || await createDemoRecord() : null;
  if (record) console.log(`Record ${record}`);

  for (const theme of ["light", "dark"]) {
    const page = await browser.newPage({ viewport: SIZE, colorScheme: theme });
    page.setDefaultTimeout(15_000);
    // The dev server's Vue devtools buttons aren't part of the app.
    await page.addInitScript(() => {
      addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = "#__vue-devtools-container__, #vue-inspector-container { display: none !important; }";
        document.head.append(style);
      });
    });

    for (const [name, show] of views) {
      await page.goto(`${BASE}/editor/${encodeURIComponent(record)}`);
      await page.getByRole("button", { name: "Tree", exact: true }).first().waitFor();
      await show(page);
      await page.waitForTimeout(1500);

      // The editor only, not the app's own top bar around it.
      await shoot(page, page.locator(".vulniverse-editor"), name, theme);
    }

    await fakePatch2Vuln(page);

    for (const [name, { path, show }] of pages) {
      await page.goto(`${BASE}${path}`);
      await show(page);
      await page.waitForTimeout(1500);

      // The page's content, below the app's top bar.
      await shoot(page, page.locator("main"), name, theme, true);
    }

    await page.close();
  }
} finally {
  await browser.close();
  rmSync(pngs, { recursive: true, force: true });
}
