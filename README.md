# Homeward

**Hospital discharge papers, made into a plan you can follow, where every line is checked against the papers' own words.**

Live demo: **https://homeward-care.pages.dev** (no sign-up; tap one of the three example patients)

Homeward reads the discharge instructions a patient gets when they leave the hospital (pasted text or a photo) and turns them into:

- a **Today** schedule: which medicine to take in the morning, midday, evening and at bedtime, with tick-off circles
- **Medicines** grouped as New / Changed / Stop / Keep taking, in plain words
- **Warning signs** split into "call 911 now" and "call your care team", with one-tap call buttons
- **Appointments** with dates, phones and a calendar file (`.ics`) with reminders
- **Do and don't** (activity, diet, wound care)
- **Check yourself**: a teach-back quiz. The patient explains the plan in their own words (typed or spoken), and the AI checks the answer against the papers and lists what to ask the nurse before leaving
- **Ask**: questions answered only from the papers, with the exact line shown, or "your papers don't say"
- a printable fridge sheet, read-aloud, a family share link, and translation into 10 languages

Every item has a **"See in my papers"** link that highlights the exact sentence it came from.

## Why

- At discharge from a New York teaching hospital, only **27.9%** of 43 patients could list all their medications and **41.9%** could state their diagnosis (Makaryus & Friedman, *Mayo Clinic Proceedings*, 2005; PMID 16092576).
- **19.6%** of 11.9 million Medicare patients discharged from hospital were back within 30 days (Jencks, Williams & Coleman, *NEJM*, 2009; PMID 19339721).
- "Teach-back", where patients explain instructions in their own words, is a standard health-literacy practice recommended by AHRQ ([Health Literacy Universal Precautions Toolkit, Tool 5](https://www.ahrq.gov/health-literacy/improve/precautions/tool5.html)), but a nurse rarely has time to do it for every item.

General chatbots can summarize discharge papers, but a summary that silently changes a dose or invents a warning sign is worse than no summary. Homeward's main idea is that **the AI is never trusted on its own**.

## How it works: "no quote, no claim"

```
photo ──► Tesseract.js OCR (in the browser, photo never uploaded) ──► patient checks the text
text  ──► redaction in the browser (name, DOB, MRN, address → [hidden])
      ──► /api/extract: LLM returns JSON; every item must carry a verbatim quote
      ──► verifier (plain code, no AI) ──► plan shown to the patient
                                       └─► failed items: hidden, listed with the reason
```

The verifier (`app/public/verify.js`, about 200 lines, shared by the browser, the API and the evaluation) checks each item:

1. the quote really occurs in the papers (after normalizing spaces, quotes and dashes; a 90% word-overlap fallback tolerates OCR noise and is reported as such),
2. for medicines, the drug name and **every dose number** appear in the quoted line's list item (the item is grown to the bullet it belongs to, never into a neighbouring drug),
3. for appointments, the **date** is written there in some common form (12/17, Dec 17, 2026-12-17...),
4. any phone number exists in the papers,
5. if the same sentence appears several times (e.g. "1 tab PO daily" under three drugs), the occurrence whose surroundings pass the checks is used, so the highlight lands on the right drug.

Items that fail are never shown as facts. The summary bar says how many items passed, and a sheet lists the dropped ones and why.

The **Ask** answers follow the same rule: an answer that claims to come from the papers must carry a quote that is found in the papers, or it is downgraded to "I could not find this in your papers, so I won't guess."

## AI used

| Part | Model / tech | Role |
| --- | --- | --- |
| Extraction, teach-back grading, Ask, translation | Google **Gemini 3.5 Flash-Lite** via the Gemini API (fallbacks: Gemini 3.1 Flash-Lite, Gemma 4 26B, then Cloudflare Workers AI `gpt-oss-120b`) | structured JSON extraction with quotes; grading free-text answers against quoted facts |
| OCR | **Tesseract.js 5** (WebAssembly, runs on the device) | photo to text without uploading the photo |
| Voice answers, read-aloud | Web Speech API (browser) | speak answers in the quiz; read a tab aloud |
| Verification | none (deterministic JavaScript) | the safety layer |

Server: Cloudflare Pages Functions (`app/functions/`). The API key lives only in a Cloudflare secret. The only stored data is a 24-hour cache of the model output keyed by a SHA-256 hash of the (already redacted) text, so repeated runs are instant; there is no database and no account.

## Evaluation

`eval/` holds 11 synthetic discharge papers (fictional patients, 6,602 words in total: heart failure, appendectomy, child asthma, new insulin, COPD steroid taper, hip replacement with enoxaparin, pneumonia, atrial fibrillation, kidney stone, C-section, stroke/TIA) with hand-written gold labels. They vary in layout: tables, dense prose, abbreviations (BID, PRN, q6h), a weight-based child dose, a taper schedule.

Results with the deployed pipeline (`node eval/tools/collect.mjs && node eval/tools/score.mjs`):

| Measure | Result |
| --- | --- |
| Medicines found (recall / precision), 69 gold | 100% / 100% |
| New / changed / stop / continue status correct | 100% |
| Dose matches gold | 100% |
| Follow-up appointments found, 32 gold | 96.9% (dates 100%) |
| Warning signs extracted vs gold count | 911: 58 of 59, call: 57 of 57 |

**Stress test of the verifier**: errors were injected into the model's own correct items, and the verifier had to catch them.

| Injected error | Caught |
| --- | --- |
| a dose number changed | 68 / 68 |
| the drug name swapped on a real line | 69 / 69 |
| an appointment date moved 3 days | 29 / 29 |
| a phone digit changed | 32 / 32 |
| an invented medicine with an invented quote | 11 / 11 |
| an invented 911 warning sign | 11 / 11 |
| the quote replaced by the AI's plain rewrite | 69 / 69 dropped or still pointing at the right lines (20 rewrites were ≥90% the papers' own words) |

Honest limits of this evaluation: the notes are synthetic and written in English by the project; the verifier's context rules were developed while looking at these 11 notes; warning signs are compared by count, not meaning. The verifier proves an item is **in the papers**; it cannot prove the papers are right, or that a plain-language rewrite (the "how" sentence) kept every nuance, which is why the original line is always one tap away.

## Responsible use

- Not medical advice and not a medical device; the care team's instructions always come first (stated on the home page, the plan, the fridge sheet).
- Personal identifiers are hidden **in the browser before sending** (on by default); photos are read on the device.
- Purpose text that is *not* in the papers is labelled "general info".
- Emergency questions in Ask return "call 911 now".
- Confusing or contradictory instructions are turned into "Ask before you leave" questions instead of guesses.
- All demo patients are fictional.

## Run it yourself

```bash
git clone https://github.com/pineapplesour/homeward && cd homeward/app
npm i -g wrangler
echo 'GEMINI_KEYS="your-gemini-key[,another-key]"' > .dev.vars   # free key: https://aistudio.google.com/
npx wrangler pages dev public        # http://localhost:8788
```

Deploy: create a KV namespace, put its id in `app/wrangler.toml`, then
`npx wrangler pages secret put GEMINI_KEYS --project-name <name>` and `npx wrangler pages deploy public --project-name <name>`.

Evaluation (no dependencies), from the repo root: `node eval/tools/collect.mjs [url]`, `node eval/tools/score.mjs`. Browser end-to-end test with screenshots: `cd e2e && npm i && node e2e.mjs [url]`.

## Layout

```
app/public/      index.html, app.js (UI), verify.js (verifier), redact.js, samples/
app/functions/   _lib.js (model chain, cache, rate limit), _prompts.js, api/{extract,grade,ask,translate,health}.js
eval/            notes/, gold/, out/ (model outputs), tools/, RESULTS.json
e2e/             Playwright end-to-end test
```

Made by Hyeongbin Park, Yonsei University (Biomedical Engineering), for SLAY HACKS 2026. MIT License.
