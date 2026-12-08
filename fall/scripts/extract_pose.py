"""Descarga el UR Fall Detection Dataset (si falta) y extrae la pose por cuadro.

Uso:
    python fall/scripts/extract_pose.py                # 70 secuencias, 15 fps
    python fall/scripts/extract_pose.py --seqs fall-01 adl-01 --fps 10

Salida: fall/data/processed/{seq}.npz con t (s) y kp (T, 33, 4).
Se procesa una secuencia a la vez (un solo proceso) para no acaparar la CPU.
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cv2  # noqa: E402
import numpy as np  # noqa: E402

from falldet import DATA_PROCESSED, DATA_RAW  # noqa: E402
from falldet.dataset import download, load_sync, sequence_ids  # noqa: E402
from falldet.pose import PoseExtractor, save_sequence  # noqa: E402

SOURCE_FPS = 30.0


def extract(seq: str, fps: float, variant: str, upscale: float, conf: float) -> tuple[int, int]:
    sync = load_sync(seq)
    t_ms = sync["t_ms"].to_numpy()
    step = max(1, round(SOURCE_FPS / fps))
    cap = cv2.VideoCapture(str(DATA_RAW / f"{seq}-cam0.mp4"))
    ts, kps = [], []
    i = 0
    with PoseExtractor(variant, conf) as pose:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if i % step == 0:
                rgb = cv2.cvtColor(frame[:, frame.shape[1] // 2:], cv2.COLOR_BGR2RGB)  # mitad RGB
                if upscale != 1:
                    rgb = cv2.resize(rgb, None, fx=upscale, fy=upscale, interpolation=cv2.INTER_CUBIC)
                # Tiempo real del cuadro según el archivo de sincronización
                tm = float(t_ms[i]) if i < len(t_ms) else (t_ms[-1] + (i - len(t_ms) + 1) * 1000 / SOURCE_FPS)
                kps.append(pose(rgb, int(tm)))
                ts.append(tm / 1000.0)
            i += 1
    cap.release()
    kp = np.stack(kps)
    save_sequence(DATA_PROCESSED / f"{seq}.npz", np.array(ts), kp)
    return len(ts), int((~np.isnan(kp[:, 0, 0])).sum())


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--seqs", nargs="*", default=None, help="secuencias (por defecto las 70)")
    ap.add_argument("--fps", type=float, default=15.0, help="fps de muestreo (fuente: 30)")
    ap.add_argument("--model", default="lite", choices=["lite", "full", "heavy"])
    ap.add_argument("--upscale", type=float, default=2.0, help="escala de la imagen RGB 320x240")
    ap.add_argument("--conf", type=float, default=0.3, help="confianza mínima de MediaPipe")
    ap.add_argument("--force", action="store_true", help="re-extraer aunque exista el .npz")
    args = ap.parse_args()

    seqs = args.seqs or sequence_ids()
    download(seqs)
    total = det = 0
    t0 = time.time()
    for s in seqs:
        out = DATA_PROCESSED / f"{s}.npz"
        if out.exists() and not args.force:
            continue
        n, d = extract(s, args.fps, args.model, args.upscale, args.conf)
        total += n
        det += d
        print(f"{s}: {n} cuadros, persona detectada en {d} ({d / max(n, 1):.0%})", flush=True)
    if total:
        print(f"listo en {time.time() - t0:.0f} s; detección global {det / total:.1%}")


if __name__ == "__main__":
    main()
