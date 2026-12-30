# -*- coding: utf-8 -*-
"""摄像头感知：抓一帧存 JPEG（默认 runtime/cam.jpg），可选人脸检测计数。
用法: python camcap.py [--out PATH] [--index 0] [--width 640] [--detect]"""
import sys, os, json, argparse, time
from pathlib import Path
HERE = Path(__file__).resolve().parent
RT = Path(os.environ.get("DEEPDIVE_RUNTIME") or (HERE / "runtime"))
ap = argparse.ArgumentParser(); ap.add_argument("--out", default=str(RT / "cam.jpg")); ap.add_argument("--index", type=int, default=0); ap.add_argument("--width", type=int, default=640); ap.add_argument("--detect", action="store_true")
a = ap.parse_args(); sys.stdout.reconfigure(encoding="utf-8")
# 摄像头权限开关：runtime/settings.json 里 camera 必须显式为 true，否则拒绝开摄像头
try:
    _s = json.loads((RT / "settings.json").read_text(encoding="utf-8"))
    _allowed = _s.get("camera") is True
except Exception:
    _allowed = False
if not _allowed:
    print(json.dumps({"ok": False, "code": "camera-off", "error": "camera permission off"}, ensure_ascii=False)); sys.exit(2)
import cv2
cap = cv2.VideoCapture(a.index, cv2.CAP_DSHOW)
if not cap.isOpened(): print(json.dumps({"ok": False, "error": "camera not opened"})); sys.exit(1)
if a.width: cap.set(cv2.CAP_PROP_FRAME_WIDTH, a.width); cap.set(cv2.CAP_PROP_FRAME_HEIGHT, int(a.width * 0.75))
frame = None
for i in range(10):
    ok, f = cap.read()
    if ok and f is not None: frame = f
    time.sleep(0.08)
cap.release()
if frame is None: print(json.dumps({"ok": False, "error": "no frame"})); sys.exit(1)
out = Path(a.out); out.parent.mkdir(parents=True, exist_ok=True); cv2.imwrite(str(out), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
res = {"ok": True, "path": str(out), "width": int(frame.shape[1]), "height": int(frame.shape[0]), "ts": time.strftime("%H:%M:%S")}
if a.detect:
    try:
        model = HERE / "data" / "face_detection_yunet_2023mar.onnx"
        if model.exists():
            det = cv2.FaceDetectorYN.create(str(model), "", (frame.shape[1], frame.shape[0]), 0.7, 0.3, 50)
            _, faces = det.detect(frame); faces = [] if faces is None else faces
            res["faces"] = [[int(v) for v in f[:4]] for f in faces]; res["face_count"] = len(faces)
        else:
            res["face_count"] = None; res["note"] = "face model not installed (optional)"
    except Exception as e:
        res["face_count"] = None; res["note"] = repr(e)[:120]
print(json.dumps(res, ensure_ascii=False))

