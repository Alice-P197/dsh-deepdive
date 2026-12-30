# -*- coding: utf-8 -*-
"""Voice out: text -> edge-tts mp3 -> wav -> speakers (synchronous). Mutes ear ONLY while actually playing."""
import sys, os, time, subprocess, asyncio, uuid, shutil
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
import winsound
ROOT = Path(__file__).resolve().parent
RT = Path(os.environ.get("DEEPDIVE_RUNTIME") or (ROOT / "runtime"))
FLAG = RT / "mute.flag"; SPOKEN = RT / "spoken"; SPOKEN.mkdir(parents=True, exist_ok=True)
FF = os.environ.get("COMPANION_FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"
VOICE = "zh-CN-XiaoyiNeural"; VOL = "0.30"
async def synth(text, out, voice, rate):
    import edge_tts
    for i in range(2):
        try:
            await edge_tts.Communicate(text, voice, rate=rate).save(str(out)); return True
        except Exception as e:
            print("[tts retry]", repr(e), flush=True)
    return False
def sapi(text):
    import win32com.client
    v = win32com.client.Dispatch("SAPI.SpVoice")
    for tok in v.GetVoices():
        if "Huihui" in tok.GetDescription(): v.Voice = tok; break
    v.Rate = 1; v.Speak(text)
def main():
    global VOL
    text = sys.stdin.buffer.read().decode("utf-8", "replace").strip() if "--stdin" in sys.argv else " ".join(a for a in sys.argv[1:] if not a.startswith("--"))
    rate = "+10%"; voice = VOICE
    for a in sys.argv[1:]:
        if a.startswith("--rate="): rate = a.split("=",1)[1]
        if a.startswith("--voice="): voice = a.split("=",1)[1]
        if a.startswith("--vol="): VOL = a.split("=",1)[1]
    if not text: return
    tag = uuid.uuid4().hex[:8]; mp3 = SPOKEN / f"say-{tag}.mp3"; wav = SPOKEN / f"say-{tag}.wav"
    ok = asyncio.run(synth(text, mp3, voice, rate))
    if ok and mp3.exists() and mp3.stat().st_size > 800:
        r = subprocess.run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", str(mp3), "-acodec", "pcm_s16le", "-ar", "24000", "-ac", "1", "-af", f"volume={VOL}", str(wav)], capture_output=True, text=True)
        ok = r.returncode == 0 and wav.exists()
    else: ok = False
    FLAG.write_text("1", encoding="utf-8")
    try:
        if ok:
            winsound.PlaySound(str(wav), winsound.SND_FILENAME); print("SAY_OK", flush=True)
        else:
            print("[fallback sapi]", flush=True); sapi(text)
    finally:
        try: FLAG.unlink()
        except FileNotFoundError: pass
main()



