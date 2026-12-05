import json, re, subprocess, os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
fr = json.load(open("rec/frames.json")); marks = json.load(open("rec/marks.json"))
lines = json.load(open("lines.json")); dur = json.load(open("durations.json"))
end = marks[-1]
with open("rec/list.txt", "w") as f:
    for i, (p, t) in enumerate(fr):
        nt = fr[i+1][1] if i+1 < len(fr) else end
        f.write(f"file '{p}'\nduration {max(nt - t, 0.001):.4f}\n")
    f.write(f"file '{fr[-1][0]}'\n")
# captions: split each line into chunks of <= ~11 words at sentence/comma boundaries, timed by characters
def chunks(s):
    parts = re.split(r'(?<=[.?!:,])\s+', s); out = []; cur = ""
    for p in parts:
        if cur and len((cur + " " + p).split()) > 11: out.append(cur); cur = p
        else: cur = (cur + " " + p).strip()
    if cur: out.append(cur)
    res = []
    for c in out:
        w = c.split()
        while len(w) > 14: res.append(" ".join(w[:9])); w = w[9:]
        res.append(" ".join(w))
    return res
def ts(x):
    h = int(x // 3600); m = int(x % 3600 // 60); s = x % 60
    return f"{h:02}:{m:02}:{s:06.3f}".replace(".", ",")
srt = []; n = 1
for i, s in enumerate(lines):
    s = s["text"] if isinstance(s, dict) else s
    for a, b in [("twenty-eight percent", "28%"), ("nine one one", "911"), ("forty milligrams", "40 mg"), ("are twenty", "are 20 mg"), ("nineteen", "19"), ("eight hard", "8 hard"), ("fifty-nine of sixty", "59 of 60"), ("one hundred twenty-nine", "129"), ("homeward-care dot pages dot dev", "homeward-care.pages.dev"), ("ten languages", "10 languages")]:
        s = s.replace(a, b)
    cs = chunks(s); tot = sum(len(c) for c in cs); t = marks[i] + 0.15; span = dur[i] - 0.3
    for c in cs:
        d = span * len(c) / tot
        srt.append(f"{n}\n{ts(t)} --> {ts(t + d - 0.05)}\n{c}\n"); n += 1; t += d
open("rec/captions.srt", "w").write("\n".join(srt))
inputs = []; filt = []
for i in range(len(lines)):
    inputs += ["-i", f"wav/{i:02d}.wav"]
    filt.append(f"[{i+1}:a]adelay={int(marks[i]*1000+150)}:all=1[a{i}]")
filt.append("".join(f"[a{i}]" for i in range(len(lines))) + f"amix=inputs={len(lines)}:normalize=0,apad,atrim=0:{end:.3f}[aout]")
style = "FontName=Pretendard,FontSize=15,PrimaryColour=&H00FFFFFF,BackColour=&H99000000,BorderStyle=3,Outline=6,Shadow=0,MarginV=26,Bold=1"
filt.append(f"[0:v]scale=1920:1080:flags=lanczos,fps=30,format=yuv420p,subtitles=rec/captions.srt:force_style='{style}'[vout]")
cmd = ["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", "rec/list.txt"] + inputs + ["-filter_complex", ";".join(filt), "-map", "[vout]", "-map", "[aout]", "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-t", f"{end:.3f}", "-movflags", "+faststart", "homeward-demo.mp4"]
subprocess.run(cmd, check=True)
print("ok", end)
