# Held-out set: first run (before any change made after looking at it)

Run on 2026-12-05 with verifier v2 and the deployed prompt, the first time these 8 notes were processed.
These are the honest "unseen" numbers. Bugs found in this run were then fixed (see the repo history);
`RESULTS.json` in this folder is the run after those fixes, so it is no longer a pure held-out score.

- Items: 204 of 205 passed the verifier (1 wrongly dropped: a taper line "0.25 mg" read as a numbered list "0.")
- Medicines: recall 98.3%, precision 100%, status correct 93.2%
- Today schedule (60 medicines): 18 shown at the gold time, 1 shown at a different time (8-9 PM evening vs bedtime), the rest kept off the schedule because the papers give no time or the checker could not confirm it
- Stress test catch rates: OLD dose of a changed medicine 1/3, another medicine's dose 46/49, a number not in the papers 51/51,
  status flipped 55/59, times moved 27/31, extra daily dose 20/21, threshold number changed 17/18, invented warning line 8/8,
  date shifted 19/19, time/day number as dose 18/18, phone changed 2/2, wrong drug name 59/59
- Personal names hidden by the browser redaction: 18 of 33 (the redaction was then rewritten; after: 33 of 33)
