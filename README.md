# Homeward

**Hospital discharge papers, made into a plan you can follow. Every item links to the exact line it came from, and plain code checks names, doses, dates, phones, status and times against that line.**

Live demo: **https://homeward-care.pages.dev** (no sign-up; tap one of the four example patients, "A medicine on hold" shows the safety checks)

Homeward reads the discharge instructions a patient gets when they leave the hospital (pasted text or a photo) and turns them into:

- a **Today** schedule: which medicine to take in the morning, midday, evening and at bedtime, with tick-off circles
- **Medicines** grouped as New / Changed / On hold / Stop / Keep taking, in plain words
- **Warning signs** split into "call 911 now" and "call your care team", with one-tap call buttons
- **Appointments** with dates, phones and a calendar file (`.ics`) with reminders
- **Do and don't** (activity, diet, wound care)
- **Check yourself**: a teach-back quiz. The patient explains the plan in their own words (typed or spoken), and the AI checks the answer against the papers and lists what to ask the nurse before leaving
- **Ask**: answers that must come with a line from the papers (shown under the answer), or "your papers don't say"
- a printable fridge sheet, read-aloud, larger text, a family share link, and translation into 10 languages; medical shorthand left in the plain wording (QHS, BID, PO, PRN, PCP...) is spelled out by code, word for word, so no number changes

Every item has a **"See in my papers"** link that highlights the exact sentence it came from.

## Why

- At discharge from a New York teaching hospital, only **27.9%** of 43 patients could list all their medications and **41.9%** could state their diagnosis (Makaryus & Friedman, *Mayo Clinic Proceedings*, 2005; PMID 16092576).
- **19.6%** of 11.9 million Medicare patients discharged from hospital were back within 30 days (Jencks, Williams & Coleman, *NEJM*, 2009; PMID 19339721).
- "Teach-back", where patients explain instructions in their own words, is a standard health-literacy practice recommended by AHRQ ([Health Literacy Universal Precautions Toolkit, Tool 5](https://www.ahrq.gov/health-literacy/improve/precautions/tool5.html)), but a nurse rarely has time to do it for every item.

General chatbots can summarize discharge papers, but a summary that silently changes a dose or invents a warning sign is worse than no summary. Homeward's main idea is that **the AI is never trusted on its own**.

## How it works: "no quote, no claim"

```
photo ──► Tesseract.js OCR (in the browser, photo never uploaded) ──► patient checks the text
text  ──► redaction in the browser (names, DOB, record numbers, address, personal phone → [hidden]/[name])
      ──► /api/extract: LLM returns JSON; every item must carry a verbatim quote
      ──► verifier (plain code, no AI) ──► plan shown to the patient
                                       ├─► failed items: hidden, listed with the reason
                                       └─► doubtful items: shown with a warning, kept off the schedule
```

The verifier (`app/public/verify.js`, shared by the browser, the API and the evaluation) looks at the quote and the **list item it belongs to** (grown to the bullet, table row or sentence, never into a neighbouring drug). It then applies two kinds of checks.

**Hard checks** (fail = the item is not shown):
1. the quote really occurs in the papers (after normalizing spaces, quotes and dashes; a 90% word-overlap fallback tolerates OCR noise, but never a different number),
2. the drug name is in the item, and the **dose strength with its unit** (mg, mcg, units, mL...) is written for this drug. Lines and parts that describe the old regimen (`OLD: 20 mg daily`) are ignored, product strengths (`100 units/mL`, `15 mg per 5 mL`) are not accepted as doses, and in a prose paragraph only the quoted sentence and its neighbours count,
3. every number in the plain-language wording the patient reads (`how_plain`, `sign_plain`...) is in the item, and for warning signs, as many times as in the papers, so "3 lb in a day or 5 lb in a week" cannot become "5 lb ... 5 lb",
4. appointment dates are written there in some form (12/17, Dec 17, 2026-12-17...), and phone numbers exist in the papers. If the papers never give the **year** (and are not from late the year before, as with a December discharge and a January visit), the AI had to guess it: the date is shown without a year, kept out of the calendar file, and turned into an "Ask for the full date" question.

**Soft checks** (fail = shown with a warning, not placed on the Today schedule, and turned into an "Ask before you leave" question):
5. **status**: the status the papers declare for the item (`NEW metformin`, `[STOPPED] Aspirin`, a status column in a table, or the section header such as `CHANGED - Take these differently`) must match the AI's status; in prose, the status word must be in the quoted sentence or next to it. If the papers say **hold** ("do not take until seen by your doctor"), the medicine is shown as *on hold*, whatever the AI said. A rule for single doses ("hold dose if heart rate under 55") is not "on hold": it is shown word for word under the medicine, and if the AI called such a medicine "hold" while the papers state another status (e.g. a `CHANGED` table column), the papers' status is used, because taking a medicine off the plan is the dangerous direction,
6. **times of day**: the AI's morning / midday / evening / bedtime must match the clock times (8 AM, 9 PM, noon, midnight) or the words (breakfast, QHS, BID, TID...) in the item. A medicine whose papers say "once daily" but no time is listed under "Your papers don't say what time" instead of being given a guessed time,
7. an **amount** the papers don't write (the AI adding "1 tablet" when the papers say "take 40 mg" of 20 mg tablets) is removed from the displayed dose and marked.

A list item ends at a blank line, the next bullet, or a heading line such as `HOLD:` or `STOP - do not take these anymore:`, so a neighbouring drug's status or dose never counts. If the same sentence appears several times (e.g. "1 tab PO daily" under three drugs), the occurrence whose surroundings pass is used, so the highlight lands on the right drug. The **Ask** answers follow the same rule: an answer that claims to come from the papers must carry a quote that is found in the papers, and every number in the answer must be in those lines (otherwise only the lines are shown); the checker does not verify that the answer's wording means the same as the line. Otherwise it is downgraded to "I could not find this in your papers, so I won't guess." **Translations** keep a sentence only if it contains exactly the same numbers as the English one; otherwise that line stays in English. A **shared link** is re-verified on the receiving device.

## AI used

| Part | Model / tech | Role |
| --- | --- | --- |
| Extraction, teach-back grading, Ask, translation | Google **Gemini 3.5 Flash-Lite** via the Gemini API (fallbacks: Gemini 3.1 Flash-Lite, Gemma 4 26B, then Cloudflare Workers AI `gpt-oss-120b`) | structured JSON extraction with quotes; grading free-text answers against quoted facts |
| OCR | **Tesseract.js 5** (WebAssembly, loaded from the jsDelivr CDN, runs on the device) | photo to text without uploading the photo |
| Voice answers, read-aloud | Web Speech API (browser) | speak answers in the quiz; read a tab aloud |
| Verification, redaction | none (deterministic JavaScript) | the safety layer |

Server: Cloudflare Pages Functions (`app/functions/`). The API key lives only in a Cloudflare secret. The only stored data is a 24-hour cache of the model output keyed by a SHA-256 hash of the (already redacted) text, so repeated runs are instant; there is no database and no account.

## Evaluation

Two sets of synthetic discharge papers (fictional patients, gold labels written by hand):

- `eval/notes/` (11 papers, development set): heart failure, appendectomy, child asthma, new insulin, COPD steroid taper, hip replacement with enoxaparin, pneumonia, atrial fibrillation, kidney stone, C-section, stroke/TIA. Tables, dense prose, abbreviations, a weight-based child dose.
- `eval/heldout/` (8 papers, written separately to be hard): medicines on HOLD, OLD vs NEW dose lines, dates without a year, clock times and BID/TID/QHS/q8h, sliding-scale insulin, a rivaroxaban starter pack, portal tables, the patient's and family's names inside the text, numeric thresholds, a contradictory instruction. **Their first, unseen run is recorded in [`eval/heldout/FIRST_RUN.md`](eval/heldout/FIRST_RUN.md)**; bugs it exposed were then fixed, so the numbers below for this set are after those fixes.

Model outputs: 16 of the 19 saved outputs come from Gemini 3.5 Flash-Lite and 3 from the first fallback, Gemini 3.1 Flash-Lite (the `model` field of each `out/*.json`). The demo example "A medicine on hold" is held-out paper h01, so the demo is not an unseen case.

Reproduce: `node eval/tools/collect.mjs [url] [notesDir] [outDir]` then `node eval/tools/score.mjs [notesDir] [goldDir] [outDir] [results.json]`.

| Measure | Dev (11) | Held-out (8) |
| --- | --- | --- |
| Medicines found / precision | 69 of 69 / 100% | 60 of 60 / 100% |
| Status (new, changed, stop, continue, hold) matches gold | 100% | 93.3% (most mismatches are flagged "status unclear" on screen) |
| Dose matches gold (all gold numbers present) | 100% | 89.5% (misses: amount such as "1 capsule" not given) |
| Appointments found / dates right | 30 of 32 / 100% | 19 of 19 / 100% |
| Medicines with a time in the papers that Today shows at the gold time (`today_schedule.with_a_time_in_the_papers`) | - | 22 of 27 (1 shown at evening instead of bedtime for 9 PM, 4 kept off the schedule as "check the time") |
| Items that passed the verifier (none wrongly hidden that I found) | 300 of 300 | 195 of 195 |
| Warning signs shown (`warnings.call_911_signs_shown`, `call_team_signs_shown`; a gold sign counts when a shown item quotes 60%+ of its words) | 911: 58 of 59, care team: 56 of 57 | 911: 34 of 35, care team: 40 of 40 |

**Stress test of the verifier** (both sets, 19 papers): realistic errors injected into the model's own correct items. "Caught" means the error never reaches the patient as a fact: the item is hidden, or kept off the schedule with a warning.

| Injected error | Caught |
| --- | --- |
| dose replaced by the OLD dose of a changed medicine | 5 / 5 |
| dose replaced by another medicine's dose in the same papers | 109 / 115 |
| dose replaced by a clock-time or day number from the same item | 53 / 55 |
| dose replaced by a number not in the papers | 119 / 121 |
| drug name swapped on a real line | 129 / 129 |
| status flipped (stop → keep taking, new → continue...) | 122 / 129 |
| times of day moved one slot (morning → midday...) | 67 / 71 |
| an extra daily dose added | 49 / 50 |
| warning-sign threshold changed in the plain wording ("3 lb" → "5 lb") | 47 / 47 |
| invented warning sign (a real warning line with its number changed) | 19 / 19 |
| appointment date moved 3 days | 48 / 48 |
| phone digit changed | 35 / 35 |

The misses are listed in `eval/RESULTS.json` → `stress_misses`. Typical ones: a dose number that is also legitimately in the item (e.g. "two 500 mg tablets"), a status flip inside a prose paragraph that mentions several statuses, and 8-9 PM read as either evening or bedtime.

**Redaction** (browser, before sending): 33 of 33 personal names in the held-out papers hidden after the redactor was rewritten using those papers (so not an unseen score; first run 18 of 33), including names inside sentences ("Mr. Okafor should weigh himself", "so Lucia can rest"); doctors' names are kept on purpose. First version: 18 of 33 (see FIRST_RUN.md).

Honest limits: the verifier is rule-based and was tuned on these 19 papers, so a layout it has not seen can still make it mark a medicine wrongly (an outside review found `CHANGED: drug` lines without blank lines between them; fixed, with a test). The injected errors come from my own scripts, so the catch rates show what the checker can detect, not real-world error rates; all papers are synthetic, English, and written for this project; the dev set was used to build the checker; warning signs are compared by count, not meaning; no real patients or nurses have used it yet. The verifier proves an item is **in the papers**; it cannot prove the papers are right, or that a plain-language sentence kept every nuance, which is why the original line is always one tap away.

## Responsible use

- Not medical advice and not a medical device; the care team's instructions always come first (stated on the home page, the plan, the fridge sheet).
- Personal identifiers are hidden **in the browser before sending** (on by default); photos are read on the device; the server stores no papers, only a 24-hour hashed cache of the model output (if redaction is turned off, that output may contain names).
- A medicine the checker cannot confirm is named on the plan ("Homeward could not check ..."), not dropped silently.
- Purpose text that is *not* in the papers is labelled "general info".
- Emergency questions in Ask return "call 911 now".
- Hold, unclear status or unclear times become "Ask before you leave" questions instead of guesses.
- All demo patients are fictional.

## Run it yourself

```bash
git clone https://github.com/pineapplesour/homeward && cd homeward/app
npm i -g wrangler
echo 'GEMINI_KEYS="your-gemini-key"' > .dev.vars   # free key: https://aistudio.google.com/ (one key is enough; a comma-separated list is tried in turn when one is busy)
npx wrangler pages dev public        # http://localhost:8788
```

Deploy: create a KV namespace, put its id in `app/wrangler.toml`, then
`npx wrangler pages secret put GEMINI_KEYS --project-name <name>` and `npx wrangler pages deploy public --project-name <name>`.

Unit tests of the verifier (26 cases, including `CHANGED: drug` lines with no blank lines between them: old-dose lines, hold and conditional hold, "0.25 mg" vs a numbered list, product strengths, repeated sentences, thresholds, dates and years, phones, shorthand), from the repo root: `node --test test/verify.test.mjs`.

Evaluation (no dependencies), from the repo root: `node eval/tools/collect.mjs [url]`, `node eval/tools/score.mjs` (add `eval/heldout/notes eval/heldout/gold eval/heldout/out eval/heldout/RESULTS.json` for the held-out set). Browser end-to-end test with screenshots: `cd e2e && npm i && npx playwright install chromium && node e2e.mjs [url]` (or set `CHROMIUM_PATH` to an existing Chromium).

## Layout

```
app/public/      index.html, app.js (UI), verify.js (verifier), redact.js, samples/
app/functions/   _lib.js (model chain, cache, rate limit), _prompts.js, api/{extract,grade,ask,translate,health}.js
eval/            notes/, gold/, out/ (model outputs), tools/, RESULTS.json
test/            unit tests of the verifier (node:test)
video/           scripts that made the demo video (Gemini TTS, screencast recorder, ffmpeg composer)
e2e/             Playwright end-to-end test
```

Made by Hyeongbin Park, Yonsei University (Biomedical Engineering), for SLAY HACKS 2026. MIT License.
