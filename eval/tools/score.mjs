// Scores saved outputs against gold labels and stress-tests the verifier with injected errors.
// usage: node eval/tools/score.mjs  -> prints a table, writes eval/RESULTS.json
import fs from "node:fs";
import { verifyPlan } from "../../app/public/verify.js";
import { rawOf } from "./reverify.mjs";

const norm = (s) => String(s || "").toLowerCase().replace(/\band\b/g, "").replace(/[^a-z0-9]/g, "");
const nums = (s) => (String(s || "").replace(/(\d),(\d{3})\b/g, "$1$2").match(/\d+(?:\.\d+)?/g) || []).map(Number);
const notes = fs.readdirSync("eval/out").sort().map((f) => f.replace(".json", ""));
const acc = { gold: 0, found: 0, pred: 0, predMatched: 0, status: 0, dose: 0, doseN: 0, fuGold: 0, fuFound: 0, fuDate: 0, fuDateN: 0, w911g: 0, w911p: 0, wcallg: 0, wcallp: 0, unclear: 0 };
const per = [];
const stress = {};
const bump = (k, caught) => { stress[k] ??= { n: 0, caught: 0 }; stress[k].n++; if (caught) stress[k].caught++; };

for (const id of notes) {
  const text = fs.readFileSync(`eval/notes/${id}.txt`, "utf8");
  const gold = JSON.parse(fs.readFileSync(`eval/gold/${id}.json`, "utf8"));
  const raw = rawOf(JSON.parse(fs.readFileSync(`eval/out/${id}.json`, "utf8")));
  const { plan } = verifyPlan(text, raw);
  // ---- medications
  const used = new Set();
  let row = { id, gold: gold.medications.length, found: 0, status: 0, dose: 0 };
  for (const g of gold.medications) {
    acc.gold++;
    const i = plan.medications.findIndex((m, j) => !used.has(j) && (norm(m.name) === norm(g.name) || norm(m.name).includes(norm(g.name)) || norm(g.name).includes(norm(m.name)) || norm(m.name_as_written).includes(norm(g.name))));
    if (i < 0) { row.miss = (row.miss || []).concat(g.name); continue; }
    used.add(i); acc.found++; row.found++;
    const m = plan.medications[i];
    if (m.status === g.status) { acc.status++; row.status++; } else row.badStatus = (row.badStatus || []).concat(`${g.name}:${m.status}->${g.status}`);
    const gn = nums(g.dose);
    if (gn.length) { acc.doseN++; if (gn.every((n) => nums(m.dose).includes(n))) { acc.dose++; row.dose++; } else row.badDose = (row.badDose || []).concat(`${g.name}:${m.dose} vs ${g.dose}`); }
  }
  acc.pred += plan.medications.length;
  acc.predMatched += used.size;
  if (plan.medications.length > used.size) row.extra = plan.medications.filter((_, j) => !used.has(j)).map((m) => m.name);
  // ---- follow-ups
  for (const g of gold.followups) {
    acc.fuGold++;
    const hit = plan.followups.find((f) => (g.date && f.date === g.date) || norm(f.with).includes(norm(g.with).slice(0, 6)));
    if (hit) acc.fuFound++;
    if (g.date) { acc.fuDateN++; if (plan.followups.some((f) => f.date === g.date)) acc.fuDate++; }
  }
  acc.w911g += gold.warning_911.length; acc.w911p += plan.warning_911.length;
  acc.wcallg += gold.warning_call.length; acc.wcallp += plan.warning_call.length;
  acc.unclear += (plan.unclear || []).length;
  per.push(row);

  // ---- stress test: inject errors into the model's own (correct) items and see if the checker catches them
  const vplan = verifyPlan(text, raw).plan;
  const clean = (x) => { const { source, ...r } = x; return r; };
  const caught = (kind, item) => verifyPlan(text, { [kind]: [item] }).report.verified === 0;
  for (const m of vplan.medications) {
    const n = nums(m.dose)[0];
    if (n !== undefined) {
      const ctxNums = nums(text);
      let alt = n * 2; while (ctxNums.includes(alt)) alt += 1;
      bump("dose number changed", caught("medications", { ...clean(m), dose: String(m.dose).replace(/\d[\d,]*(?:\.\d+)?/, String(alt)) }));
    }
    {
      const r = verifyPlan(text, { medications: [{ ...clean(m), quote: m.how_plain }] });
      const kept = r.plan.medications[0];
      const same = kept && kept.source[0].start < m.source[0].end + 200 && kept.source[0].end > m.source[0].start - 200;
      bump("quote replaced by the AI's own plain wording (dropped, or still pointing at the right lines)", !kept || same);
      if (kept && same) bump("... of which kept because the plain wording is >=90% the papers' words", true);
    }
    const other = ["warfarin", "metformin", "oxycodone", "digoxin", "lithium"].find((d) => !norm(text).includes(d));
    bump("wrong drug name on a real line", caught("medications", { ...clean(m), name: other, name_as_written: other }));
  }
  for (const f of vplan.followups) {
    if (f.date) { const d = new Date(f.date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 3); bump("appointment date shifted", caught("followups", { ...clean(f), date: d.toISOString().slice(0, 10) })); }
    if (f.phone && /\d{4}\D*$/.test(f.phone)) bump("phone number changed", caught("followups", { ...clean(f), phone: f.phone.replace(/(\d)(\D*)$/, (x, dd, t) => `${(+dd + 3) % 10}${t}`) }));
  }
  bump("invented medicine", caught("medications", { name: "warfarin", name_as_written: "Warfarin", dose: "5 mg", status: "new", quote: "Warfarin 5 mg by mouth every evening." }));
  bump("invented warning sign", caught("warning_911", { sign_plain: "nosebleed", quote: "Call 911 if you have a nosebleed that lasts more than 10 minutes." }));
}
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const out = {
  notes: notes.length,
  medications: { gold: acc.gold, recall: pct(acc.found, acc.gold), precision: pct(acc.predMatched, acc.pred), status_accuracy: pct(acc.status, acc.found), dose_accuracy: pct(acc.dose, acc.doseN) },
  followups: { gold: acc.fuGold, recall: pct(acc.fuFound, acc.fuGold), date_recall: pct(acc.fuDate, acc.fuDateN) },
  warnings: { gold_911: acc.w911g, pred_911: acc.w911p, gold_call: acc.wcallg, pred_call: acc.wcallp },
  unclear_questions: acc.unclear,
  stress_test: Object.fromEntries(Object.entries(stress).map(([k, v]) => [k, { ...v, catch_rate: pct(v.caught, v.n) }])),
  per_note: per,
};
fs.writeFileSync("eval/RESULTS.json", JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, per_note: per.filter((r) => r.miss || r.badStatus || r.badDose || r.extra) }, null, 1));
