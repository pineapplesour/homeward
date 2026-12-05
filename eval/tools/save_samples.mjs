// Saves the deployed API's result for each demo sample (after the same browser redaction),
// used only as a fallback when every AI model is busy.
import fs from "node:fs";
import { redact } from "../../app/public/redact.js";
const U = process.argv[2] || "https://homeward-care.pages.dev";
for (const id of ["01-heart-failure", "02-appendectomy", "03-pediatric-asthma", "04-chf-metformin-hold"]) {
  const raw = fs.readFileSync(`app/public/samples/${id}.txt`, "utf8");
  const { text, count } = redact(raw);
  const r = await fetch(`${U}/api/extract`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
  const d = await r.json();
  if (!r.ok) { console.log(id, "ERROR", d.error); continue; }
  d.saved_at = new Date().toISOString();
  fs.writeFileSync(`app/public/samples/${id}.result.json`, JSON.stringify(d));
  console.log(id, "hidden", count, d.model, d.ms, "ms", d.report.verified + "/" + d.report.total, d.report.unverified.map((u) => u.reason));
}
