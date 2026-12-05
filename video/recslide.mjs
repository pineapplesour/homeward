// Re-records only the evaluation slide (scene 9) and splices its frames into rec/frames.json.
import { chromium } from "playwright-core";
import fs from "node:fs";
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell`;
const marks = JSON.parse(fs.readFileSync("rec/marks.json", "utf8"));
const old = JSON.parse(fs.readFileSync("rec/frames.json", "utf8"));
const a = marks[9], b = marks[10];
const browser = await chromium.launch({ executablePath: exe });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 });
const page = await ctx.newPage();
fs.mkdirSync("rec/s9", { recursive: true });
const frames = []; let T0 = null;
const cdp = await ctx.newCDPSession(page);
cdp.on("Page.screencastFrame", (f) => {
  if (T0 !== null) { const t = a + (performance.now() - T0) / 1000; const file = `s9/${String(frames.length).padStart(5, "0")}.jpg`; fs.writeFileSync("rec/" + file, Buffer.from(f.data, "base64")); frames.push([file, t]); }
  cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
});
await page.goto("about:blank");
await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 1920, maxHeight: 1080 });
T0 = performance.now();
await page.goto("file://" + process.cwd() + "/slide.html", { waitUntil: "networkidle" });
while ((performance.now() - T0) / 1000 < b - a) await page.waitForTimeout(100);
await browser.close();
const out = [...old.filter(([, t]) => t < a), ...frames.filter(([, t]) => t < b), ...old.filter(([, t]) => t >= b)];
fs.writeFileSync("rec/frames.json", JSON.stringify(out));
console.log("spliced", frames.length, "frames", a.toFixed(1), b.toFixed(1));
