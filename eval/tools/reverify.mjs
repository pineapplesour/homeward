// Re-runs the current verifier on saved raw model outputs (eval/out/*.json), no AI calls.
import fs from "node:fs";
import { verifyPlan, KINDS } from "../../app/public/verify.js";
export function rawOf(d) {
  const raw = { ...d.plan };
  for (const k of KINDS) raw[k] = (raw[k] || []).map(({ source, ...x }) => x).concat(d.report.unverified.filter((u) => u.kind === k).map((u) => u.item));
  raw.unclear = (raw.unclear || []).map(({ source, ...x }) => x);
  return raw;
}
if ((process.argv[1] || "").endsWith("reverify.mjs")) {
  let T = 0, V = 0;
  for (const f of fs.readdirSync("eval/out").sort()) {
    const d = JSON.parse(fs.readFileSync(`eval/out/${f}`, "utf8"));
    const text = fs.readFileSync(`eval/notes/${f.replace(".json", ".txt")}`, "utf8");
    const r = verifyPlan(text, rawOf(d)).report;
    T += r.total; V += r.verified;
    console.log(f, `${r.verified}/${r.total}`, r.unverified.map((u) => `${u.kind}: ${u.reason}`).join(" | "));
  }
  console.log("ALL", `${V}/${T}`);
}
