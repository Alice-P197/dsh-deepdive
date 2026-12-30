# -*- coding: utf-8 -*-
"""voice_train.py：设置面板的「录制声纹 / 录制响指 / 设备列表」本机工具。
用法：
  python voice_train.py devices
  python voice_train.py enroll [--seconds 5] [--device -1] [--out runtime/enroll_tmp.wav]
  python voice_train.py snap   [--seconds 3] [--device -1]
输出一行 JSON；只读本机麦克风，不上传。"""
import sys, os, json, time, wave, argparse
from pathlib import Path
import numpy as np
import sounddevice as sd
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)
HERE = Path(__file__).resolve().parent; RT = Path(os.environ.get("DEEPDIVE_RUNTIME") or (HERE / "runtime")); RT.mkdir(parents=True, exist_ok=True)
SR = 16000

def pick_device(dev):
    try:
        d = int(dev)
        if d >= 0: return d
    except Exception: pass
    return None

def record(seconds, device):
    idx = pick_device(device); chunks = []; used_sr = SR
    def run(sr):
        chunks.clear()
        with sd.InputStream(samplerate=sr, channels=1, dtype="float32", blocksize=480, device=idx) as st:
            n = int(seconds * sr / 480)
            for _ in range(n):
                data, _ = st.read(480); chunks.append(data.reshape(-1).astype(np.float32).copy())
    try: run(SR)
    except Exception:
        used_sr = 48000; run(48000)
    x = np.concatenate(chunks) if chunks else np.zeros(0, dtype=np.float32)
    if used_sr != SR and len(x):
        n2 = int(len(x) * SR / used_sr); x = np.interp(np.linspace(0, len(x) - 1, n2), np.arange(len(x)), x).astype(np.float32)
    return x

def save_wav(path, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())

def cmd_devices():
    devs = sd.query_devices(); din, dout = sd.default.device
    try: din = int(din)
    except Exception: din = -1
    host = None
    try: host = devs[din].get("hostapi") if din >= 0 else None
    except Exception: pass
    inputs = []
    for i, d in enumerate(devs):
        if d.get("max_input_channels", 0) <= 0: continue
        if host is not None and d.get("hostapi") != host: continue
        inputs.append({"index": i, "name": str(d.get("name", "麦克风")).strip(), "channels": int(d.get("max_input_channels", 1)), "default": i == din})
    if not inputs:
        for i, d in enumerate(devs):
            if d.get("max_input_channels", 0) > 0: inputs.append({"index": i, "name": str(d.get("name", "麦克风")).strip(), "channels": int(d.get("max_input_channels", 1)), "default": i == din})
    out = {"ok": True, "inputs": inputs, "defaultInput": din}
    print(json.dumps(out, ensure_ascii=False)); return

def cmd_enroll(a):
    idx = pick_device(a.device); x = record(a.seconds, idx); out = Path(a.out) if a.out else (RT / "enroll_tmp.wav")
    save_wav(out, x); rms = float(np.sqrt(np.mean(np.square(x)))) if len(x) else 0.0; peak = float(np.max(np.abs(x))) if len(x) else 0.0
    ok = rms >= 0.004 and peak >= 0.02
    print(json.dumps({"ok": bool(ok), "wav": str(out), "seconds": round(len(x) / SR, 2), "rms": round(rms, 4), "peak": round(peak, 3), "error": None if ok else "没听到声音"}, ensure_ascii=False))

def analyze_snap(x):
    if len(x) < SR * 0.5: return None
    sig = x; r0s = []
    H = []
    for i in range(0, len(sig) - 160 + 1, 160):
        s = sig[i:i + 160]; r = float(np.sqrt(np.mean(np.square(s)))) if len(s) else 0.0; pk = float(np.max(np.abs(s))) if len(s) else 0.0; df = np.diff(s); rr = float(np.sqrt(np.mean(np.square(df)))) / (r + 1e-9) if len(s) > 1 else 0.0
        r0s.append(r); H.append((r, pk, rr))
        if len(H) >= 5:
            r0, p0, q0 = H[-4]; rp = H[-5][0]; r1 = H[-3][0]; r2 = H[-2][0]; r3 = H[-1][0]
            if p0 >= 0.06 and r0 >= 0.015 and p0 / max(r0, 1e-6) >= 2.0 and q0 >= 0.55 and rp < r0 * 0.35 and r1 < r0 * 0.5 and r2 < r0 * 0.35 and r3 < r0 * 0.35:
                cand = {"peak": p0, "rms": r0, "crest": p0 / max(r0, 1e-6), "q": q0, "at": round(i / SR, 2)}
                if not hasattr(analyze_snap, "_best") or cand["peak"] > analyze_snap._best["peak"]: analyze_snap._best = cand
    best = getattr(analyze_snap, "_best", None)
    if hasattr(analyze_snap, "_best"): del analyze_snap._best
    floor = float(np.median(r0s)) if r0s else 0.008
    if best is None: return {"ok": False, "error": "没听清响指", "floor": round(floor, 4)}
    prof = {"samplePeak": round(best["peak"], 3), "sampleRms": round(best["rms"], 4), "sampleCrest": round(best["crest"], 2), "sampleQ": round(best["q"], 3),
            "minPeak": round(max(0.08, best["peak"] * 0.42), 3), "minRms": round(max(0.02, best["rms"] * 0.42), 4),
            "minCrest": round(min(3.0, max(2.0, best["crest"] * 0.62)), 2), "minQ": round(min(0.85, max(0.6, best["q"] * 0.88)), 2),
            "floor": round(floor, 4), "updated": time.strftime("%Y-%m-%d %H:%M:%S")}
    return {"ok": True, "profile": prof, "at": best["at"]}

def cmd_snap(a):
    idx = pick_device(a.device); x = record(a.seconds, idx); save_wav(RT / "snap_sample.wav", x)
    res = analyze_snap(x); rms = float(np.sqrt(np.mean(np.square(x)))) if len(x) else 0.0
    if res and res.get("ok"):
        try: (RT / "snap_profile.json").write_text(json.dumps(res["profile"], ensure_ascii=False), encoding="utf-8")
        except Exception as e: res = {"ok": False, "error": "保存失败 " + repr(e)}
    if not res: res = {"ok": False, "error": "录音太短"}
    res["rms"] = round(rms, 4)
    print(json.dumps(res, ensure_ascii=False))

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("devices")
    pe = sub.add_parser("enroll"); pe.add_argument("--seconds", type=float, default=5.0); pe.add_argument("--device", default="-1"); pe.add_argument("--out", default="")
    ps = sub.add_parser("snap"); ps.add_argument("--seconds", type=float, default=3.0); ps.add_argument("--device", default="-1")
    a = ap.parse_args()
    try:
        if a.cmd == "devices": cmd_devices()
        elif a.cmd == "enroll": cmd_enroll(a)
        elif a.cmd == "snap": cmd_snap(a)
        else: print(json.dumps({"ok": False, "error": "unknown cmd"}))
    except Exception as e:
        print(json.dumps({"ok": False, "error": repr(e)[:200]}, ensure_ascii=False))
