# Discharge Instructions Evaluation Set

A small synthetic evaluation set for an AI app that turns hospital discharge
papers ("After Visit Summary / Discharge Instructions") into a patient plan.

- **Synthetic.** Every note was written from scratch for evaluation. None of it
  comes from real medical records.
- **Fictional people.** All patients, clinicians, hospitals, MRNs, and phone
  numbers (555- numbers) are made up. Any resemblance to real people is
  coincidental.
- **Not medical advice.** Doses follow standard adult/pediatric references so the
  notes look plausible, but the set must not be used for clinical decisions.
- **License: CC0 1.0 (public domain dedication).** Use, modify, and redistribute
  freely, no attribution required.

## Layout

```
eval/
  notes/NN-slug.txt   discharge instructions as plain English text
  gold/NN-slug.json   ground truth a careful nurse would extract
```

Notes 01-03 are the public demo samples and are the cleanest and best formatted.
The rest vary in length (about 430-710 words), style, and messiness:
abbreviations (BID, PRN, q6h, PO), a table layout, dense paragraph prose, a
caregiver-facing pediatric note with weight-based dosing, a note with both a
stopped medicine and a changed dose, and a note with handouts that look like
they conflict but are resolved in the text. Follow-up dates fall in Dec 2026 -
Jan 2027.

| # | File | Condition | Style notes |
|---|------|-----------|-------------|
| 01 | `01-heart-failure` | Heart failure exacerbation | Demo. Clean sections; NEW/CHANGED/CONTINUE/STOP, furosemide dose changed, 2 meds stopped |
| 02 | `02-appendectomy` | Laparoscopic appendectomy | Demo. Clean; PRN pain regimen, wound care |
| 03 | `03-pediatric-asthma` | Pediatric asthma exacerbation (age 5) | Demo. Caregiver-facing, weight-based dosing (18 kg), albuterol schedule changed |
| 04 | `04-new-diabetes-insulin` | New type 2 diabetes on insulin | Abbreviation-heavy (PO, BID, PRN, BG); glucose tabs PRN |
| 05 | `05-copd-steroid-taper` | COPD exacerbation | Terse and messy; prednisone taper written by day and date; inhaler swap (STOP) |
| 06 | `06-hip-replacement-anticoag` | Total hip replacement | ASCII table layout; enoxaparin to 12/16 then switch to aspirin |
| 07 | `07-pneumonia-antibiotics` | Community-acquired pneumonia | Dense paragraph prose; two-antibiotic course |
| 08 | `08-afib-apixaban` | New atrial fibrillation | Apixaban started, metoprolol dose changed, aspirin stopped |
| 09 | `09-kidney-stone` | Kidney stone | Conflicting-looking but resolvable handout instructions (tamsulosin timing, acetaminophen + Percocet, NSAIDs before surgery) |
| 10 | `10-cesarean-postpartum` | Repeat C-section, postpartum | Clean; labetalol stopped; baby's pediatrician visit included |
| 11 | `11-stroke-tia` | Minor stroke / TIA | Abbreviation-heavy; 21-day aspirin + clopidogrel, then clopidogrel alone; statin switch |

## Gold format

```json
{
  "medications": [
    {"name": "furosemide", "dose": "40 mg", "frequency": "twice daily",
     "times": ["08:00", "14:00"], "status": "new|changed|continue|stop", "prn": false}
  ],
  "followups": [{"with": "cardiology", "date": "2026-12-10"}],
  "warning_911": ["short phrase"],
  "warning_call": ["short phrase"],
  "activity_diet_count": 6
}
```

Conventions:

- `name` is the lowercase generic name. Combination products use `/` or `-` as
  commonly written (e.g. `budesonide/formoterol`, `amoxicillin-clavulanate`).
- `dose` and `frequency` are copied from the note in plain words. `dose` is an
  empty string when the note does not state one (only 07's stopped DayQuil).
  For a changed medicine they describe the new regimen; for a stopped medicine
  they describe the old one.
- `times` lists 24-hour clock times only when the note gives explicit clock
  times. Meal-anchored instructions ("with breakfast") stay in `frequency` and
  `times` is `[]`. The one exception is 09 tamsulosin, where the note itself
  resolves "after supper" to about 7:00 PM.
- `prn` is true for as-needed medicines. A scheduled course that later turns
  as-needed (03 albuterol) is `prn: false`.
- A taper (05 prednisone) is one entry with the full schedule in `frequency`.
- `date` is ISO `YYYY-MM-DD`, or `null` when the note says "call to schedule"
  without a date.
- `warning_911` and `warning_call` are short paraphrases of each bullet or
  clause under the "Call 911 / ER" and "Call your doctor" sections. Score them
  by meaning, not exact string.
- `activity_diet_count` is the number of separate instruction bullets under the
  Activity and Diet headings (or, in 07, separate sentences in the activity and
  diet paragraph). Wound care, daily weights, and blood sugar checks under their
  own headings are not counted.
