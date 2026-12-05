// Runs every eval note through the deployed /api/extract and stores the raw model plan + verified plan.
import fs from "node:fs";
const [U = "https://homeward-care.pages.dev", ND = "eval/notes", OD = "eval/out"] = process.argv.slice(2);
fs.mkdirSync(OD, { recursive: true });
for (const f of fs.readdirSync(ND).sort()) {
  const id = f.replace(".txt", "");
  const text = fs.readFileSync(`${ND}/${f}`, "utf8");
  const r = await fetch(`${U}/api/extract`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
  const d = await r.json();
  fs.writeFileSync(`${OD}/${id}.json`, JSON.stringify(d, null, 1));
  console.log(id, r.status, d.model, d.ms, d.report ? `${d.report.verified}/${d.report.total}` : d.error);
}
