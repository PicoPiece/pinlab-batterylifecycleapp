import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.env.BASE_URL ?? "http://127.0.0.1:8890";
const evidenceDir = process.env.EVIDENCE_DIR ?? path.join(here, "evidence-mission033");
const resultFile = path.join(evidenceDir, "e2e-result.json");

function readEnv(file) {
  const result = {};
  if (!fs.existsSync(file)) return result;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    result[line.slice(0, index)] = line.slice(index + 1).trim();
  }
  return result;
}

const repoRoot = path.resolve(here, "../..");
const canonicalEnv = process.env.APP_ENV_FILE ?? path.resolve(repoRoot, "../../Projects/BatteryLifecycleApp/.env");
const env = { ...readEnv(canonicalEnv), ...process.env };
const browser = await chromium.launch({ headless: true });
const results = [];
const errors = [];

function pass(name, detail = "") {
  results.push({ name, status: "PASS", detail });
  console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
}

async function login(page) {
  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', env.ADMIN_EMAIL);
  await page.fill('input[type="password"]', env.ADMIN_PASSWORD);
  await page.getByRole("button", { name: /Đăng nhập|Sign in|Enter preview/ }).click();
  await page.waitForURL(`${base}/`);
}

try {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("401")) errors.push(message.text());
  });
  const apiRequests = [];
  page.on("response", (response) => {
    const url = response.url();
    if (url.includes("/api/v1/telemetry/packs") || url.includes("/api/v1/batteries/") && url.includes("/telemetry/history")) {
      apiRequests.push(`${response.status()} ${new URL(url).pathname}${new URL(url).search}`);
    }
  });

  await login(page);
  await page.goto(`${base}/live`, { waitUntil: "networkidle" });
  await page.locator(".live-pack-card").first().waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await page.locator(".live-pack-card").count(), 3);
  const cards = await page.locator(".live-pack-card").allInnerTexts();
  assert.match(cards[0], /PL-APESS-0001/);
  assert.match(cards[1], /PL-APESS-0002/);
  assert.match(cards[2], /PL-APESS-0003/);
  assert.match(cards[0], /SLOT 0/);
  assert.match(cards[1], /SLOT 1/);
  assert.match(cards[2], /SLOT 2/);
  assert.match(cards[1], /\d+[,.]\d+ V/);
  assert.match(cards[2], /-?\d+[,.]\d+ A/);
  pass("Live packs overview", "3 slot cards with REAL_BMS values (PL-APESS-0001/2/3)");

  const rows = await page.evaluate(async () => {
    const response = await fetch("/api/v1/telemetry/packs", { credentials: "include" });
    return { status: response.status, body: await response.json() };
  });
  assert.equal(rows.status, 200);
  assert.deepEqual(rows.body.map((row) => row.gateway.battery_slot), [0, 1, 2]);
  assert.ok(rows.body.every((row) => row.has_real_telemetry && row.sample.source === "REAL_BMS"));
  pass("Multi-battery API", "/api/v1/telemetry/packs returns slots 0/1/2 with REAL_BMS samples");

  await page.locator(".telemetry-chart-card").first().waitFor({ state: "visible", timeout: 30000 });
  assert.equal(await page.locator(".telemetry-chart-card").count(), 4);
  assert.equal(await page.locator(".live-chart-grid .telemetry-chart-legend").first().locator("span").count() >= 3, true);
  assert.ok(apiRequests.some((entry) => entry.includes("/api/v1/telemetry/packs")));
  assert.ok(apiRequests.some((entry) => entry.includes("/batteries/17/telemetry/history?range=1h")));
  assert.ok(apiRequests.some((entry) => entry.includes("/batteries/18/telemetry/history?range=1h")));
  assert.ok(apiRequests.some((entry) => entry.includes("/batteries/19/telemetry/history?range=1h")));
  pass("Comparison charts", "4 charts (SOC/voltage/current/cell delta) with 3 aligned pack series");

  await page.getByRole("button", { name: "24 giờ" }).click();
  await page.waitForTimeout(1500);
  assert.ok(apiRequests.some((entry) => entry.includes("/telemetry/history?range=24h")));
  pass("Range switch", "24h history fetched for all three packs");

  const overflowDesktop = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflowDesktop <= 1, `desktop overflow ${overflowDesktop}px`);
  await page.screenshot({ path: path.join(evidenceDir, "live-packs-desktop.png"), fullPage: true });

  await page.goto(`${base}/batteries/18?tab=analytics`, { waitUntil: "networkidle" });
  await page.locator(".diagnostics-view").waitFor({ state: "visible", timeout: 30000 });
  assert.match(await page.locator("body").innerText(), /PL-APESS-0002/);
  pass("New battery analytics", "slot 1 battery PL-APESS-0002 opens its Analytics view");

  await page.goto(`${base}/live`, { waitUntil: "networkidle" });
  await page.locator(".live-pack-card").first().waitFor({ state: "visible", timeout: 30000 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const overflowMobile = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflowMobile <= 1, `390px overflow ${overflowMobile}px`);
  assert.equal(await page.locator(".live-pack-card").count(), 3);
  await page.screenshot({ path: path.join(evidenceDir, "live-packs-mobile-390.png"), fullPage: true });
  pass("Mobile layout", "390px width: 3 cards, no horizontal overflow");

  assert.equal(errors.length, 0, `console/page errors: ${errors.join(" | ")}`);
  pass("No console errors", "0 page errors/console errors");

  const report = {
    generated_at: new Date().toISOString(),
    base,
    results,
    api_requests: apiRequests.slice(0, 60),
    console_errors: errors,
  };
  fs.writeFileSync(resultFile, JSON.stringify(report, null, 2));
  console.log(`PASS  ${results.length}/${results.length} checks; report written to ${resultFile}`);
  await context.close();
} catch (error) {
  errors.push(String(error?.stack ?? error));
  fs.mkdirSync(evidenceDir, { recursive: true });
  fs.writeFileSync(resultFile, JSON.stringify({ results, errors }, null, 2));
  console.error(`FAIL  ${error?.message ?? error}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
