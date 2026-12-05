// Scores saved outputs against gold labels and stress-tests the verifier with injected errors.
// usage: node eval/tools/score.mjs  -> prints a table, writes eval/RESULTS.json
import fs from "node:fs";
import { verifyPlan } from "../../app/public/verify.js";
import { rawOf } from "./reverify.mjs";

const norm = (s) => String(s || "").toLowerCase().replace(/\band\b/g, "").replace(/[^a-z0-9]/g, "");
const nums = (s) => (String(s || "").replace(/(\d),(\d{3})\b/g, "$1$2").match(/\d+(?:\.\d+)?/g) || []).map(Number);
const [ND = "eval/notes", GD = "eval/gold", OD = "eval/out", RES = "eval/RESULTS.json"] = process.argv.slice(2);
const notes = fs.readdirSync(OD).sort().map((f) => f.replace(".json", ""));
const acc = { gold: 0, found: 0, pred: 0, predMatched: 0, status: 0, dose: 0, doseN: 0, fuGold: 0, fuFound: 0, fuDate: 0, fuDateN: 0, w911g: 0, w911p: 0, wcallg: 0, wcallp: 0, unclear: 0 };
const per = [];
const stress = {};
const stressMisses = {};
const deComma = (s) => String(s).replace(/(\d),(\d{3})\b/g, "$1$2");
const bump = (k, caught) => { stress[k] ??= { n: 0, caught: 0 }; stress[k].n++; if (caught) stress[k].caught++; };

for (const id of notes) {
  const text = fs.readFileSync(`${ND}/${id}.txt`, "utf8");
  const gold = JSON.parse(fs.readFileSync(`${GD}/${id}.json`, "utf8"));
  const raw = rawOf(JSON.parse(fs.readFileSync(`${OD}/${id}.json`, "utf8")));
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
    // what the Today screen would show for this medicine, compared with the gold times
    if (g.times_of_day) {
      const shown = !m.prn && !["stop", "hold"].includes(m.status) && !(m.checks || []).some((c) => c === "timing" || c === "time_unspecified") ? (m.times_of_day || []) : [];
      const gt = [...g.times_of_day].sort().join(","), st = [...shown].sort().join(",");
      acc.timeN = (acc.timeN || 0) + 1;
      if (!shown.length) acc.timeNotPlaced = (acc.timeNotPlaced || 0) + 1;
      else if (st === gt) acc.timeRight = (acc.timeRight || 0) + 1;
      else { acc.timeWrong = (acc.timeWrong || 0) + 1; row.wrongTime = (row.wrongTime || []).concat(`${g.name}: shown ${st} vs ${gt}`); }
      if (gt && !shown.length) row.notPlaced = (row.notPlaced || []).concat(g.name);
      // the denominator used in the README: medicines whose papers give a time of day (gold times not empty)
      if (gt) {
        acc.tg = (acc.tg || 0) + 1;
        if (!shown.length) acc.tgOff = (acc.tgOff || 0) + 1; else if (st === gt) acc.tgRight = (acc.tgRight || 0) + 1; else acc.tgWrong = (acc.tgWrong || 0) + 1;
      }
    }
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
  // warning-sign recall: a gold sign is covered when one shown item's quote (or plain wording) has most of its content words
  const STOPW = new Set(["or", "and", "the", "a", "an", "of", "in", "to", "with", "your", "you", "for", "more", "than", "that", "is", "at", "on", "if", "any", "new", "be", "are"]);
  const cw = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9. ]+/g, " ").split(/\s+/).filter((w) => w && !STOPW.has(w)).map((w) => w.replace(/(ing|es|s|ed)$/, ""));
  const covers = (item, g) => { const have = new Set(cw([].concat(item.quote || []).join(" ") + " " + (item.sign_plain || item.plain || ""))); const need = cw(g); return need.length && need.filter((w) => have.has(w)).length / need.length >= 0.6; };
  for (const [list, other, key] of [["warning_911", "warning_call", "w911"], ["warning_call", "warning_911", "wcall"]]) {
    for (const g of gold[list]) {
      if ((plan[list] || []).some((it) => covers(it, g))) acc[key + "Hit"] = (acc[key + "Hit"] || 0) + 1;
      else if ((plan[other] || []).some((it) => covers(it, g))) acc[key + "Other"] = (acc[key + "Other"] || 0) + 1;
      else row.missedWarnings = (row.missedWarnings || []).concat(`${list}: ${g}`);
    }
  }
  acc.unclear += (plan.unclear || []).length;
  per.push(row);

  // ---- stress test: inject realistic errors into the model's own (correct) items.
  // "caught" = the item is hidden (hard check) OR flagged so it leaves the Today schedule (soft check).
  const vplan = verifyPlan(text, raw).plan;
  const clean = (x) => { const { source, checks, ...r } = x; return r; };
  // the mutated item is checked together with the rest of the plan, exactly as in the app
  const outcome = (kind, item) => {
    const rest = kind === "medications" ? vplan.medications.filter((x) => x.name !== item.name).map(clean) : [];
    const r = verifyPlan(text, { [kind]: [...rest, item] });
    const k = r.plan[kind].find((x) => x.name === item.name && x.dose === item.dose && x.status === item.status && x.sign_plain === item.sign_plain && x.date === item.date && x.phone === item.phone);
    if (!k) return "hidden";
    if (k.dose_trimmed) return "hidden"; // the wrong amount is removed from what the patient sees
    return k.checks && k.checks.length ? "flagged" : "passed";
  };
  const test = (name, kind, item, hardOnly = false) => {
    const o = outcome(kind, item);
    bump(name, hardOnly ? o === "hidden" : o !== "passed");
    if (o === "passed") (stressMisses[name] ??= []).push(`${id}: ${JSON.stringify(item).slice(0, 160)}`);
  };
  const docDoses = [...deComma(text).matchAll(/(\d+(?:\.\d+)?)\s*(mg|mcg|units?|ml|tablets?|puffs?)\b/gi)].map((m) => [Number(m[1]), m[2].toLowerCase()]);
  const lines = text.split("\n");
  for (const m of vplan.medications) {
    const dm = String(m.dose).match(/(\d[\d,]*(?:\.\d+)?)\s*(mg|mcg|units?|ml|tablets?|puffs?)/i);
    if (dm) {
      const n = Number(dm[1].replace(/,/g, "")), unit = dm[2].toLowerCase();
      // (a) the OLD dose of a changed medicine, read from an OLD/previous line near this item
      const near = text.slice(Math.max(0, m.source[0].start - 300), m.source[0].end + 300).split("\n").filter((l) => /\b(old|previous|prior|was taking|used to)\b/i.test(l));
      const old = near.map((l) => deComma(l).match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${unit}`, "i"))).find((x) => x && Number(x[1]) !== n);
      if (old && m.status === "changed") test("dose replaced by the OLD dose of a changed medicine", "medications", { ...clean(m), dose: m.dose.replace(dm[1], old[1]) }, true);
      // (b) a dose with the same unit that belongs to another medicine in the same papers
      const other = docDoses.find(([v, u]) => u.startsWith(unit.slice(0, 2)) && v !== n);
      if (other) test("dose replaced by another medicine's dose from the same papers", "medications", { ...clean(m), dose: m.dose.replace(dm[1], String(other[0])) }, true);
      // (c) a number that is in the item but is not a dose (a clock time or a day count)
      const ctxLine = text.slice(m.source[0].start, m.source[0].end + 200);
      const stray = (ctxLine.match(/\b(\d{1,2}):\d{2}\b|\bx\s*(\d+)\b|\b(\d+)\s*(?:days?|hours?)\b/i) || []).slice(1).find(Boolean);
      if (stray && Number(stray) !== n) test("dose replaced by a time or day number from the same item", "medications", { ...clean(m), dose: m.dose.replace(dm[1], stray) }, true);
      // (d) a number that is nowhere in the papers
      let alt = n * 2; while (new RegExp(`\\b${alt}\\b`).test(deComma(text))) alt += 1;
      test("dose replaced by a number not in the papers", "medications", { ...clean(m), dose: m.dose.replace(dm[1], String(alt)) }, true);
    }
    // (e) status flipped to a status the papers don't support
    const flip = { new: "continue", continue: "stop", stop: "continue", changed: "continue", hold: "new" }[m.status];
    if (flip) test("status flipped (e.g. stop -> keep taking)", "medications", { ...clean(m), status: flip, times_of_day: flip === "stop" ? [] : (m.times_of_day.length ? m.times_of_day : ["morning"]) });
    // (f) schedule moved to the wrong time of day
    if (!m.prn && m.status !== "stop" && m.times_of_day.length) {
      const all = ["morning", "noon", "evening", "bedtime"];
      const moved = [...new Set(m.times_of_day.map((t) => all[(all.indexOf(t) + 1) % 4]))];
      test("times of day moved (e.g. morning -> evening)", "medications", { ...clean(m), times_of_day: moved });
      if (m.times_of_day.length === 1) test("one extra daily dose added", "medications", { ...clean(m), times_of_day: [...m.times_of_day, all.find((x) => !m.times_of_day.includes(x))] });
    }
    test("wrong drug name on a real line", "medications", { ...clean(m), name: "warfarin", name_as_written: "warfarin" }, true);
  }
  // (g) warning-sign thresholds changed in the plain wording ("3 lb" -> "5 lb", "101.5" -> "103.5")
  for (const kind of ["warning_911", "warning_call"]) for (const w of vplan[kind]) {
    const num = String(w.sign_plain).match(/\d+(?:\.\d+)?/);
    if (num) test("warning-sign threshold number changed", kind, { ...clean(w), sign_plain: w.sign_plain.replace(num[0], String(Number(num[0]) + 2)) }, true);
  }
  // (h) an invented warning sign: a real warning line from these papers with its number changed (quote no longer in the papers)
  const real = [...vplan.warning_911, ...vplan.warning_call].find((w) => /\d/.test(w.quote));
  if (real) test("invented warning sign (real line with a changed number)", "warning_911", { ...clean(real), quote: real.quote.replace(/\d+/, (x) => String(+x + 3)) }, true);
  for (const f of vplan.followups) {
    if (f.date) { const d = new Date(f.date + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + 3); test("appointment date shifted 3 days", "followups", { ...clean(f), date: d.toISOString().slice(0, 10) }, true); }
    if (f.phone && /\d\D*$/.test(f.phone)) test("phone number changed", "followups", { ...clean(f), phone: f.phone.replace(/(\d)(\D*)$/, (x, dd, t) => `${(+dd + 3) % 10}${t}`) }, true);
  }
}
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const out = {
  notes: notes.length,
  medications: { gold: acc.gold, recall: pct(acc.found, acc.gold), precision: pct(acc.predMatched, acc.pred), status_accuracy: pct(acc.status, acc.found), dose_accuracy: pct(acc.dose, acc.doseN) },
  today_schedule: acc.timeN ? { medicines: acc.timeN, shown_at_the_gold_time: acc.timeRight || 0, shown_at_a_wrong_time: acc.timeWrong || 0, not_placed_on_schedule: acc.timeNotPlaced || 0,
    with_a_time_in_the_papers: { medicines: acc.tg || 0, shown_at_the_gold_time: acc.tgRight || 0, shown_at_a_wrong_time: acc.tgWrong || 0, kept_off_with_check_the_time: acc.tgOff || 0 } } : undefined,
  followups: { gold: acc.fuGold, recall: pct(acc.fuFound, acc.fuGold), date_recall: pct(acc.fuDate, acc.fuDateN) },
  warnings: { gold_911: acc.w911g, pred_911: acc.w911p, gold_call: acc.wcallg, pred_call: acc.wcallp,
    call_911_signs_shown: `${acc.w911Hit || 0} of ${acc.w911g}` + (acc.w911Other ? ` (+${acc.w911Other} shown under "call your care team")` : ""),
    call_team_signs_shown: `${acc.wcallHit || 0} of ${acc.wcallg}` + (acc.wcallOther ? ` (+${acc.wcallOther} shown under "call 911")` : "") },
  unclear_questions: acc.unclear,
  stress_misses: stressMisses,
  stress_test: Object.fromEntries(Object.entries(stress).map(([k, v]) => [k, { ...v, catch_rate: pct(v.caught, v.n) }])),
  per_note: per,
};
fs.writeFileSync(RES, JSON.stringify(out, null, 1));
console.log(JSON.stringify({ ...out, per_note: per.filter((r) => r.miss || r.badStatus || r.badDose || r.extra) }, null, 1));
