// Prints verifier results (verified/dropped/flags) on saved outputs. usage: node eval/tools/flags.mjs [notesDir] [outDir]
import fs from "node:fs";
import { verifyPlan } from "../../app/public/verify.js";
import { rawOf } from "./reverify.mjs";
const [ND = "eval/notes", OD = "eval/out"] = process.argv.slice(2);
let T = 0, V = 0, F = 0;
for (const f of fs.readdirSync(OD).sort()) {
  const id = f.replace(".json", ""), text = fs.readFileSync(`${ND}/${id}.txt`, "utf8");
  const r = verifyPlan(text, rawOf(JSON.parse(fs.readFileSync(`${OD}/${f}`, "utf8"))));
  T += r.report.total; V += r.report.verified; F += r.report.flagged;
  console.log(id, `${r.report.verified}/${r.report.total}`, "flag", r.report.flagged, r.report.unverified.map((u) => `${u.kind}:${u.reason.slice(0, 100)}`).join(" | "));
  for (const k of ["medications"]) for (const m of r.plan[k]) if (m.checks.length) console.log("   ", m.checks.join(","), m.name, m.status, JSON.stringify(m.times_of_day), "|", (m.quote || "").replace(/\s+/g, " ").slice(0, 90));
}
console.log("ALL", V, "/", T, "flagged", F);
