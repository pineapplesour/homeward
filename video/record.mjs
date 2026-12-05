// Records the demo against the live site. Writes rec/*.webm and rec/marks.json (scene start times, seconds).
import { chromium } from "playwright-core";
import fs from "node:fs";
const U = "https://homeward-care.pages.dev";
const DUR = JSON.parse(fs.readFileSync("durations.json", "utf8"));
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell`;
fs.rmSync("rec", { recursive: true, force: true });
const browser = await chromium.launch({ executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3, acceptDownloads: true });
await ctx.addInitScript(() => {
  addEventListener("DOMContentLoaded", () => {
    const c = document.createElement("div");
    c.id = "fakecursor";
    c.style.cssText = "position:fixed;z-index:99999;left:-50px;top:-50px;width:22px;height:22px;pointer-events:none;transition:transform .12s";
    c.innerHTML = '<svg width="22" height="22" viewBox="0 0 22 22"><path d="M2 1 L2 18 L7 13.5 L10.5 21 L13.5 19.6 L10 12.4 L17 12.4 Z" fill="#191f28" stroke="#fff" stroke-width="1.5"/></svg>';
    document.body.appendChild(c);
    addEventListener("mousemove", (e) => { c.style.left = e.clientX - 2 + "px"; c.style.top = e.clientY - 1 + "px"; }, true);
    addEventListener("mousedown", () => (c.style.transform = "scale(.8)"), true);
    addEventListener("mouseup", () => (c.style.transform = ""), true);
  });
});
const page = await ctx.newPage();
fs.mkdirSync("rec/f", { recursive: true });
const T0 = performance.now();
const frames = [];
const cdp = await ctx.newCDPSession(page);
cdp.on("Page.screencastFrame", async (f) => {
  const t = (performance.now() - T0) / 1000, n = frames.length;
  const file = `f/${String(n).padStart(6, "0")}.jpg`;
  fs.writeFileSync("rec/" + file, Buffer.from(f.data, "base64"));
  frames.push([file, t]);
  cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
});
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
const now = () => (performance.now() - T0) / 1000;
const marks = [];
const sleep = (ms) => page.waitForTimeout(ms);
let sceneStart = 0, sceneIdx = -1;
async function scene(i) {
  // wait until the previous scene's narration has finished
  if (sceneIdx >= 0) { const end = sceneStart + DUR[sceneIdx] + 0.5; while (now() < end) await sleep(50); }
  sceneIdx = i; sceneStart = now(); marks.push(sceneStart);
  console.log("scene", i, sceneStart.toFixed(1));
}
async function click(sel, opts = {}) {
  const t = now(); console.log("  click", sel, t.toFixed(1));
  const el = page.locator(sel).first();
  if (!(await el.isVisible().catch(() => false))) { console.log("  NOT VISIBLE", sel); await page.evaluate((s) => document.querySelector(s)?.click(), sel).catch(() => {}); return; }
  await el.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
  const b = await el.boundingBox({ timeout: 2000 }).catch(() => null); if (!b) { await page.evaluate((s) => document.querySelector(s)?.click(), sel).catch(() => {}); return; }
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 18 });
  await sleep(opts.pause ?? 250);
  await page.mouse.down(); await sleep(70); await page.mouse.up();
  await el.click({ trial: true, timeout: 1500 }).catch(() => {});
  await page.evaluate((s) => document.querySelector(s)?.click(), sel).catch(() => {});
}
async function smoothScroll(y, ms = 1500, sel = null) {
  await page.evaluate(([y, ms, sel]) => new Promise((r) => {
    const el = sel ? document.querySelector(sel) : document.scrollingElement;
    const s = el.scrollTop, t0 = performance.now();
    const f = (t) => { const k = Math.min(1, (t - t0) / ms); el.scrollTop = s + (y - s) * (k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2); k < 1 ? requestAnimationFrame(f) : r(); };
    requestAnimationFrame(f);
  }), [y, ms, sel]);
}
async function typeSlow(sel, text) { await click(sel); for (const ch of text) { await page.keyboard.type(ch); await sleep(45); } }

// 0: the papers
const paper = fs.readFileSync("../app/public/samples/01-heart-failure.txt", "utf8").replace(/&/g, "&amp;").replace(/</g, "&lt;");
await page.goto("about:blank");
await page.setContent(`<html><body style="margin:0;background:#d9dde2;font-family:sans-serif"><div style="display:flex;gap:28px;justify-content:center;padding:40px 0;transform:rotate(-1.2deg)">
<pre id="p" style="width:640px;height:760px;overflow:hidden;background:#fff;box-shadow:0 10px 40px rgba(0,0,0,.25);padding:40px;margin:0;font:13.5px/1.5 'Courier New',monospace;color:#222;white-space:pre-wrap">${paper}</pre>
<pre style="width:420px;height:700px;overflow:hidden;background:#fff;box-shadow:0 10px 30px rgba(0,0,0,.2);padding:34px;margin-top:40px;font:12px/1.5 'Courier New',monospace;color:#444;white-space:pre-wrap;transform:rotate(3deg)">${paper.slice(2600)}</pre></div></body></html>`);
await scene(0);
await sleep(1500); await smoothScroll(1100, 10500, "#p");

// 1: home
await scene(1);
await page.goto(U, { waitUntil: "networkidle" });
await page.mouse.move(700, 300, { steps: 10 });
await sleep(4500); await smoothScroll(560, 2500); await sleep(2000);
await page.mouse.move(400, 500, { steps: 15 });

// 2: open the example
await scene(2);
await click('[data-sample="01-heart-failure"]', { pause: 600 });
await page.waitForSelector("#s-plan:not([hidden])", { timeout: 60000 });
await sleep(4000);
await page.mouse.move(1150, 300, { steps: 25 });

// 3: the checker
await scene(3);
await sleep(1500);
await click("#trust", { pause: 400 });
await sleep(5000);
await smoothScroll(400, 2000, ".sheet-card");
await sleep(3500);
await click("#sheet-close");

// 4: today / meds / source
await scene(4);
await click('[data-tab="today"]'); await sleep(1500);
await click(".check", { pause: 500 }); await sleep(2500);
await click('[data-tab="meds"]'); await sleep(2500);
await click(".src", { pause: 500 }); await sleep(4000);

// 5: warnings, appointments, calendar
await scene(5);
await smoothScroll(0, 800);
await click('[data-tab="warn"]'); await sleep(3500);
await click('[data-tab="visits"]'); await sleep(3000);
await click("#btn-ics", { pause: 500 }); await sleep(2500);

// 6: the tricky example
await scene(6);
await click("#btn-new"); await sleep(800);
await click('[data-sample="04-chf-metformin-hold"]', { pause: 500 });
await page.waitForSelector("#s-plan:not([hidden])", { timeout: 60000 });
await sleep(2500);
await smoothScroll(560, 1500);
await sleep(3000);
const holdY = await page.evaluate(() => { const h = [...document.querySelectorAll(".group h3")].find((x) => /hold/i.test(x.textContent)); return h ? h.getBoundingClientRect().top + scrollY - 200 : 900; });
await smoothScroll(holdY, 1500); await sleep(3000);
await click('[data-tab="meds"]'); await sleep(1500);
const furoY = await page.evaluate(() => { const b = document.querySelector(".badge.warn"); return b ? b.getBoundingClientRect().top + scrollY - 300 : 600; });
await smoothScroll(furoY, 1500);
const bw = await page.locator(".badge.warn").first().boundingBox().catch(() => null);
if (bw) await page.mouse.move(bw.x + bw.width / 2, bw.y + bw.height / 2, { steps: 20 });
await sleep(3500);
await click('[data-tab="today"]'); await sleep(600);
const ntY = await page.evaluate(() => { const h = [...document.querySelectorAll(".group h3")].find((x) => /what time/i.test(x.textContent)); return h ? h.getBoundingClientRect().top + scrollY - 200 : 900; });
await smoothScroll(ntY, 1500);

// 7: teach-back
await scene(7);
await smoothScroll(0, 600);
await click('[data-tab="check"]'); await sleep(1200);
await typeSlow("#ans", "chest pain, or if I can't catch my breath");
await click("#btn-grade", { pause: 400 });
await page.waitForSelector(".result", { timeout: 60000 }); await sleep(3500);
await click("#btn-next"); await sleep(800);
await typeSlow("#ans", "metformin");
await click("#btn-grade", { pause: 300 });
await page.waitForSelector(".result", { timeout: 60000 }).catch(() => {});

// 8: ask
await scene(8);
await click('[data-tab="ask"]'); await sleep(800);
await typeSlow("#askq", "Can I take my metformin?");
await click('#askf button[type=submit]', { pause: 300 });
await page.waitForFunction(() => !/Looking/.test(document.querySelector("#ans-box")?.innerText || "Looking"), null, { timeout: 60000 });
await sleep(2500);
await click("#ans-box .src").catch(() => {}); await sleep(3000);
await page.fill("#askq", "");
await typeSlow("#askq", "Can I drive?");
await click('#askf button[type=submit]', { pause: 300 });
await page.waitForFunction(() => !/Looking/.test(document.querySelector("#ans-box")?.innerText || "Looking"), null, { timeout: 60000 });

// 9: evaluation slide
await scene(9);
await page.goto("file://" + process.cwd() + "/slide.html", { waitUntil: "networkidle" }).catch(() => {});
await sleep(1000);

// 10: languages, fridge sheet, end card
await scene(10);
await page.goto(U + "/#sample=01-heart-failure", { waitUntil: "networkidle" });
await page.waitForSelector("#s-plan:not([hidden])", { timeout: 60000 });
await sleep(800);
await page.mouse.move(1150, 40, { steps: 15 });
await page.selectOption("#lang", "es");
await page.waitForFunction(() => /Traduc|Translat/.test(document.querySelector("#toast")?.textContent || "") && !/Translating/.test(document.querySelector("#toast").textContent), null, { timeout: 30000 }).catch(() => {});
await sleep(3500);
await click("#btn-print"); await page.emulateMedia({ media: "print" }); await sleep(4500);
await page.emulateMedia({ media: "screen" });
await page.setContent(`<html><body style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#fff;font-family:'Pretendard Variable',-apple-system,sans-serif"><link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable.min.css">
<svg width="96" height="96" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#3182f6"/><path d="M32 14 14 29v3h5v17h10V38h6v11h10V32h5v-3z" fill="#fff"/><path d="m26 31 4 4 8-8" stroke="#3182f6" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
<div style="font-size:56px;font-weight:800;letter-spacing:-2px;margin-top:18px;color:#191f28">Homeward</div>
<div style="font-size:24px;color:#4e5968;margin-top:8px">Your discharge papers, made into a plan you can follow.</div>
<div style="font-size:26px;color:#3182f6;font-weight:700;margin-top:28px">homeward-care.pages.dev</div>
<div style="font-size:16px;color:#8b95a1;margin-top:10px">github.com/pineapplesour/homeward · fictional patients · not medical advice</div></body></html>`);
{ const end = sceneStart + DUR[10] + 1.5; while (now() < end) await sleep(50); }
marks.push(now());
fs.writeFileSync("rec/marks.json", JSON.stringify(marks));
fs.writeFileSync("rec/frames.json", JSON.stringify(frames));
await ctx.close(); await browser.close();
console.log("done", now().toFixed(1));
