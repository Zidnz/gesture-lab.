"""Captura del dataset propio con webcam (OpenCV + MediaPipe HandLandmarker).

Guarda SOLO landmarks + metadatos en ml/data/raw/ (ignorado por Git). No guarda
imágenes. Lee ml/docs/PROTOCOLO.md antes de capturar.

Uso:
    python ml/scripts/capture.py --participant P01 --session s1
    python ml/scripts/capture.py --participant P01 --session s2 --camera 1 --format parquet

Teclas en la ventana:
    0-8      elegir etiqueta (ver lista en pantalla)
    ESPACIO  iniciar ráfaga (cuenta regresiva y luego captura)
    u        deshacer la última ráfaga
    q / ESC  salir (todo queda guardado al terminar cada ráfaga)
"""
from __future__ import annotations

import argparse
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from gesturelab.capture import CaptureConfig, CaptureSession  # noqa: E402
from gesturelab.dataset import RAW_DIR  # noqa: E402
from gesturelab.labels import LABELS  # noqa: E402

WHITE, GREY, ACCENT, WARN = (240, 240, 240), (150, 150, 150), (90, 200, 250), (60, 120, 255)


def parse_args(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--participant", required=True, help="código anónimo, p. ej. P01 (no uses nombres)")
    p.add_argument("--session", required=True, help="p. ej. s1; cambia de sesión al cambiar luz, lugar o día")
    p.add_argument("--camera", type=int, default=0)
    p.add_argument("--video", help="usar un archivo de video en lugar de la cámara (para pruebas)")
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--height", type=int, default=720)
    p.add_argument("--frames", type=int, default=30, help="cuadros guardados por ráfaga")
    p.add_argument("--stride", type=int, default=2, help="guardar 1 de cada N cuadros detectados")
    p.add_argument("--countdown", type=float, default=3.0, help="segundos de cuenta regresiva")
    p.add_argument("--target", type=int, default=150, help="meta de cuadros por clase en esta sesión")
    p.add_argument("--format", choices=["csv", "parquet"], default="csv")
    p.add_argument("--out", type=Path, default=RAW_DIR)
    p.add_argument("--no-mirror-view", action="store_true",
                   help="mostrar la imagen sin espejo (la detección nunca se espeja; ver gesturelab/mp.py)")
    return p.parse_args(argv)



def _put(frame, text, *args):
    """cv2.putText sin acentos (las fuentes de OpenCV solo dibujan ASCII)."""
    import cv2

    from gesturelab.mp import ascii_text

    cv2.putText(frame, ascii_text(str(text)), *args)

def draw_overlay(frame, sess: CaptureSession, now_ms: int, hand, fps: float):
    import cv2

    h, w = frame.shape[:2]
    panel = frame.copy()
    cv2.rectangle(panel, (0, 0), (330, h), (20, 20, 20), -1)
    cv2.addWeighted(panel, 0.65, frame, 0.35, 0, frame)
    font = cv2.FONT_HERSHEY_SIMPLEX
    y = 28
    _put(frame, f"{sess.cfg.participant} / {sess.cfg.session}", (12, y), font, 0.6, WHITE, 1, cv2.LINE_AA)
    y += 26
    for i, lab in enumerate(LABELS):
        n = sess.counts[lab]
        sel = i == sess.label_idx
        color = ACCENT if sel else (WHITE if n < sess.cfg.target_per_class else GREY)
        bar = min(1.0, n / sess.cfg.target_per_class)
        _put(frame, f"{i} {lab}", (12, y), font, 0.5, color, 2 if sel else 1, cv2.LINE_AA)
        cv2.rectangle(frame, (200, y - 11), (200 + int(70 * bar), y - 2), color, -1)
        _put(frame, str(n), (280, y), font, 0.45, WHITE, 1, cv2.LINE_AA)
        y += 24
    y += 10
    state = {"IDLE": "listo: ESPACIO para capturar", "COUNTDOWN": "preparate", "CAPTURING": "capturando"}[sess.state]
    _put(frame, state, (12, y), font, 0.5, WHITE, 1, cv2.LINE_AA)
    y += 22
    _put(frame, "mano: " + (f"{hand.handedness} {hand.score:.2f}" if hand else "no detectada"), (12, y), font,
                0.5, WHITE if hand else WARN, 1, cv2.LINE_AA)
    y += 22
    _put(frame, f"{fps:4.1f} fps", (12, y), font, 0.5, GREY, 1, cv2.LINE_AA)
    if sess.message:
        _put(frame, sess.message, (12, h - 40), font, 0.5, ACCENT, 1, cv2.LINE_AA)
    _put(frame, "0-8 etiqueta  ESPACIO rafaga  u deshacer  q salir", (12, h - 14), font, 0.45, GREY, 1,
                cv2.LINE_AA)
    if sess.state == "COUNTDOWN":
        secs = sess.countdown_left_ms(now_ms) / 1000
        _put(frame, f"{secs:.1f}", (w // 2 - 40, h // 2), font, 2.5, ACCENT, 4, cv2.LINE_AA)
        _put(frame, sess.label, (w // 2 - 80, h // 2 + 50), font, 1.0, WHITE, 2, cv2.LINE_AA)
    elif sess.state == "CAPTURING":
        cv2.circle(frame, (w - 30, 30), 12, (40, 40, 230), -1)
        n = len(sess._burst)
        _put(frame, f"{sess.label}  {n}/{sess.cfg.frames_per_burst}", (w // 2 - 120, 40), font, 0.9, WHITE, 2,
                    cv2.LINE_AA)


def main(argv=None) -> int:
    import cv2

    from gesturelab.mp import HandDetector, draw_hand, mirror_for_display

    args = parse_args(argv)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out = args.out / f"{args.participant}_{args.session}_{stamp}.{args.format}"
    cfg = CaptureConfig(args.participant, args.session, frames_per_burst=args.frames,
                        countdown_ms=int(args.countdown * 1000), frame_stride=args.stride,
                        target_per_class=args.target)
    sess = CaptureSession(cfg, out)

    cap = cv2.VideoCapture(args.video if args.video else args.camera)
    if not args.video:
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, args.width)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, args.height)
    if not cap.isOpened():
        print("No se pudo abrir la cámara. Revisa --camera y los permisos del sistema.", file=sys.stderr)
        return 1

    t0 = time.monotonic()
    last, fps = t0, 0.0
    win = "gesture-lab captura"
    with HandDetector(num_hands=1) as det:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            hands, view = det.detect(frame, int((time.monotonic() - t0) * 1000))
            hand = hands[0] if hands else None
            now_ms = int(time.time() * 1000)  # marca de tiempo real (epoch, ms) que se guarda en el CSV
            sess.update(now_ms, hand, view.shape)
            shown = [hand.landmarks] if hand is not None else []
            if not args.no_mirror_view:  # espejo solo para la pantalla; se guarda lo que vio MediaPipe
                view, shown = mirror_for_display(view, hands[:1])
            for lm in shown:
                draw_hand(view, lm)
            t = time.monotonic()
            fps = 0.9 * fps + 0.1 / max(t - last, 1e-3)
            last = t
            draw_overlay(view, sess, now_ms, hand, fps)
            cv2.imshow(win, view)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            if ord("0") <= key <= ord("0") + len(LABELS) - 1:
                sess.select(key - ord("0"))
            elif key == ord(" "):
                sess.start(int(time.time() * 1000))
            elif key == ord("u"):
                sess.undo()
    cap.release()
    cv2.destroyAllWindows()
    sess.flush()
    total = sum(sess.counts.values())
    print(f"{total} cuadros guardados en {out}" if total else "No se guardó ningún cuadro.")
    for lab in LABELS:
        print(f"  {lab:18s} {sess.counts[lab]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
