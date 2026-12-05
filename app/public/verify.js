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
  const s = tw[best.i].s, e = tw[best.i + best.len - 1].e;
  return { start: map[s], end: map[e - 1] + 1, exact: false, score: +best.score.toFixed(2) };
}

const numbersIn = (s) => (normalize(s).replace(/(\d),(\d{3})\b/g, "$1$2").match(/\d+(?:\.\d+)?/g) || []).map(Number);

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// True if the context writes this exact calendar date in any common US form:
// 12/17, 12/17/2026, 12-17-26, 2026-12-17, Dec 17, December 17th, 17 December.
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
const BULLET = /^\s*(?:[*•\-–]|\d+[.)]|[a-z][.)])\s+/i;
function contextOf(source, loc) {
  const lines = source.split("\n");
  const starts = [];
  let o = 0;
  for (const l of lines) { starts.push(o); o += l.length + 1; }
  const lineAt = (pos) => { let i = 0; while (i + 1 < starts.length && starts[i + 1] <= pos) i++; return i; };
  let a = lineAt(loc.start), b = lineAt(Math.max(loc.start, loc.end - 1));
  for (let n = 0; n < 4 && a > 0 && !BULLET.test(lines[a]); n++) {
    if (!lines[a - 1].trim()) break;
    a--;
  }
  for (let n = 0; n < 4 && b + 1 < lines.length; n++) {
    const next = lines[b + 1];
    if (!next.trim() || BULLET.test(next)) break;
    b++;
  }
  return lines.slice(a, b + 1).join("\n");
}

function itemChecks(kind, item, quoteText, source) {
  const problems = [];
  const qn = normalize(quoteText);
  if (kind === "medications") {
    const name = normalize(item.name_as_written || item.name);
    const nameWords = words(name).filter((w) => w.length > 2 && !/^\d/.test(w));
    if (nameWords.length && !nameWords.some((w) => qn.includes(w))) problems.push(`the medicine name "${item.name_as_written || item.name}" is not in the quoted line`);
    const qnums = numbersIn(quoteText);
    for (const n of numbersIn(item.dose)) if (!qnums.includes(n)) problems.push(`the dose number ${n} is not in the quoted line`);
  }
  if (kind === "followups" && item.date && !mentionsDate(quoteText, item.date)) {
    problems.push(`the date ${item.date} is not written near the quoted line`);
  }
  if (item.phone) {
    const digits = String(item.phone).replace(/\D/g, "");
    // phone numbers are often given once for a whole list, so they must appear in the papers
    if (digits.length >= 7 && !normalize(source).replace(/\D/g, "").includes(digits.slice(-7))) problems.push(`the phone number is not in your papers`);
  }
  return problems;
}

export const KINDS = ["medications", "followups", "warning_911", "warning_call", "dos", "donts"];

// Returns { plan, report }. plan keeps verified items (each with .source {start,end,exact});
// report.unverified lists dropped items with the reason, report counts everything.
export function verifyPlan(source, plan) {
  const out = { ...plan };
  const unverified = [];
  let total = 0, verified = 0, fuzzy = 0;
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
      // Try each occurrence of the (first) quote; keep the first one whose surroundings pass the checks.
      let found = null, problems = [];
      for (const first of cands[0].slice(0, 12)) {
        const locs = [first, ...cands.slice(1).map((c) => c[0])];
        const quoteText = locs.map((l) => contextOf(source, l)).join(" ");
        const p = itemChecks(kind, item, quoteText, source);
        if (!p.length) { found = locs.map((loc) => ({ loc })); problems = []; break; }
        if (!problems.length) problems = p;
      }
      if (!found) { unverified.push({ kind, item, reason: problems.join("; ") }); continue; }
      if (found.some((f) => !f.loc.exact)) fuzzy++;
      verified++;
      kept.push({ ...item, source: found.map((f) => f.loc) });
    }
    out[kind] = kept;
  }
  // "unclear" items are questions for the care team; they only need a real quote.
  out.unclear = (Array.isArray(plan.unclear) ? plan.unclear : []).map((u) => ({ ...u, source: u.quote ? [locate(source, u.quote)].filter(Boolean) : [] }));
  return { plan: out, report: { total, verified, fuzzy, dropped: unverified.length, unverified } };
}
