// Unit tests for the deterministic verifier. Run from the repo root: node --test test/
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyPlan, timingEvidence, mentionsDate, locate, yearWritten } from "../app/public/verify.js";

const med = (o) => ({ name: "furosemide", name_as_written: "Furosemide", status: "changed", prn: false, how_plain: "Take it twice a day.", times_of_day: ["morning", "noon"], ...o });
const run = (src, meds = [], extra = {}) => verifyPlan(src, { medications: meds, followups: [], warning_911: [], warning_call: [], dos: [], donts: [], unclear: [], ...extra });

const CHF = `MEDICATION CHANGES
CHANGED:
  Furosemide (Lasix) tablet
     OLD: 20 mg by mouth once daily
     NEW: 40 mg by mouth twice daily - take at 8 AM and 2 PM
NEW:
  Sacubitril-valsartan (Entresto) 24-26 mg tablet - 1 tablet by mouth BID
STOP:
  Lisinopril 10 mg - STOP. Do not take lisinopril together with Entresto.
HOLD:
  HOLD metformin 500 mg until seen by PCP.`;

test("a correct changed dose passes", () => {
  const r = run(CHF, [med({ dose: "40 mg", quote: "NEW: 40 mg by mouth twice daily - take at 8 AM and 2 PM" })]);
  assert.equal(r.report.verified, 1);
  assert.deepEqual(r.plan.medications[0].checks, []);
});

test("the OLD dose of a changed medicine is rejected", () => {
  const r = run(CHF, [med({ dose: "20 mg", quote: "NEW: 40 mg by mouth twice daily - take at 8 AM and 2 PM" })]);
  assert.equal(r.report.verified, 0);
  assert.match(r.report.unverified[0].reason, /20 mg/);
});

test("a dose the papers never write is rejected", () => {
  const r = run(CHF, [med({ dose: "80 mg", quote: "NEW: 40 mg by mouth twice daily - take at 8 AM and 2 PM" })]);
  assert.equal(r.report.verified, 0);
});

test("an amount the papers don't write is trimmed, not shown", () => {
  const r = run(CHF, [med({ dose: "40 mg (1 tablet)", quote: "NEW: 40 mg by mouth twice daily - take at 8 AM and 2 PM" })]);
  assert.equal(r.report.verified, 1);
  assert.equal(r.plan.medications[0].dose_trimmed, true);
  assert.doesNotMatch(r.plan.medications[0].dose, /tablet/);
});

test("a held medicine is shown as on hold whatever the AI said", () => {
  const r = run(CHF, [med({ name: "metformin", name_as_written: "metformin", dose: "500 mg", status: "continue", times_of_day: ["morning"], quote: "HOLD metformin 500 mg until seen by PCP." })]);
  assert.equal(r.plan.medications[0].status, "hold");
  assert.ok(r.plan.unclear.some((u) => /hold metformin/i.test(u.question)));
});

test("a stopped medicine called 'continue' is flagged", () => {
  const r = run(CHF, [med({ name: "lisinopril", name_as_written: "Lisinopril", dose: "10 mg", status: "continue", times_of_day: ["morning"], quote: "Lisinopril 10 mg - STOP." })]);
  assert.ok(r.plan.medications[0].checks.includes("status"));
});

test("times moved off the clock times are flagged", () => {
  const r = run(CHF, [med({ dose: "40 mg", times_of_day: ["morning", "bedtime"], quote: "NEW: 40 mg by mouth twice daily - take at 8 AM and 2 PM" })]);
  assert.ok(r.plan.medications[0].checks.includes("timing"));
});

test("BID with no time: morning + evening is accepted, a guess like morning + noon is not", () => {
  const ok = run(CHF, [med({ name: "sacubitril-valsartan", name_as_written: "Sacubitril-valsartan (Entresto)", dose: "24-26 mg", status: "new", times_of_day: ["morning", "evening"], quote: "Sacubitril-valsartan (Entresto) 24-26 mg tablet - 1 tablet by mouth BID" })]);
  assert.deepEqual(ok.plan.medications[0].checks, []);
  const bad = run(CHF, [med({ name: "sacubitril-valsartan", name_as_written: "Sacubitril-valsartan (Entresto)", dose: "24-26 mg", status: "new", times_of_day: ["morning", "noon"], quote: "Sacubitril-valsartan (Entresto) 24-26 mg tablet - 1 tablet by mouth BID" })]);
  assert.ok(bad.plan.medications[0].checks.some((c) => c === "timing" || c === "time_unspecified"));
});

test("meal words give the slots ('with breakfast and supper')", () => {
  const src = "- Metformin 500 mg tablet: take 1 tablet by mouth twice daily with breakfast and supper";
  const r = run(src, [med({ name: "metformin", name_as_written: "Metformin", dose: "500 mg", status: "continue", times_of_day: ["morning", "evening"], quote: "take 1 tablet by mouth twice daily with breakfast and supper" })]);
  assert.deepEqual(r.plan.medications[0].checks.filter((c) => c !== "status"), []);
});

test("'0.25 mg' is not read as a numbered list item '0.'", () => {
  const src = "Taper:\n- Digoxin 0.25 mg by mouth daily";
  const r = run(src, [med({ name: "digoxin", name_as_written: "Digoxin", dose: "0.25 mg", status: "continue", times_of_day: ["morning"], quote: "Digoxin 0.25 mg by mouth daily" })]);
  assert.equal(r.report.verified, 1);
});

test("a product strength (units/mL) is not accepted as the dose", () => {
  const src = "- Insulin glargine (Lantus) 100 units/mL pen: inject 14 units under the skin at bedtime";
  const bad = run(src, [med({ name: "insulin glargine", name_as_written: "Insulin glargine (Lantus)", dose: "100 units", status: "new", times_of_day: ["bedtime"], quote: "inject 14 units under the skin at bedtime" })]);
  assert.equal(bad.report.verified, 0);
  const ok = run(src, [med({ name: "insulin glargine", name_as_written: "Insulin glargine (Lantus)", dose: "14 units", status: "new", times_of_day: ["bedtime"], quote: "inject 14 units under the skin at bedtime" })]);
  assert.equal(ok.report.verified, 1);
});

test("the same sentence under several drugs: the right occurrence is used", () => {
  const src = "- Aspirin 81 mg\n  1 tab PO daily\n\n- Atorvastatin 40 mg\n  1 tab PO daily";
  const r = run(src, [med({ name: "atorvastatin", name_as_written: "Atorvastatin", dose: "40 mg", status: "continue", times_of_day: ["morning"], quote: "1 tab PO daily" })]);
  assert.equal(r.report.verified, 1);
  assert.ok(r.plan.medications[0].source[0].start > src.indexOf("Atorvastatin"));
});

test("a plain-language threshold changed from 3 lb to 5 lb is rejected", () => {
  const src = "Call your care team if you gain more than 3 lb in a day or 5 lb in a week.";
  const r = run(src, [], { warning_call: [{ sign_plain: "You gain more than 5 lb in a day or 5 lb in a week", quote: "gain more than 3 lb in a day or 5 lb in a week" }] });
  assert.equal(r.report.verified, 0);
});

test("dates: month/day must be written; a year the papers never give is flagged", () => {
  assert.ok(mentionsDate("See Dr. Lee on Dec 17 at 10 AM", "2026-12-17"));
  assert.ok(!mentionsDate("See Dr. Lee on Dec 17 at 10 AM", "2026-12-20"));
  const src = "Follow up with Dr. Lee (cardiology) on Dec 17 at 10 AM, (555) 201-4400";
  const r = run(src, [], { followups: [{ with: "Dr. Lee", date: "2024-12-17", quote: "Follow up with Dr. Lee (cardiology) on Dec 17 at 10 AM" }] });
  assert.ok(r.plan.followups[0].checks.includes("date_year"));
  assert.ok(yearWritten("Discharge date: 12/04/2026", "2026"));
  const roll = run("Discharged: 12/14/2026\nGI clinic: Jan 11 at 7:30 AM", [], { followups: [{ with: "GI", date: "2027-01-11", quote: "GI clinic: Jan 11 at 7:30 AM" }] });
  assert.deepEqual(roll.plan.followups[0].checks, []);
  assert.ok(yearWritten("Discharged 12/4/26", "2026"));
});

test("a changed phone number is rejected", () => {
  const src = "Cardiology clinic: (555) 201-4400 on Dec 17";
  const r = run(src, [], { followups: [{ with: "Cardiology", date: "2026-12-17", phone: "(555) 201-4401", quote: "Cardiology clinic: (555) 201-4400 on Dec 17" }] });
  assert.equal(r.report.verified, 0);
});

test("quotes survive OCR-style spacing but not a different number", () => {
  assert.ok(locate("Take  40 mg  by mouth", "Take 40 mg by mouth"));
  assert.ok(!locate("Take 40 mg by mouth twice daily with food", "Take 20 mg by mouth twice daily with food"));
});

test("timingEvidence reads clock times, words and frequency", () => {
  const t = timingEvidence("take at 8 AM and 2 PM");
  assert.equal(t.clock.size, 2);
  assert.equal(timingEvidence("1 tab PO QHS").slots.has("bedtime"), true);
  assert.equal(timingEvidence("every 8 hours").count, 3);
});

test("a 'CONTINUE (no change):' section means keep taking, not changed", () => {
  const src = "CONTINUE (no change):\n  Aspirin 81 mg - 1 tablet by mouth daily\n  Atorvastatin 40 mg - 1 tablet by mouth QHS";
  const r = run(src, [med({ name: "aspirin", name_as_written: "Aspirin", dose: "81 mg", status: "continue", times_of_day: ["morning"], quote: "Aspirin 81 mg - 1 tablet by mouth daily" })]);
  assert.ok(!r.plan.medications[0].checks.includes("status"));
});

test("medical shorthand in the plain wording is spelled out, numbers unchanged", () => {
  const src = "- Atorvastatin 40 mg - 1 tablet by mouth QHS";
  const r = run(src, [med({ name: "atorvastatin", name_as_written: "Atorvastatin", dose: "40 mg", status: "continue", times_of_day: ["bedtime"], how_plain: "Take 1 tablet PO QHS. Ask your PCP before stopping.", quote: "Atorvastatin 40 mg - 1 tablet by mouth QHS" })]);
  assert.equal(r.plan.medications[0].how_plain, "Take 1 tablet by mouth at bedtime. Ask your regular doctor before stopping.");
});

test("a conditional hold ('Hold dose if heart rate under 55') does not put a CHANGED medicine on hold", () => {
  const src = "| Medicine | How to take | Status |\n|---|---|---|\n| metoprolol tartrate 25 mg tablet | OLD: 50 mg twice daily / NEW: 25 mg (1 tablet) twice daily. Hold dose if heart rate under 55. | CHANGED |";
  const r = run(src, [med({ name: "metoprolol tartrate", name_as_written: "metoprolol tartrate", dose: "25 mg", status: "changed", times_of_day: ["morning", "evening"], quote: "NEW: 25 mg (1 tablet) twice daily. Hold dose if heart rate under 55." })]);
  const m = r.plan.medications[0];
  assert.equal(m.status, "changed");
  assert.ok(!m.checks.includes("hold"));
  assert.match(m.hold_rule, /Hold dose if heart rate under 55/);
});

test("a real hold is still caught", () => {
  const r = run("HOLD:\n  HOLD metformin 500 mg until seen by PCP.", [med({ name: "metformin", name_as_written: "metformin", dose: "500 mg", status: "continue", times_of_day: ["morning"], quote: "HOLD metformin 500 mg until seen by PCP." })]);
  assert.equal(r.plan.medications[0].status, "hold");
});

test("the AI's 'hold' is corrected to the status the papers state", () => {
  const src = "| Medicine | How to take | Status |\n|---|---|---|\n| metoprolol tartrate 25 mg tablet | OLD: 50 mg twice daily / NEW: 25 mg (1 tablet) twice daily. Hold dose if heart rate under 55. | CHANGED |";
  const r = run(src, [med({ name: "metoprolol tartrate", name_as_written: "metoprolol tartrate 25 mg tablet", dose: "25 mg", status: "hold", times_of_day: ["morning", "evening"], quote: "metoprolol tartrate 25 mg tablet | OLD: 50 mg twice daily / NEW: 25 mg (1 tablet) twice daily. Hold dose if heart rate under 55. | CHANGED" })]);
  const m = r.plan.medications[0];
  assert.equal(m.status, "changed");
  assert.ok(m.checks.includes("status_from_papers"));
  assert.ok(!r.plan.unclear.some((u) => /hold metoprolol/i.test(u.question)));
});

test("'CHANGED: drug' lines with no blank lines between them are separate items", () => {
  const src = "MEDICATION CHANGES\nCHANGED: Lisinopril - OLD: 20 mg daily. NEW: 10 mg by mouth daily in the morning.\nHOLD: Ibuprofen 400 mg - do not take until you see your doctor.\nNEW: Amlodipine 5 mg by mouth daily in the morning.\nCONTINUE: Atorvastatin 40 mg by mouth at bedtime.";
  const m = (name, dose, status, times, quote) => med({ name, name_as_written: name, dose, status, times_of_day: times, quote });
  const meds = [
    m("Lisinopril", "10 mg", "changed", ["morning"], "CHANGED: Lisinopril - OLD: 20 mg daily. NEW: 10 mg by mouth daily in the morning."),
    m("Ibuprofen", "400 mg", "hold", [], "HOLD: Ibuprofen 400 mg - do not take until you see your doctor."),
    m("Amlodipine", "5 mg", "new", ["morning"], "NEW: Amlodipine 5 mg by mouth daily in the morning."),
    m("Atorvastatin", "40 mg", "continue", ["bedtime"], "CONTINUE: Atorvastatin 40 mg by mouth at bedtime."),
  ];
  const r = run(src, meds);
  assert.deepEqual(r.plan.medications.map((x) => x.status), ["changed", "hold", "new", "continue"]);
  for (const x of r.plan.medications) assert.ok(!x.checks.includes("status") && !x.checks.includes("hold") && !x.checks.includes("status_from_papers"), x.name + " " + x.checks);
  // the AI calling a held drug "continue" is still corrected to hold
  const wrong = run(src, [m("Ibuprofen", "400 mg", "continue", ["morning"], "HOLD: Ibuprofen 400 mg - do not take until you see your doctor.")]);
  assert.equal(wrong.plan.medications[0].status, "hold");
});

test("an 'OLD: ...' line followed by 'NEW: Give ...' stays one item with its drug name", () => {
  const src = "CHANGED - Give this differently than before:\n  * Albuterol inhaler 90 mcg (blue rescue inhaler)\n    OLD: 2 puffs as needed\n    NEW: Give 4 puffs with the spacer every 4 hours while awake";
  const r = run(src, [med({ name: "albuterol", name_as_written: "Albuterol inhaler", dose: "90 mcg, 4 puffs", status: "changed", times_of_day: [], prn: false, quote: "NEW: Give 4 puffs with the spacer every 4 hours while awake" })]);
  assert.equal(r.report.verified, 1);
});

test("an inhaler strength per puff ('90 mcg/puff') counts as the dose", () => {
  const src = "4. Albuterol HFA inhaler 90 mcg/puff - 2 puffs every 4 hours if short of breath";
  const r = run(src, [med({ name: "albuterol", name_as_written: "Albuterol HFA inhaler", dose: "90 mcg, 2 puffs", status: "continue", prn: true, times_of_day: [], quote: "Albuterol HFA inhaler 90 mcg/puff - 2 puffs every 4 hours if short of breath" })]);
  assert.equal(r.report.verified, 1);
});

test("an old dose followed by 'reduce to' or 'now' keeps the new dose", () => {
  const m = (name, dose, quote) => med({ name, name_as_written: name, dose, status: "changed", times_of_day: ["morning"], quote });
  const src1 = "MEDICATION CHANGES\nGlipizide - previously 10 mg BID, reduce to 5 mg BID.";
  const r1 = run(src1, [m("Glipizide", "5 mg", "Glipizide - previously 10 mg BID, reduce to 5 mg BID.")]);
  assert.ok(!r1.plan.medications[0]?.checks.includes("dose"), JSON.stringify(r1.plan.medications[0]?.checks));
  assert.equal(r1.plan.medications.length, 1);
  const src2 = "MEDICATION CHANGES\nMetformin: was 1000 mg twice daily, now take 500 mg twice daily.";
  const r2 = run(src2, [m("Metformin", "500 mg", "Metformin: was 1000 mg twice daily, now take 500 mg twice daily.")]);
  assert.equal(r2.plan.medications.length, 1);
  assert.ok(!r2.plan.medications[0].checks.includes("dose"));
  // the old dose is still rejected
  const r3 = run(src2, [m("Metformin", "1000 mg", "Metformin: was 1000 mg twice daily, now take 500 mg twice daily.")]);
  assert.ok(!(r3.plan.medications[0] && r3.plan.medications[0].dose === "1000 mg" && r3.plan.medications[0].checks.length === 0));
});
