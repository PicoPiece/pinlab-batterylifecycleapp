import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.env.BASE_URL ?? "https://pinlab-app.picopiece.com";
const evidenceDir = process.env.EVIDENCE_DIR ?? path.join(here, "evidence-mission035");
const resultFile = path.join(evidenceDir, "e2e-identity-result.json");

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

const expected = [
  { id: 17, slot: "SLOT 0", serial: "315815320191P", mac: "24:86:02:6a:20:2a", addr: "2" },
];
const expectedRows = [
  { id: 17, asset: "PL-APESS-0001", serial: "315815320191P", mac: "24:86:02:6a:20:aa", addr: "2" },
  { id: 18, asset: "PL-APESS-0002", serial: "315815210248P", mac: "7c:3e:82:aa:fe:f6", addr: "3" },
  { id: 19, asset: "PL-APESS-0003", serial: "315815320029P", mac: "24:86:02:69:9d:4e", addr: "4" },
];

try {
  fs.mkdirSync(evidenceDir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("401")) errors.push(message.text());
  });

  await page.goto(`${base}/login`, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', env.ADMIN_EMAIL);
  await page.fill('input[type="password"]', env.ADMIN_PASSWORD);
  await page.getByRole("button", { name: /Đăng nhập|Sign in|Enter preview/ }).click();
  await page.waitForURL(`${base}/`);

  for (const row of expectedRows) {
    await page.goto(`${base}/batteries/${row.id}`, { waitUntil: "networkidle" });
    const card = page.locator(".device-identity-card");
    await card.waitFor({ state: "visible", timeout: 30000 });
    await page.waitForFunction(
      (serial) => document.querySelector(".device-identity-card")?.textContent?.includes(serial),
      row.serial,
      { timeout: 20000 },
    );
    const text = await card.innerText();
    assert.match(text, new RegExp(row.serial));
    assert.match(text, /P16S200A/);
    assert.match(text, new RegExp(row.mac));
    assert.match(text, /Identity verified (Có|Yes)/);
    assert.match(text, new RegExp(`RS485 address ${row.addr}`));
    const bodyText = await page.locator("body").innerText();
    assert.ok(bodyText.includes(row.serial), "Passport spec serial visible");
    assert.match(bodyText, /51[,.]2\s*V/, "Passport nominal voltage visible");
    await page.screenshot({ path: path.join(evidenceDir, `identity-battery-${row.id}.png`), fullPage: true });
    pass(`Battery ${row.id} identity card`, `${row.asset}: serial ${row.serial}, MAC ${row.mac}, ADR ${row.addr}`);
  }

  assert.equal(errors.length, 0, `console/page errors: ${errors.join(" | ")}`);
  pass("No console errors", "0 page/console errors");
  fs.writeFileSync(resultFile, JSON.stringify({ generated_at: new Date().toISOString(), base, results, console_errors: errors }, null, 2));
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
