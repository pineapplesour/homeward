# Demo video tools

How `homeward-demo.mp4` (3:00) was made. Needs Node with `playwright-core` (from `../e2e`), Python 3 and ffmpeg.

1. `lines.json`: the 11 narration lines. `GEMINI_KEYS=... python3 tts.py` makes `wav/NN.wav` with Gemini TTS and transcribes each clip back with Gemini; a clip that does not match its line is generated again.
2. `node record.mjs`: records the live site scene by scene with the Chrome DevTools screencast, timing each scene to its narration (`rec/frames.json`, `rec/marks.json`). `recslide.mjs` re-records only the evaluation slide (`slide.html`).
3. `python3 compose.py`: places each clip at its scene, burns in English captions and writes `homeward-demo.mp4`.

The narration is a synthetic voice (Gemini TTS). All patients are fictional.
