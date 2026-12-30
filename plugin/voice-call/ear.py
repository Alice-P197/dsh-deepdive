# -*- coding: utf-8 -*-
"""DeepDive 语音拾音 ear v3.3：
- VAD 切句 + partial 实时字幕 + 响指；
- v3.3：人声带通、持续背景音乐/底噪自适应门限、实时模式更短停顿/更高 partial 频率、只保留最新 partial、灵敏度 0-100 实时热更新（runtime/settings.json）。"""
import sys, os, time, wave, json
from collections import deque
from pathlib import Path
import numpy as np
import sounddevice as sd
from scipy.signal import butter, sosfilt
sys.stdout.reconfigure(encoding="utf-8", line_buffering=True)

ARGS = sys.argv[1:]
SIM = ARGS[ARGS.index("--sim") + 1] if "--sim" in ARGS else None
HERE = Path(__file__).resolve().parent
if SIM:
    RT = Path(ARGS[ARGS.index("--rt") + 1]) if "--rt" in ARGS else Path(os.environ.get("TEMP", ".")) / "rc_ear_sim"
    OUT = RT / "clips"; RT.mkdir(parents=True, exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
else:
    RT = Path(os.environ.get("DEEPDIVE_RUNTIME") or (HERE / "runtime")); OUT = RT / "clips"; OUT.mkdir(parents=True, exist_ok=True)
FLAG = RT / "mute.flag"; PAUSE = RT / "pause.flag"; SNAPP = RT / "snap_profile.json"; CALL = RT / "call.on"; WAKE = RT / "wake.on"; EVENTS = RT / "events.jsonl"; SETTINGS = RT / "settings.json"
SR = 16000; BLOCK = 480; SUB = 160; FRAME = 0.03

# ---- 可变参数（run 时从 runtime/settings.json 热更新） ----
CFG = {"sensitivity": 50.0, "musicFilter": True, "realtime": True, "enabled": True}
_cfg_m = None
def reload_cfg(force=False):
    global CFG, _cfg_m
    try: mt = SETTINGS.stat().st_mtime_ns
    except Exception: mt = None
    if not force and mt == _cfg_m: return
    _cfg_m = mt; d = dict(CFG)
    if mt is not None:
        try:
            j = json.loads(SETTINGS.read_text(encoding="utf-8"))
            d["sensitivity"] = float(max(0.0, min(100.0, float(j.get("sensitivity", 50)))))
            d["musicFilter"] = j.get("musicFilter", True) is not False
            d["realtime"] = j.get("realtime", True) is not False
            d["enabled"] = j.get("enabled", True) is not False
        except Exception: pass
    CFG = d; print("EAR_CFG", json.dumps(CFG), flush=True)
reload_cfg(True)

# ---- 麦克风带通（去掉 90Hz 以下低频轰鸣/音乐鼓点与 7.6kHz 以上嘶声，保留语音与声纹频段） ----
SOS_HP = butter(2, 90.0, btype="highpass", fs=SR, output="sos")
SOS_LP = butter(2, 7600.0, btype="lowpass", fs=SR, output="sos")
_zi_hp = np.zeros((SOS_HP.shape[0], 2), dtype=np.float32); _zi_lp = np.zeros((SOS_LP.shape[0], 2), dtype=np.float32)
_on_prev = True
def shape_mic(x, on):
    global _zi_hp, _zi_lp, _on_prev
    if not on:
        if _on_prev: _zi_hp[:] = 0; _zi_lp[:] = 0
        _on_prev = False; return x
    _on_prev = True
    y, _zi_hp = sosfilt(SOS_HP, x, zi=_zi_hp)
    y, _zi_lp = sosfilt(SOS_LP, y, zi=_zi_lp)
    return np.asarray(y, dtype=np.float32)

PRE_SEC = 0.72
HANG_CALL = 0.46          # 实时模式：更早收句；非实时 0.66
HANG_WAKE = 0.56
MAX_CALL = 12.0; MAX_WAKE = 7.0

def emit(d):
    d["ts"] = round(time.time(), 3)
    try:
        with open(EVENTS, "a", encoding="utf-8") as f: f.write(json.dumps(d, ensure_ascii=False) + "\n")
    except Exception as e: print("EVENT_ERR", repr(e), flush=True)
def rms(x): return float(np.sqrt(np.mean(np.square(x, dtype=np.float32)))) if len(x) else 0.0
def write_wav(name, buf):
    pcm = (np.clip(np.concatenate(buf), -1, 1) * 32767).astype(np.int16)
    with wave.open(str(name), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
def cleanup_partials():
    try:
        for p in OUT.glob("partial_*.wav"):
            try: p.unlink()
            except Exception: pass
    except Exception: pass

floor = 0.008; calib = []; calib_done = bool(SIM)
SNAP_PROFILE = None; _snap_mt = -1.0
amb_hist = deque(maxlen=100)   # 最近 3s 帧 RMS：25 分位估计持续背景（电视/音乐底噪）
def reload_snap():
    global SNAP_PROFILE, _snap_mt
    try:
        mt = SNAPP.stat().st_mtime
        if mt != _snap_mt:
            _snap_mt = mt; SNAP_PROFILE = json.loads(SNAPP.read_text(encoding='utf-8'))
            print('EAR_SNAP_PROFILE', json.dumps(SNAP_PROFILE), flush=True)
    except Exception: SNAP_PROFILE = None
state = "idle"; buf = []; sil = 0.0; spk = 0.0
barge_spk = 0.0; barge_pre = deque(maxlen=int(0.8 / FRAME)); barge_hist = deque(maxlen=60)
pre = deque(maxlen=int(PRE_SEC / FRAME))
H = []; last_snap = 0.0; call_active = False
part_seq = 0; part_t = 0.0; part_name = None
speech_id = 0

def feed(x, on, wake, muted, tts_muted=False):
    """喂一帧 30ms（已按 musicFilter 处理）。返回状态由闭包变量承载。"""
    global state, buf, sil, spk, floor, H, last_snap, part_seq, part_t, part_name, speech_id, calib_done, barge_spk, barge_pre, barge_hist
    if muted:
        if tts_muted:
            r = rms(x)
            barge_hist.append(r)
            base = float(np.median(barge_hist)) if barge_hist else 0.0
            thr_b = max(0.060, floor * 3.2, base * 2.4)
            if r > thr_b:
                barge_spk += FRAME; barge_pre.append(x)
                if barge_spk >= 0.24 - 1e-9:
                    barge_spk = 0.0
                    try: (RT / "barge.req").write_text(json.dumps({"at": int(time.time() * 1000)}), encoding="utf-8")
                    except Exception: pass
                    emit({"type": "barge"})
                    print("EAR_BARGE", flush=True)
                    try: FLAG.unlink()
                    except Exception: pass
                    if on or wake:
                        state = "speech"; buf = list(barge_pre); sil = 0.0; spk = 0.0
                        speech_id += 1; part_seq = 0; part_t = 0.0; part_name = None
                        cleanup_partials(); barge_pre.clear()
                        emit({"type": "speech_start", "on": bool(on), "sensitivity": float(CFG.get("sensitivity", 50.0))})
                        return
                    barge_pre.clear()
            else:
                barge_spk = 0.0; barge_pre.clear()
            return
        if state != "idle":
            state = "idle"; buf = []; sil = 0.0; spk = 0.0; pre.clear(); cleanup_partials()
        return
    if not calib_done:
        calib.append(rms(x))
        if len(calib) >= 27:
            floor = float(np.median(calib)) or 0.005; calib_done = True
            print(f"EAR_CALIB noise={floor:.4f} snap_peak>={max(0.18, floor*5.0):.3f}", flush=True)
        return
    # ---- 响指检测 ----
    subs = [x[0:SUB], x[SUB:2*SUB], x[2*SUB:3*SUB]]
    for s in subs:
        r = rms(s); pk = float(np.max(np.abs(s))) if len(s) else 0.0
        df = np.diff(s); ratio = rms(df) / (r + 1e-9) if len(s) > 1 else 0.0
        H.append((r, pk, ratio))
        if len(H) > 6: H.pop(0)
        if len(H) >= 5:
            r0, p0, q0 = H[-4]; rp = H[-5][0]; r1 = H[-3][0]; r2 = H[-2][0]; r3 = H[-1][0]
            need_peak = max(0.18, floor * 5.0); need_rms = max(0.045, floor * 1.6); need_crest = 3.0; need_q = 0.85
            if SNAP_PROFILE:
                need_peak = float(SNAP_PROFILE.get('minPeak', need_peak)); need_rms = float(SNAP_PROFILE.get('minRms', need_rms)); need_crest = float(SNAP_PROFILE.get('minCrest', need_crest)); need_q = float(SNAP_PROFILE.get('minQ', need_q))
            if (p0 >= need_peak and r0 >= need_rms and p0 / r0 >= need_crest and q0 >= need_q and rp < r0 * 0.35 and r1 < r0 * 0.5 and r2 < r0 * 0.35 and r3 < r0 * 0.35):
                now = time.time()
                if now - last_snap > 1.0:
                    last_snap = now
                    print(f"EAR_SNAP peak={p0:.3f} r={r0:.3f} ratio={q0:.2f} floor={floor:.4f}", flush=True)
                    emit({"type": "snap", "peak": round(p0, 3)})
    r = rms(x); amb_hist.append(r)
    if r < floor * 2.5: floor = floor * 0.997 + r * 0.003
    if not on and not wake:
        if state != "idle": state = "idle"; buf = []; sil = 0.0; spk = 0.0; cleanup_partials()
        pre.clear(); return
    # ---- 自适应灵敏度 / 音乐过滤门限 ----
    sens_v = float(CFG.get("sensitivity", 50.0)); sens = 0.65 + 0.85 * (sens_v / 100.0)   # 0..100 → ×0.65..×1.50
    music = bool(CFG.get("musicFilter", True)); realtime = bool(CFG.get("realtime", True))
    amb = 0.0
    if music and len(amb_hist) >= 24:
        amb = float(np.percentile(np.fromiter(amb_hist, dtype=np.float32), 25)) * 1.12
        amb = min(amb, 0.050)          # 只压持续低中电平音乐；主人贴近说话仍可越过
    dyn = max(floor, amb) if music else floor
    base_thr = max(dyn * 2.10, 0.022) if music else max(floor * 2.2, 0.022)
    thr = base_thr / sens; onset = thr * 1.06
    confirm = 0.03 if sens_v >= 78 else (0.06 if sens_v >= 32 else 0.09)
    if state == "idle":
        pre.append(x)
        if r > onset:
            spk += FRAME
            if spk >= confirm - 1e-9:
                state = "speech"; buf = list(pre); sil = 0.0; spk = 0.0; pre.clear()
                speech_id += 1; part_seq = 0; part_t = 0.0; part_name = None
                cleanup_partials()
                print(f"EAR_SPEECH_START dur_pre={len(buf)*FRAME:.2f} sens={sens_v:.0f} thr={thr:.4f} amb={amb:.4f}", flush=True)
                emit({"type": "speech_start", "on": bool(on), "sensitivity": sens_v})
        else: spk = 0.0
        return
    # state == speech
    buf.append(x)
    if r > thr * 0.75: sil = 0.0
    else: sil += FRAME
    dur = len(buf) * FRAME
    hang = (HANG_CALL if realtime else 0.66) if on else (HANG_WAKE if realtime else 0.72)
    if sens_v >= 78: hang *= 0.92
    elif sens_v <= 25: hang *= 1.10
    maxd = MAX_CALL if on else MAX_WAKE
    part_every = 0.30 if realtime else 0.50
    if on and dur - part_t >= part_every and dur < maxd - 0.25:
        part_t = dur; part_seq += 1; cleanup_partials()
        part_name = OUT / f"partial_{int(time.time()*1000)%100000000}_{part_seq}.wav"
        try: write_wav(part_name, buf)
        except Exception as e: print("PARTIAL_ERR", repr(e), flush=True)
    if sil >= hang or dur >= maxd:
        if sil < hang: print(f"EAR_FORCE_CUT dur={dur:.2f}", flush=True)
        prefix = "clip" if on else "wake"
        name = OUT / f"{prefix}_{int(dur*1000)}_{int(time.time()*1000)%100000}.wav"
        write_wav(name, buf)
        print(f"EAR_CLIP {name.name} dur={dur:.2f} sil={sil:.2f}", flush=True)
        emit({"type": "clip" if on else "wakeclip", "file": name.name})
        state = "idle"; buf = []; sil = 0.0; spk = 0.0; pre.clear()

if SIM:
    with wave.open(SIM, "rb") as w:
        assert w.getframerate() == SR and w.getnchannels() == 1
        raw = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    raw = np.concatenate([raw, np.zeros(int(SR * 1.5), dtype=np.float32)])
    n = len(raw) // BLOCK
    for i in range(n):
        blk = raw[i*BLOCK:(i+1)*BLOCK]; feed(shape_mic(blk, bool(CFG.get("musicFilter", True))), True, False, False)
    print("EAR_SIM_DONE blocks=%d" % n, flush=True)
else:
    _dev = None
    try:
        _st = json.loads(SETTINGS.read_text(encoding="utf-8")); _di = _st.get("inputDevice", None)
        if _di is not None and str(_di) != "": _dev = int(_di)
    except Exception: _dev = None
    print("EAR_START device=", _dev if _dev is not None else sd.default.device[0], flush=True)
    try:
        lvl_last = 0.0; _snap_chk = 0.0
        with sd.InputStream(samplerate=SR, channels=1, dtype="float32", blocksize=BLOCK, device=_dev) as st:
            while True:
                data, _ = st.read(BLOCK)
                raw_x = data.reshape(-1).astype(np.float32)
                _now = time.time()
                reload_cfg()
                x = shape_mic(raw_x, bool(CFG.get("musicFilter", True)))
                if _now - lvl_last >= 0.055:
                    lvl_last = _now
                    try: (RT / "level.txt").write_text(f"{_now:.3f} {rms(raw_x):.4f} {state}", encoding="utf-8")
                    except Exception: pass
                if _now - _snap_chk >= 1.0:
                    _snap_chk = _now; reload_snap()
                _en = bool(CFG.get("enabled", True))
                _flag = FLAG.exists(); _paused = PAUSE.exists() or (not _en)
                muted = _flag or _paused
                if muted and state != "idle":
                    state = "idle"; buf = []; sil = 0.0; spk = 0.0; pre.clear(); cleanup_partials()
                on = CALL.exists()
                if on != call_active:
                    call_active = on; state = "idle"; buf = []; sil = 0.0; spk = 0.0; pre.clear(); cleanup_partials()
                    emit({"type": "call_on" if on else "call_off", "by": "flag"})
                    print("EAR_CALL_ON" if on else "EAR_CALL_OFF", flush=True)
                wake = (not on) and WAKE.exists()
                feed(x, on, wake, muted, bool(_flag and not _paused))
    except KeyboardInterrupt:
        print("EAR_STOP", flush=True)
