import { chromium } from "playwright-core";
const exe = `${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell`;
const b = await chromium.launch({ executablePath: exe });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
await p.goto(process.argv[2] + "#sample=01-heart-failure", { waitUntil: "networkidle" });
await p.waitForSelector("#s-plan:not([hidden])", { timeout: 60000 });
console.log(await p.evaluate(() => {
  const vw = 390, out = [];
  for (const el of document.querySelectorAll("body *")) { const r = el.getBoundingClientRect(); if (r.right > vw + 1 && r.width > 0) out.push(`${el.tagName}.${el.className}#${el.id} ${Math.round(r.width)} right=${Math.round(r.right)}`); }
  return [document.documentElement.scrollWidth, ...out.slice(0, 15)].join("\n");
}));
await b.close();
