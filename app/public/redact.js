// Runs in the browser before anything is sent. Hides labelled personal details (name, birth date,
// record numbers, address, personal phone), then hides the same people's names wherever else they
// appear ("Mr. Okafor should weigh himself", "so Lucia can rest"). Doctors' names are kept: patients
// need them to know whom to call.
const NAME = String.raw`[A-Z][A-Za-z'’-]+(?:,? [A-Z][A-Za-z'’-]*\.?){0,3}`;
const RULES = [
  // label (anywhere on a line, followed by ":" or "#") -> value pattern to hide
  { label: String.raw`patient(?:'s)? name|patient|pt name|pt|(?<=^[ \t]*)name|parent\/guardian|guardian|caregiver(?: [a-z ]{0,30})?|emergency contact|contact person|spouse`, value: NAME, isName: true },
  { label: String.raw`dob|d\.o\.b\.|date of birth|birth ?date`, value: String.raw`\d{1,4}[\/.-]\d{1,2}[\/.-]\d{2,4}|[A-Z][a-z]+\.? \d{1,2},? \d{4}` },
  { label: String.raw`mrn|medical record(?: number| no\.?| #)?|account(?: number| no\.?| #)?|acct|csn|fin|visit #|encounter #|insurance id|member id|ssn`, value: String.raw`[A-Z0-9][\w-]{3,}` },
  { label: String.raw`address|home address|street`, value: String.raw`[^\n|]+` },
  { label: String.raw`home phone|home|cell(?: phone)?|mobile|patient phone|phone \((?:home|cell)\)`, value: String.raw`\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}` },
  { label: String.raw`(?:patient|parent|guardian|caregiver)(?:\/guardian)? signature`, value: String.raw`[^\n|]+` },
];
const RELATION = /\b(daughter|son|wife|husband|partner|spouse|mother|father|sister|brother|caregiver|grandmother|grandfather|niece|nephew|friend|guardian|neighbor)\b(?:,|:)?\s+\(?([A-Z][a-z'’-]+)(?:\s+([A-Z][a-z'’-]+))?/g;
const ORG = /hospital|center|centre|medical|clinic|health|summary|instructions|department|discharge|after visit|portal|university|services|pharmacy|urgent|emergency|unit|care|primary|admitted|attending|fictional/i;
const STOP = new Set(["the", "and", "mr", "mrs", "ms", "miss", "dr", "md", "rn", "jr", "sr", "fictional", "patient", "of", "de", "la", "age", "dob", "mrn", "visit", "date"]);
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function redact(text) {
  let n = 0;
  const names = new Set();
  const grab = (val) => {
    for (const w of String(val).replace(/\(.*?\)/g, " ").split(/[^A-Za-z'’-]+/)) {
      if (w.length > 2 && /^[A-Z]/.test(w) && !STOP.has(w.toLowerCase()) && !ORG.test(w)) names.add(w);
    }
  };
  let out = text;
  for (const r of RULES) {
    // names need a ":" after the label; dates and numbers are specific enough to also allow "DOB 07/30/1956"
    const sep = r.isName ? String.raw`\s*(?:[:#]|\s\|)\s*\|?\s*` : String.raw`\s*(?:[:#]|\s\|)?\s*\|?\s*`;
    const re = new RegExp(String.raw`(\b(?:${r.label})${sep})(${r.value})`, "gim");
    out = out.replace(re, (m, label, val) => {
      if (r.isName) {
        if (ORG.test(val.split(/\s+/)[0]) || /^(dr|doctor)\b/i.test(val)) return m;
        grab(val);
      }
      n++;
      return `${label}[hidden]`;
    });
  }
  // an unlabelled name at the start of a header line, followed by DOB/MRN or a wide gap ("Rosalind M. Vance    DOB ...")
  out = out.split("\n").map((line, i) => {
    if (i > 12 || ORG.test(line.split(/\s{3,}|\|/)[0])) return line;
    return line.replace(/^(\s*)([A-Z][a-z'’-]+(?:\s+[A-Z]\.?)?(?:\s+[A-Z][a-z'’-]+){1,2})(?=\s{3,}|\s*\|)/, (m, sp, name) => { grab(name); n++; return `${sp}[hidden]`; });
  }).join("\n");
  for (const m of out.matchAll(RELATION)) { grab(m[2]); if (m[3]) grab(m[3]); }
  out = out.replace(/\b\d{3}-\d{2}-\d{4}\b/g, () => { n++; return "[hidden]"; });
  // the same people's names anywhere else in the papers
  for (const w of names) {
    out = out.replace(new RegExp(String.raw`(?<!Dr\.?\s+(?:[A-Z][a-z]+\s+)?)\b${esc(w)}\b`, "gi"), (m) => (m === m.toLowerCase() ? m : (n++, "[name]")));
  }
  // a title followed by a capitalized name that was not labelled ("Dr." is kept)
  out = out.replace(/\b(Mr|Mrs|Ms|Miss)\.?\s+([A-Z][a-z'’-]+)/g, (m, t) => { n++; return `${t}. [name]`; });
  return { text: out, count: n };
}
