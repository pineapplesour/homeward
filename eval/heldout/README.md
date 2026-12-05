# Held-out discharge-instruction test set

8 synthetic US hospital discharge papers / After Visit Summaries (`notes/hNN-*.txt`)
with hand-written gold extractions (`gold/hNN-*.json`).

- **Synthetic**: all patients, caregivers, clinicians, hospitals, MRNs and phone
  numbers (555-01xx) are fictional. No real patient data.
- **License**: CC0 1.0 (public domain dedication).
- **Purpose**: a held-out test written separately from app development. It was
  authored without reading the app code or the development eval set (`eval/notes`,
  `eval/gold`). Do not tune prompts or parsers against these files; use them only
  to measure generalization.

## Notes

| id | condition | format |
|---|---|---|
| h01 | CHF, metformin HOLD, furosemide OLD/NEW dose + frequency change | ALL-CAPS headers, mid-sentence line wraps |
| h02 | Urosepsis, IV ceftriaxone -> oral cefpodoxime | prose letter, no bullets |
| h03 | Upper GI bleed, aspirin/NSAID stopped, PPI BID | portal-copied `|` tables |
| h04 | Pediatric croup (caregiver-directed) | numbered lists |
| h05 | Cellulitis + diabetic sliding-scale insulin | mixed headers, sliding-scale table |
| h06 | DVT, rivaroxaban starter pack 15 mg BID x21d then 20 mg daily | Epic-style START/STOP/CONTINUE AVS |
| h07 | Elderly fall, hip hemiarthroplasty, opioid PRN, bowel regimen | numbered lists, ALL-CAPS headers |
| h08 | Delirium: stop diphenhydramine, quetiapine QHS, lorazepam taper | prose sections |

## Tricky patterns covered

- Medicines on HOLD (metformin h01, hydrochlorothiazide h02, glipizide h05, amlodipine h07)
- OLD vs NEW dose lines (furosemide h01 incl. frequency change, metoprolol h03, glargine h05, sertraline h08)
- Dates without a year ("Dec 9", "12/16", "Tuesday 1/5", "Jan 11") mixed with full dates; discharge dates in Dec 2026, so Jan dates resolve to 2027
- Clock times (8 AM, 2 PM, 9pm, midnight) and abbreviations (BID, TID, QHS, q8h, "daily with breakfast")
- PRN medicines, tapers (lorazepam h08; rivaroxaban dose step h06), insulin units + sliding scale (h05)
- Patient name in body text, caregiver names, patient home phone in header
- Warning signs with numeric thresholds (101.5 F, 3 lb/day, blood sugar under 70, HR over 110, 8 hours without urine)
- One contradictory instruction: h07 senna "QHS" in the med list vs "every morning" in the bowel section
- Caregiver name split by a line break in h04 ("Daniel" / "Ruiz"); gold lists "Daniel"

## Gold conventions

- `times_of_day` slots: before 11:00 morning, 11:00-15:00 noon, 15:00-20:00 evening,
  after 20:00 or bedtime/QHS/at night = bedtime; midnight = bedtime; BID without clock
  time = morning+evening; TID = morning+noon+evening; "daily" with no time = [].
- PRN, stopped and held medicines use `[]`.
- A dose change across time for one drug is split into two entries when the papers
  give two separate prescriptions (rivaroxaban 15 mg / 20 mg), and kept as one entry
  for a taper of one prescription (lorazepam).
- `dose` is "" when the papers do not state a dose (e.g. a stopped OTC product).
- Missing years are inferred from the discharge date (Dec 2026 -> Dec = 2026, Jan = 2027).
