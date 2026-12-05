# Generates narration wavs (Gemini TTS) for each line in lines.json -> wav/NN.wav, durations.json
import json, os, base64, urllib.request, subprocess, sys, time, random
keys = os.environ["GEMINI_KEYS"].split(",")  # one or more Gemini API keys, comma-separated
import re
def words(x): return re.findall(r"[a-z]+", x.lower().replace("911", "nine one one"))
def asr_ok(path, text):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", path, "-ac", "1", "-ar", "16000", "-b:a", "32k", "/tmp/_a.mp3"], check=True)
    a = base64.b64encode(open("/tmp/_a.mp3", "rb").read()).decode()
    for _ in range(4):
        try:
            body = {"contents": [{"parts": [{"inline_data": {"mime_type": "audio/mpeg", "data": a}}, {"text": "Transcribe this audio verbatim, spelling numbers as words. Output only the transcript."}]}]}
            r = urllib.request.urlopen(urllib.request.Request("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent", data=json.dumps(body).encode(), headers={"content-type": "application/json", "x-goog-api-key": random.choice(keys)}), timeout=120)
            tr = json.load(r)["candidates"][0]["content"]["parts"][0]["text"]; break
        except Exception as e: print("asr retry", e); time.sleep(3)
    else: return True
    w, g = words(tr), words(text)
    extra = len(w) - len(g); miss = len(set(g) - set(w))
    print("  asr", len(g), len(w), "missing", sorted(set(g) - set(w))[:8])
    return abs(extra) <= max(3, len(g) // 12) and miss <= 3
lines = json.load(open("lines.json")); os.makedirs("wav", exist_ok=True)
only = set(map(int, sys.argv[1:]))
style = ""
for i, t in enumerate(lines):
    out = f"wav/{i:02d}.wav"
    if os.path.exists(out) and i not in only: continue
    for attempt in range(6):
        k = random.choice(keys)
        body = {"contents": [{"parts": [{"text": style + t}]}], "generationConfig": {"responseModalities": ["AUDIO"], "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": "Charon"}}}}}
        req = urllib.request.Request(f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent", data=json.dumps(body).encode(), headers={"content-type": "application/json", "x-goog-api-key": k})
        try:
            d = json.load(urllib.request.urlopen(req, timeout=120))
            p = d["candidates"][0]["content"]["parts"][0]["inlineData"]
            raw = base64.b64decode(p["data"]); open("/tmp/_t", "wb").write(raw)
            fmt = [] if "wav" in p["mimeType"] else ["-f", "s16le", "-ar", "24000", "-ac", "1"]
            subprocess.run(["ffmpeg", "-v", "error", "-y", *fmt, "-i", "/tmp/_t", "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,loudnorm=I=-16:TP=-1.5", "-ar", "48000", "-ac", "1", out], check=True)
            if not asr_ok(out, t): print(i, "asr mismatch, retry"); os.remove(out); continue
            break
        except Exception as e:
            print(i, "retry", e); time.sleep(3)
durs = []
for i in range(len(lines)):
    d = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f"wav/{i:02d}.wav"], capture_output=True, text=True).stdout)
    durs.append(round(d, 2))
json.dump(durs, open("durations.json", "w")); print(durs, sum(durs))
