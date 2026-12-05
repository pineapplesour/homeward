// E2E: drives the deployed site, asserts the main flows, saves screenshots.
// usage: node e2e.mjs [url] [outdir]
import { chromium } from "playwright-core";
import fs from "node:fs";
const U = process.argv[2] || "https://homeward-care.pages.dev";
const OUT = process.argv[3] || "shots";
fs.mkdirSync(OUT, { recursive: true });
// CHROMIUM_PATH: optional path to a Chromium binary; otherwise Playwright's own download is used (npx playwright install chromium)
const exe = process.env.CHROMIUM_PATH;
const browser = await chromium.launch(exe ? { executablePath: exe } : {});
const errors = [];
const ok = (c, m) => { if (!c) { errors.push(m); console.log("FAIL", m); } else console.log("ok  ", m); };

async function flow(name, viewport, mobile) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${name} pageerror ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${name} console ${m.text()}`); });
  const shot = (n) => page.screenshot({ path: `${OUT}/${name}-${n}.png`, fullPage: false });
  await page.goto(U, { waitUntil: "networkidle" });
  await shot("01-home");
  await page.click('[data-sample="01-heart-failure"]');
  await page.waitForSelector("#s-plan:not([hidden])", { timeout: 60000 });
  await page.waitForTimeout(400);
  ok(await page.locator("#sum-title").innerText().then((t) => /new medicine/.test(t)), `${name}: plan headline`);
  ok(await page.locator("#trust").innerText().then((t) => /matched to a line in your papers/.test(t)), `${name}: trust bar`);
  await shot("02-plan-today");
  await page.click('[data-tab="meds"]'); await page.waitForTimeout(200); await shot("03-meds");
  await page.locator(".src").first().click(); await page.waitForTimeout(900);
  ok(await page.locator("#doc-text mark").count() === 1, `${name}: source highlight`);
  await shot("04-source");
  if (mobile) await page.click("#doc-close");
  await page.click('[data-tab="warn"]'); await page.waitForTimeout(200); await shot("05-warn");
  await page.click('[data-tab="visits"]'); await page.waitForTimeout(200); await shot("06-visits");
  await page.click('[data-tab="check"]'); await page.waitForTimeout(200);
  await page.fill("#ans", "chest pain and if I can't breathe");
  await page.click("#btn-grade");
  await page.waitForSelector(".result", { timeout: 60000 });
  ok(true, `${name}: teach-back graded: ${(await page.locator(".result").innerText()).slice(0, 90).replace(/\n/g, " ")}`);
  await shot("07-teachback");
  await page.locator('[data-tab="ask"]').scrollIntoViewIfNeeded();
  await page.click('[data-tab="ask"]'); await page.waitForTimeout(300);
  if (!(await page.locator("#askf").count())) { await shot("ERR-ask"); console.log("tab now:", await page.evaluate(() => document.querySelector("#tabs [aria-selected=true]")?.textContent)); }
  await page.fill("#askq", "Can I take ibuprofen for my knee?");
  await page.click('#askf button[type=submit]');
  await page.waitForFunction(() => !/Looking/.test(document.querySelector("#ans-box")?.innerText || "Looking"), null, { timeout: 60000 });
  ok(true, `${name}: ask -> ${(await page.locator("#ans-box").innerText()).slice(0, 120).replace(/\n/g, " ")}`);
  await shot("08-ask");
  await page.click("#trust"); await page.waitForTimeout(300); await shot("09-trust");
  await page.click("#sheet-close");
  // horizontal overflow check
  const ow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(ow <= 1, `${name}: no horizontal overflow (${ow}px)`);
  await ctx.close();
}
await flow("desktop", { width: 1440, height: 900 }, false);
await flow("mobile", { width: 390, height: 844 }, true);
await browser.close();
console.log(errors.length ? `ERRORS:\n${errors.join("\n")}` : "ALL OK");
