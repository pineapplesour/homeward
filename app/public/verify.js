// Homeward grounding verifier: "no quote, no claim".
// Every item the model extracts must carry a verbatim quote from the patient's own papers.
// This module checks each quote against the source text and checks that the numbers and
// drug names in the item really appear in that quote. Items that fail are never shown as
// facts; they go to a "check with your care team" list instead.
// Shared by the browser (public/app.js), the API (functions/api/extract.js) and eval/.

export function normalize(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”‟″]/g, '"')
    .replace(/[‐-―−]/g, "-")
    .replace(/[•●▪◦‣]/g, " ")
    .replace(/[|*_#>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Map every character of the normalized text back to an offset in the original text,
// so the UI can highlight the exact span in the patient's document.
function normalizedWithMap(src) {
  const out = [];
  const map = [];
  let prevSpace = true;
  for (let i = 0; i < src.length; i++) {
    let c = normalize(src[i]);
    if (c === "" || c === " ") {
      if (!prevSpace) { out.push(" "); map.push(i); prevSpace = true; }
      continue;
    }
    for (const ch of c) { out.push(ch); map.push(i); }
    prevSpace = false;
  }
  return { text: out.join(""), map };
}

const words = (s) => normalize(s).replace(/[^a-z0-9.%/ ]+/g, " ").split(" ").filter(Boolean);

// Find a quote in the source. Exact (after normalization) first; then a sliding-window token
// match that tolerates small OCR/whitespace differences (>= 0.9 token overlap, same length).
export function locate(source, quote) {
  return locateAll(source, quote)[0] || null;
}

// All places the quote occurs (the same sentence, e.g. "1 tab PO daily", can appear under several drugs).
export function locateAll(source, quote) {
  const q = normalize(quote).replace(/^["'.\s]+|["'.\s]+$/g, "");
  if (q.length < 8) return [];
  const { text, map } = normalizedWithMap(source);
  const hits = [];
  for (let at = text.indexOf(q); at >= 0; at = text.indexOf(q, at + 1)) hits.push({ start: map[at], end: map[at + q.length - 1] + 1, exact: true, score: 1 });
  if (hits.length) return hits;
  const f = fuzzyLocate(text, map, q);
  return f ? [f] : [];
}

function fuzzyLocate(text, map, q) {
  const qw = words(q);
  if (qw.length < 3) return null;
  const tw = [];
  const re = /[a-z0-9.%/]+/g;
  let m;
  while ((m = re.exec(text))) tw.push({ w: m[0], s: m.index, e: m.index + m[0].length });
  let best = null;
  for (let i = 0; i + qw.length <= tw.length + 1; i++) {
    for (const len of [qw.length - 1, qw.length, qw.length + 1]) {
      if (len < 3 || i + len > tw.length) continue;
      const win = tw.slice(i, i + len).map((t) => t.w);
      const bag = new Map();
      win.forEach((w) => bag.set(w, (bag.get(w) || 0) + 1));
      let hit = 0;
      qw.forEach((w) => { const n = bag.get(w) || 0; if (n > 0) { hit++; bag.set(w, n - 1); } });
      const score = hit / Math.max(qw.length, len);
      if (!best || score > best.score) best = { i, len, score };
    }
  }
  if (!best || best.score < 0.9) return null;
  // Tolerate OCR noise in words, never in numbers: the window must contain exactly the quote's numbers.
  const qNums = qw.filter((w) => /\d/.test(w)).sort().join(" ");
  const wNums = tw.slice(best.i, best.i + best.len).map((t) => t.w).filter((w) => /\d/.test(w)).sort().join(" ");
  if (qNums !== wNums) return null;
  const s = tw[best.i].s, e = tw[best.i + best.len - 1].e;
  return { start: map[s], end: map[e - 1] + 1, exact: false, score: +best.score.toFixed(2) };
}

const numbersIn = (s) => (normalize(s).replace(/(\d),(\d{3})\b/g, "$1$2").match(/\d*\.\d+|\d+/g) || []).map(Number);
export const numbersOf = (s) => numbersIn(s);
const countMap = (arr) => arr.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// True if the context writes this exact calendar date in any common US form:
// 12/17, 12/17/2026, 12-17-26, 2026-12-17, Dec 17, December 17th, 17 December.
// The year is in the papers, or the papers are from late last year and this is an early-year date (Dec discharge, Jan visit).
const yearOk = (source, iso) => yearWritten(source, iso.slice(0, 4)) || (+iso.slice(5, 7) <= 4 && yearWritten(source, String(+iso.slice(0, 4) - 1)));
export function yearWritten(source, year) {
  const c = normalize(source);
  return new RegExp(`(^|[^\\d])${year}([^\\d]|$)`).test(c) || new RegExp(`\\b\\d{1,2}[/.-]\\d{1,2}[/.-]${year.slice(2)}\\b`).test(c);
}
export function mentionsDate(context, iso) {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return true;
  const mon = +m[2], day = +m[3], c = normalize(context);
  const mm = `0?${mon}`, dd = `0?${day}`, name = MONTHS[mon - 1];
  const pats = [
    new RegExp(`(^|[^\\d])${mm}[/.-]${dd}([^\\d]|$)`),
    new RegExp(`${m[1]}-${m[2]}-${m[3]}`),
    new RegExp(`\\b${name}[a-z]*\\.?\\s+${dd}(st|nd|rd|th)?([^\\d]|$)`),
    new RegExp(`(^|[^\\d])${dd}(st|nd|rd|th)?\\s+(of\\s+)?${name}`),
  ];
  return pats.some((re) => re.test(c));
}

// Checks that are specific to an item type, beyond "the quote exists".
// Context = the quoted span grown to the list item it sits in. Discharge papers put a drug name on
// one line and its dose or directions on the lines just above or below, and an appointment's date and
// phone under the clinic name. We grow up to 4 lines in each direction but stop at a blank line or at
// the start of another bullet, so numbers from a neighbouring medicine never count.
// A new list item starts at a bullet, a number, or a status word that opens a line ("NEW metformin...").
const BULLET_MARK = /^\s*(?:[*•\-–](?=\s)|\d{1,2}[.)](?=\s)|[a-z][.)](?=\s)|\[[A-Z ]+\])/i;
// "NEW metformin", "CHANGED: Lisinopril - ...", "HOLD - Ibuprofen": a status word that opens a line starts a new list item
const STATUS_HEAD = /^\s*(?:NEW|CONT|CONTINUE|STOP|STOPPED|CHG|CHANGED|HOLD|HELD|D\/C|RESUME)\b\s*(?:[:\-–]\s*|\s)(?!\s*(?:taking|giving|using|these|this|the|your)\b)(?!\s*\d)\s*\S/;
const BULLET = { test: (l) => BULLET_MARK.test(l) || STATUS_HEAD.test(l) || isTableRowStart(l) };
// In a text table a new row starts where the second cell (usually the dose) is filled in.
function cells(l) { return /\|.*\|.*\|/.test(l) ? l.split("|").slice(1, -1).map((c) => c.trim()) : null; }
function isTableRowStart(l) { const c = cells(l); return !!c && c.length > 2 && !!c[1]; }
// A heading line ("NEW:", "STOP - do not take these anymore:", "HOLD:") ends a list item in both directions.
const HEADING = (l) => {
  const t = l.trim(), letters = t.replace(/[^A-Za-z]/g, "");
  return t.length < 70 && !/\d/.test(t) && /:$/.test(t) && (t.split(/\s+/).length <= 4 || letters.replace(/[^A-Z]/g, "").length > letters.length * 0.6);
};
function contextOf(source, loc) {
  const [a, b] = contextRange(source, loc);
  return source.slice(a, b);
}
function contextRange(source, loc) {
  const lines = source.split("\n");
  const starts = [];
  let o = 0;
  for (const l of lines) { starts.push(o); o += l.length + 1; }
  const lineAt = (pos) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= pos) i++; return i; };
  let a = lineAt(loc.start), b = lineAt(Math.max(loc.start, loc.end - 1));
  // "OLD: 2 puffs" followed by "NEW: Give 4 puffs" is one item, not two
  const pair = (prev, line) => /^\s*(?:old|previous|prior|was)\b/i.test(prev) && /^\s*new\b/i.test(line);
  const starts_ = (i) => BULLET.test(lines[i]) && !(i > 0 && pair(lines[i - 1], lines[i]));
  for (let n = 0; n < 4 && a > 0 && !starts_(a); n++) {
    if (!lines[a - 1].trim() || HEADING(lines[a - 1])) break;
    a--;
  }
  for (let n = 0; n < 4 && b + 1 < lines.length; n++) {
    const next = lines[b + 1];
    if (!next.trim() || starts_(b + 1) || HEADING(next)) break;
    b++;
  }
  return [starts[a], starts[b] + lines[b].length];
}

// ---------- dose, status and timing evidence ----------

// Lines that describe the OLD regimen of a changed medicine never count as evidence for the new dose.
const OLD_LINE = /^\s*(?:[*•\-–]\s*)?(?:old|previous(?:ly)?|prior|formerly)\b|\b(?:old dose|previous dose|was taking|used to take|instead of|no longer)\b/i;
// Also strips an OLD part inside a line: "OLD: 50 mg twice daily / NEW: 25 mg twice daily".
const OLD_PART = /\b(?:old|previous(?:ly)?|prior|was|formerly|before)\s*(?::|-|=)?\s*(?=\d)[^/|;\n]*?(?=\b(?:new|now|then|(?:reduc|increas|chang|decreas|lower|rais)\w*\s+to)\b|[/|;]|,(?!\d)|$)/gi;
const withoutOld = (ctx) => ctx.split("\n").filter((l) => !OLD_LINE.test(l)).map((l) => l.replace(OLD_PART, " ")).join("\n");

const UNIT = { mg: "mg", mcg: "mcg", "µg": "mcg", ug: "mcg", g: "g", gram: "g", grams: "g", ml: "ml", unit: "unit", units: "unit", u: "unit", tab: "tab", tabs: "tab", tablet: "tab", tablets: "tab", cap: "cap", caps: "cap", capsule: "cap", capsules: "cap", puff: "puff", puffs: "puff", meq: "meq", "%": "%", drop: "drop", drops: "drop", spray: "spray", sprays: "spray", patch: "patch", patches: "patch", tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp", tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", vial: "vial", inhalation: "puff", inhalations: "puff" };
const UNIT_RE = "(mg|mcg|µg|ug|grams?|g|ml|units?|u|tabs?|tablets?|caps?|capsules?|puffs?|meq|%|drops?|sprays?|patch(?:es)?|tsp|teaspoons?|tbsp|tablespoons?|vials?|inhalations?)";
const NUMWORD = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 };
const deComma = (s) => String(s).replace(/(\d),(\d{3})\b/g, "$1$2");
// "500 mg (1 tablet)" -> [{n:500,u:"mg"},{n:1,u:"tab"}]
function doseParts(dose) {
  const out = [], re = new RegExp(`(\\d+(?:\\.\\d+)?|\\b(?:${Object.keys(NUMWORD).join("|")})\\b)\\s*-?\\s*${UNIT_RE}?(?![a-z])`, "gi");
  let m;
  const d = deComma(normalize(dose));
  while ((m = re.exec(d))) {
    // "100 units/mL", "15 mg per 5 mL", "1 mg per mL" describe the product's concentration, not how much to take;
    // "90 mcg/puff" or "20 mg per tablet" is the strength of one puff or tablet, which is how inhalers and pills are dosed
    if (m[2] && /^\s*(?:\/\s*(?:\d+(?:\.\d+)?\s*)?(?:ml|l)\b|per\s*(?:\d+(?:\.\d+)?\s*)?(?:ml|l|kg)\b)/.test(d.slice(m.index + m[0].length))) continue;
    out.push({ n: NUMWORD[m[1]] ?? Number(m[1]), u: m[2] ? UNIT[m[2].toLowerCase()] || null : null });
  }
  return out;
}
function hasDosePart(ctx, part) {
  const parts = doseParts(ctx);
  return parts.some((p) => p.n === part.n && (!part.u || p.u === part.u || (part.u && !p.u && false)));
}

const STATUS_WORDS = {
  new: /\b(new|start|started|starting|begin|began|added|initiat\w*)\b/i,
  changed: /\b(chg|chang\w*|increas\w*|decreas\w*|reduc\w*|adjust\w*|switch\w*|now take|instead|new dose|old\s*:|different(ly)?)\b/i,
  stop: /\b(stop\w*|d\/c|dc'?d|discontinu\w*|do not take|don'?t take|no longer|quit)\b/i,
  hold: /\b(hold|held|pause\w*|do not (take|restart|resume) .{0,40}until|don'?t take .{0,40}until|until (you are )?(seen|told|cleared|instructed))\b/i,
  continue: /\b(continu\w*|cont|keep|same|no change|unchanged|resume|as before|as usual|home med\w*)\b/i,
};
// "Hold dose if heart rate under 55", "skip it when BP is under 100": a rule for single doses, not "on hold".
const CONDITIONAL_HOLD = /\b(?:hold|skip|do not take|don'?t take)(?:\s+(?:this|the|your|a|that|each))?(?:\s+(?:dose|doses|tablet|pill|it))?\s+(?:if|when|for)\b[^.\n|;]{0,90}\.?/gi;
export const conditionalHolds = (ctx) => [...String(ctx).matchAll(CONDITIONAL_HOLD)].map((m) => m[0].trim());
const STATUS_OF = (w) => {
  w = String(w || "").toLowerCase().replace(/[^a-z/]/g, "");
  if (/^(new|start|started|begin|added)$/.test(w)) return "new";
  if (/^(cont|continue|continued|resume|same|unchanged)$/.test(w)) return "continue";
  if (/^(stop|stopped|d\/c|dc|discontinue|discontinued)$/.test(w)) return "stop";
  if (/^(chg|change|changed|adjusted|increased|decreased)$/.test(w)) return "changed";
  if (/^(hold|held|paused)$/.test(w)) return "hold";
  return null;
};
// The status the papers declare for this item, if they declare one: a status word that opens the item
// ("NEW metformin", "[STOPPED] Aspirin"), a status cell in a table row, or the section header above.
function declaredStatus(source, loc, ctx) {
  const first = ctx.split("\n").find((l) => l.trim()) || "";
  const c = cells(first);
  if (c) for (const cell of c) { const st = STATUS_OF(cell); if (st) return st; }
  const head = first.match(/^\s*(?:[*•\-–]\s*)?\[?\s*([A-Za-z/]+)\s*\]?/);
  if (head && (STATUS_HEAD.test(first) || /^\s*(?:[*•\-–]\s*)?\[/.test(first))) { const st = STATUS_OF(head[1]); if (st) return st; }
  const h = sectionHeader(source, loc).toLowerCase();
  if (/\b(no change|no changes|unchanged|not changed)\b/.test(h) && STATUS_WORDS.continue.test(h)) return "continue";
  for (const st of ["hold", "stop", "changed", "new", "continue"]) if (STATUS_WORDS[st].test(h)) return st;
  return null;
}

function sentenceWindow(source, loc) {
  const [a, b] = sentenceRange(source, loc);
  return source.slice(a, b);
}
function sentenceRange(source, loc) {
  const ends = /[.!?](?=\s)|\n\s*\n/g;
  const cuts = [0];
  let m;
  while ((m = ends.exec(source))) cuts.push(m.index + 1);
  cuts.push(source.length);
  let i = cuts.findIndex((c) => c > loc.start) - 1;
  if (i < 0) i = 0;
  let j = cuts.findIndex((c) => c >= loc.end);
  if (j < 0) j = cuts.length - 1;
  return [cuts[Math.max(0, i - 1)], cuts[Math.min(cuts.length - 1, j + 1)]];
}

// The nearest section header above the item ("NEW - START taking these:", "STOP:", "Continue home medicines").
function sectionHeader(source, loc) {
  const before = source.slice(0, loc.start).split("\n").slice(-60).reverse();
  for (const raw of before.slice(1)) {
    const l = raw.trim();
    if (!l || l.length > 90 || BULLET_MARK.test(raw)) continue;
    const letters = l.replace(/[^a-z]/gi, "");
    const header = /:\s*$/.test(l) || (letters.length > 3 && letters === letters.toUpperCase());
    if (header && Object.values(STATUS_WORDS).some((re) => re.test(l))) return l;
  }
  return "";
}

// Each clock time allows the slot(s) a reasonable reader would file it under (7 PM can be evening or bedtime).
const SLOTS_OF_HOUR = (h) => h < 4 ? ["bedtime"] : h < 10 ? ["morning"] : h < 11 ? ["morning", "noon"] : h < 14 ? ["noon"] : h < 16 ? ["noon", "evening"] : h < 19 ? ["evening"] : h < 23 ? ["evening", "bedtime"] : ["bedtime"];
// What the papers themselves say about timing, read from the item context (old-regimen lines removed).
export function timingEvidence(ctx) {
  const c = normalize(withoutOld(ctx));
  const slots = new Set();
  const clock = new Map(); // "HH:MM" -> allowed slots
  const re = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/g;
  let m;
  while ((m = re.exec(c))) { let h = +m[1] % 12; if (m[3][0] === "p") h += 12; clock.set(`${h}:${m[2] || "00"}`, SLOTS_OF_HOUR(h)); }
  if (/\bnoon\b/.test(c)) clock.set("12:00", ["noon"]);
  if (/\bmidnight\b/.test(c)) clock.set("0:00", ["bedtime"]);
  if (/\b(morning|breakfast|on waking|qam|in (?:the )?am|each am|every am)\b/.test(c)) slots.add("morning");
  if (/\b(in (?:the )?pm|each pm|every pm)\b/.test(c)) slots.add("evening");
  if (/\b(lunch|midday|mid-day)\b/.test(c)) slots.add("noon");
  if (/\b(evening|dinner|supper|qpm)\b/.test(c)) slots.add("evening");
  if (/\b(bedtime|at night|nightly|qhs|hs|before bed)\b/.test(c)) slots.add("bedtime");
  let count = null;
  if (/\b(qid|four times)\b/.test(c)) count = 4;
  else if (/\b(tid|three times)\b/.test(c)) count = 3;
  else if (/\b(bid|twice|two times|2 times)\b/.test(c)) count = 2;
  else if (/\b(daily|once a day|once daily|every day|qd|each day|nightly|qhs|every morning|every evening)\b/.test(c)) count = 1;
  const q = c.match(/\b(?:every|q)\s*(\d{1,2})\s*(?:h|hr|hrs|hours?)\b/);
  if (q && !count) count = Math.round(24 / +q[1]);
  return { clock, slots, count };
}

// Every list item anywhere in the papers that names this drug (e.g. a "Notes" section further down).
function mentionsOf(source, item) {
  const w = words(item.name_as_written || item.name).find((x) => x.length > 3 && !/^\d/.test(x));
  if (!w) return "";
  const out = [], low = source.toLowerCase();
  for (let i = low.indexOf(w); i >= 0 && out.length < 6; i = low.indexOf(w, i + w.length)) out.push(contextOf(source, { start: i, end: i + w.length }));
  return out.join("\n");
}

function itemChecks(kind, item, ctx, source, loc, otherNames) {
  const problems = [], flags = [], unverifiedAmounts = [];
  let declaredOut = null, holdOut = false;
  const qn = normalize(ctx);
  const ctxNums = new Set(numbersIn(ctx));
  if (kind === "medications") for (const n of numbersIn(mentionsOf(source, item))) ctxNums.add(n);
  // every number the patient will read in a plain-language field must be in the papers' item
  const plainFields = ["how_plain", "sign_plain", "plain", "why_plain", "change_plain"];
  // ... as often as it appears there ("3 lb in a day or 5 lb in a week" cannot become "5 lb ... 5 lb")
  const ctxCount = countMap(numbersIn(kind === "medications" ? `${ctx}\n${mentionsOf(source, item)}` : ctx));
  for (const f of plainFields) {
    for (const [n, c] of countMap(numbersIn(item[f] || ""))) {
      if (n === 0 || n === 911) continue;
      if (!ctxNums.has(n)) problems.push(`the number ${n} in "${String(item[f]).slice(0, 60)}" is not in the quoted part of your papers`);
      else if (kind !== "medications" && c > (ctxCount.get(n) || 0)) problems.push(`the number ${n} appears more often in "${String(item[f]).slice(0, 60)}" than in your papers`);
    }
  }
  if (kind === "medications") {
    const name = normalize(item.name_as_written || item.name);
    const nameWords = words(name).filter((w) => w.length > 2 && !/^\d/.test(w));
    if (nameWords.length && !nameWords.some((w) => qn.includes(w))) problems.push(`the medicine name "${item.name_as_written || item.name}" is not in the quoted line`);
    // dose evidence: the part of the papers that is both in this list item and within one sentence of the quote
    const [ca, cb] = contextRange(source, loc), [sa, sb] = sentenceRange(source, loc);
    // (only narrowed when the item block also names another medicine, as in a prose paragraph)
    const blockLow = normalize(ctx);
    const mixed = (otherNames || []).some((n) => n.length > 3 && blockLow.includes(n));
    const doseCtx = mixed ? source.slice(Math.max(ca, sa), Math.max(Math.max(ca, sa), Math.min(cb, sb))) || ctx : ctx;
    const current = item.status === "stop" || item.status === "hold" ? doseCtx : withoutOld(doseCtx);
    // strength (mg, mcg, units, mL...) must be written for this medicine, or the item is hidden;
    // an amount the papers don't write ("1 tab" added by the AI) is removed from the displayed dose instead
    const COUNT = new Set(["tab", "cap", "puff", "drop", "spray", "patch", "tsp", "tbsp", "vial"]);
    for (const part of doseParts(item.dose)) {
      if (hasDosePart(current, part)) continue;
      if (part.u && COUNT.has(part.u)) { unverifiedAmounts.push(part); continue; }
      problems.push(`the dose "${part.n}${part.u ? " " + part.u : ""}" is not written for this medicine${current !== doseCtx ? " (old-dose lines are ignored)" : ""}`);
    }
    // status: must be supported by words in the item or its section header
    const declared = declaredStatus(source, loc, ctx);
    if (declared) declaredOut = declared;
    // a status the papers declare (table column, status word, section header) wins over a "hold" in the text;
    // conditional holds ("hold dose if heart rate under 55") never mean "on hold"
    const holdText = STATUS_WORDS.hold.test(String(ctx).replace(CONDITIONAL_HOLD, " "));
    holdOut = holdText;
    const holdSaid = declared ? declared === "hold" : holdText;
    if (holdSaid && !["hold", "stop"].includes(item.status)) flags.push("hold");
    else if (declared && declared !== item.status) flags.push("status");
    else if (!declared && item.status && STATUS_WORDS[item.status]) {
      // prose: the status word must be in the quoted sentence or the sentence right before or after it
      const near = sentenceWindow(source, loc);
      const said = ["hold", "stop", "changed", "new", "continue"].filter((st) => STATUS_WORDS[st].test(near));
      // papers that list a medicine with no status word at all mean "keep taking" (a plain medicine list)
      const silentList = said.length === 0 && item.status === "continue";
      if ((!STATUS_WORDS[item.status].test(near) && !silentList) || (said.length === 1 && said[0] !== item.status)) flags.push("status");
    }
    // timing: the slots shown in Today must match what the papers say
    if ((item.times_of_day || []).some((x) => !["morning", "noon", "evening", "bedtime"].includes(x))) flags.push("timing");
    else if (!item.prn && !["stop", "hold"].includes(item.status) && (item.times_of_day || []).length) {
      // Judge timing from the quoted words first; fall back to the item when they say nothing complete.
      const q = timingEvidence(source.slice(loc.start, loc.end));
      const qComplete = q.clock.size ? (!q.count || q.count === q.clock.size) : (q.count || q.slots.size);
      const t = qComplete ? q : timingEvidence(ctx);
      const mine = new Set(item.times_of_day);
            let ok;
      if (t.clock.size) {
        const allowed = [...t.clock.values()];
        ok = mine.size === allowed.length && [...mine].every((x) => allowed.some((a) => a.includes(x))) && allowed.every((a) => a.some((x) => mine.has(x)));
      }
      else if (t.slots.size) ok = [...mine].every((x) => t.slots.has(x)) && (!t.count || t.count === mine.size);
      else if (t.count) {
        // standard reading of BID / TID with no clock time: morning + evening, morning + midday + evening
        const std = { 2: "evening,morning", 3: "evening,morning,noon" }[t.count];
        ok = t.count !== mine.size ? false : std && [...mine].sort().join(",") === std ? true : "unspecified";
      }
      else ok = false;
      if (!ok) flags.push("timing");
      else if (ok === "unspecified") flags.push("time_unspecified");
    }
  }
  if (kind === "followups" && item.date && !mentionsDate(ctx, item.date)) {
    problems.push(`the date ${item.date} is not written near the quoted line`);
  }
  // a date with no year in the papers: the AI had to guess the year, so it is shown without a year and kept out of the calendar
  if (kind === "followups" && /^\d{4}-/.test(item.date || "") && !yearOk(source, item.date)) flags.push("date_year");
  if (item.phone) {
    const digits = String(item.phone).replace(/\D/g, "");
    if (digits.length >= 7 && !normalize(source).replace(/\D/g, "").includes(digits.slice(-7))) problems.push(`the phone number is not in your papers`);
  }
  return { problems, flags, unverifiedAmounts, declared: declaredOut, holdInItem: holdOut };
}

// "40 mg (1 tab)" -> "40 mg" when "1 tab" is not in the papers
function dropAmounts(dose, parts) {
  let d = String(dose);
  for (const p of parts) {
    const re = new RegExp(String.raw`[\s,;(-]*\(?\s*(?:${p.n}|one|two|three|half)\s*-?\s*(?:tablets?|tabs?|capsules?|caps?|puffs?|drops?|sprays?|patch(?:es)?|teaspoons?|tsp|tablespoons?|tbsp|vials?)\b\.?\s*\)?`, "i");
    d = d.replace(re, "");
  }
  return d.trim() || dose;
}

export const KINDS = ["medications", "followups", "warning_911", "warning_call", "dos", "donts"];

// Returns { plan, report }. plan keeps verified items (each with .source {start,end,exact});
// report.unverified lists dropped items with the reason, report counts everything.
// Medical shorthand the AI sometimes leaves in the plain-language wording. Replaced word for word, so no number changes.
const SHORTHAND = [
  [/\bQHS\b|\bq\.?h\.?s\.?(?=\s|$|[,;)])/g, "at bedtime"], [/\bHS\b/g, "at bedtime"], [/\bBID\b|\bb\.i\.d\.?/g, "twice a day"], [/\bTID\b|\bt\.i\.d\.?/g, "three times a day"],
  [/\bQID\b|\bq\.i\.d\.?/g, "four times a day"], [/\bQD\b|\bq\.d\.?(?=\s)/g, "once a day"], [/\bQAM\b/g, "every morning"], [/\bQPM\b/g, "every evening"],
  [/\bq\s?(\d{1,2})(?:-(\d{1,2}))?\s?(?:h|hr|hrs)\b/gi, (m, a, b) => `every ${a}${b ? ` to ${b}` : ""} hours`], [/\bPO\b/g, "by mouth"], [/\bPRN\b/g, "as needed"],
  [/\bPCP\b/g, "your regular doctor"], [/\bSL\b/g, "under the tongue"], [/\b(?:SubQ|SQ|SC)\b/g, "under the skin"], [/\bNPO\b/g, "nothing to eat or drink"],
  [/\bw\/(?=\s|[a-z])/g, "with "], [/\bAC\b/g, "before meals"], [/\bPC\b/g, "after meals"],
];
export function plainWords(t) {
  if (typeof t !== "string") return t;
  let out = t;
  for (const [re, to] of SHORTHAND) out = out.replace(re, to);
  return out.replace(/\bby mouth by mouth\b/g, "by mouth").replace(/\b(?:your|the|a|an|my) your regular doctor\b/gi, "your regular doctor").replace(/\s{2,}/g, " ");
}
const PLAIN_FIELDS = ["how_plain", "change_plain", "sign_plain", "plain", "why_plain", "purpose_plain"];

export function verifyPlan(source, plan) {
  const out = { ...plan };
  const unverified = [];
  let total = 0, verified = 0, fuzzy = 0, flagged = 0;
  const autoUnclear = [];
  for (const kind of KINDS) {
    const kept = [];
    for (const item of Array.isArray(plan[kind]) ? plan[kind] : []) {
      total++;
      const quotes = [].concat(item.quote || []).filter(Boolean);
      const cands = quotes.map((q) => locateAll(source, q));
      if (!quotes.length || cands.some((c) => !c.length)) {
        unverified.push({ kind, item, reason: quotes.length ? "the quoted words are not in your papers" : "no quote was given" });
        continue;
      }
      const nameW = new Set(words(`${item.name || ""} ${item.name_as_written || ""}`));
      // Try each occurrence of the (first) quote; keep the first one whose surroundings pass the checks.
      let found = null, problems = [], flags = [], amounts = [], declared = null, holdInItem = false;
      for (const first of cands[0].slice(0, 12)) {
        const locs = [first, ...cands.slice(1).map((c) => c[0])];
        const ctx = locs.map((l) => contextOf(source, l)).join("\n");
        const others = kind === "medications" ? (plan.medications || []).filter((x) => x !== item).flatMap((x) => words(x.name).filter((w) => w.length > 3 && !nameW.has(w))) : [];
        const r = itemChecks(kind, item, ctx, source, first, others);
        if (!r.problems.length) { found = locs; flags = r.flags; amounts = r.unverifiedAmounts; declared = r.declared; holdInItem = r.holdInItem; problems = []; break; }
        if (!problems.length) problems = r.problems;
      }
      if (!found) { unverified.push({ kind, item, reason: problems.join("; ") }); continue; }
      if (found.some((l) => !l.exact)) fuzzy++;
      verified++;
      const kept1 = { ...item, source: found, checks: flags };
      for (const f of PLAIN_FIELDS) if (kept1[f]) kept1[f] = plainWords(kept1[f]);
      if (kind === "medications") { const rules = conditionalHolds(found.map((l) => contextOf(source, l)).join("\n")); if (rules.length) kept1.hold_rule = [...new Set(rules)].join(" "); }
      if (amounts && amounts.length) { kept1.dose = dropAmounts(item.dose, amounts); kept1.dose_trimmed = true; }
      // the AI said "hold" but the papers state another status for this item (e.g. "CHANGED" with "hold dose if heart rate under 55"):
      // taking a medicine off the plan is the dangerous direction, so the papers' own status is used
      // (only when the item itself has no hold wording, so a real hold is never taken back onto the schedule)
      if (kind === "medications" && item.status === "hold" && declared && declared !== "hold" && !holdInItem) {
        kept1.status = declared;
        flags = flags.filter((f) => f !== "status");
        kept1.checks = flags.concat("status_from_papers");
      }
      if (flags.includes("hold")) {
        kept1.status = "hold";
        autoUnclear.push({ question: `Your papers say to hold ${item.name_as_written || item.name}. Ask when, and whether, to start it again.`, source: found, auto: true });
      }
      const nm = item.name_as_written || item.name;
      if (flags.includes("status")) autoUnclear.push({ question: `Your papers don't clearly say whether ${nm} is new, changed, stopped or continued. Ask which one.`, source: found, auto: true });
      if (flags.includes("timing")) autoUnclear.push({ question: `The times for ${nm} could not be matched to your papers. Ask exactly when to take it.`, source: found, auto: true });
      if (flags.includes("date_year")) autoUnclear.push({ question: `Your papers don't give the year for the ${item.with || "follow-up"} appointment. Ask for the full date.`, source: found, auto: true });
      if (flags.length) flagged++;
      kept.push(kept1);
    }
    out[kind] = kept;
  }
  // "unclear" items are questions for the care team; they only need a real quote.
  out.unclear = (Array.isArray(plan.unclear) ? plan.unclear : []).map((u) => ({ ...u, source: u.quote ? [locate(source, u.quote)].filter(Boolean) : [] })).concat(autoUnclear);
  return { plan: out, report: { total, verified, fuzzy, flagged, dropped: unverified.length, unverified } };
}
