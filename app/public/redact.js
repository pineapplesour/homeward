// Runs in the browser before anything is sent: hides names, birth dates, record numbers and addresses.
export function redact(text) {
  let n = 0;
  const hide = (m, label) => { n++; return `${label}[hidden]`; };
  let out = text
    .replace(/^(\s*(?:patient(?: name)?|name|parent\/guardian|guardian|caregiver|emergency contact)\s*[:#-]\s*)(.+)$/gim, hide)
    .replace(/^(\s*(?:dob|d\.o\.b\.|date of birth|birth ?date)\s*[:#-]?\s*)(.+)$/gim, hide)
    .replace(/^(\s*(?:mrn|medical record(?: number| no\.?| #)?|account(?: number| no\.?| #)?|acct|csn|fin|visit #|insurance id|member id)\s*[:#-]?\s*)(.+)$/gim, hide)
    .replace(/^(\s*(?:address|home address)\s*[:#-]\s*)(.+)$/gim, hide)
    .replace(/\b(DOB|MRN|Acct|CSN|FIN)\s*[:#]\s*[\w\/-]+/g, (m, l) => { n++; return `${l}: [hidden]`; })
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, () => { n++; return "[hidden]"; });
  return { text: out, count: n };
}

