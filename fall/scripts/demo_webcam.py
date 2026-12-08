"""Demo en vivo de detección de caídas con la cámara (o con un video).

PROTOTIPO ACADÉMICO. NO ES UN DISPOSITIVO MÉDICO. No lo uses para cuidar a nadie.

Privacidad: todo corre en tu computadora. No se guarda video ni se envía nada
a la red. (La única conexión es la descarga única del modelo de pose de
MediaPipe si aún no está en fall/models/.)

Uso:
    python fall/scripts/demo_webcam.py                    # cámara 0
    python fall/scripts/demo_webcam.py --camera 1
    python fall/scripts/demo_webcam.py --video ruta.mp4   # probar con un video
    python fall/scripts/demo_webcam.py --video fall/data/raw/fall-01-cam0.mp4 --urfd --headless

Teclas: q = salir, r = reiniciar (borra el búfer y la alerta).

Si existe fall/models/fall_model.joblib (lo crea train.py) se usa el modelo
entrenado; si no, el baseline de umbrales.

Consejos para probar: cámara fija a ~1 m de altura, cuerpo completo en cuadro,
buena luz. Para simular una caída, déjate caer sobre un colchón o cama, nunca
al piso.
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import cv2  # noqa: E402
import numpy as np  # noqa: E402

from falldet.online import OnlineDetector  # noqa: E402
from falldet.pose import PoseExtractor  # noqa: E402

CONNECTIONS = [(11, 12), (11, 13), (13, 15), (12, 14), (14, 16), (11, 23), (12, 24), (23, 24),
               (23, 25), (25, 27), (24, 26), (26, 28)]
RED, WHITE, GRAY, ORANGE = (40, 40, 220), (245, 245, 245), (150, 150, 150), (30, 120, 230)
ALERT_SECONDS = 6.0


def beep() -> None:
    """Sonido local. En Windows usa winsound; en otros sistemas, la campana de la terminal."""
    try:
        import winsound
        winsound.Beep(880, 400)
        winsound.Beep(660, 400)
    except Exception:
        sys.stdout.write("\a")
        sys.stdout.flush()


def draw(frame: np.ndarray, kp: np.ndarray, score: float, threshold: float, alert: bool,
         kind: str, fps: float) -> np.ndarray:
    h, w = frame.shape[:2]
    if not np.isnan(kp[0, 0]):
        pts = [(int(x * w), int(y * h)) for x, y in kp[:, :2]]
        for a, b in CONNECTIONS:
            cv2.line(frame, pts[a], pts[b], ORANGE, 2, cv2.LINE_AA)
        for i in (0, 11, 12, 23, 24, 27, 28):
            cv2.circle(frame, pts[i], 3, WHITE, -1, cv2.LINE_AA)
    # barra superior: estado
    cv2.rectangle(frame, (0, 0), (w, 44), (30, 30, 30), -1)
    cv2.putText(frame, f"puntaje {score:.2f}  umbral {threshold:.2f}  detector: {kind}  {fps:.0f} fps",
                (10, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.45, WHITE, 1, cv2.LINE_AA)
    bar = int((w - 20) * min(score, 1.0))
    cv2.rectangle(frame, (10, 28), (w - 10, 38), GRAY, 1)
    cv2.rectangle(frame, (10, 28), (10 + bar, 38), RED if score >= threshold else ORANGE, -1)
    tx = 10 + int((w - 20) * threshold)
    cv2.line(frame, (tx, 25), (tx, 41), WHITE, 1)
    # aviso permanente
    cv2.putText(frame, "Prototipo academico - no es un dispositivo medico. Procesamiento local.",
                (10, h - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.42, WHITE, 1, cv2.LINE_AA)
    if alert:
        cv2.rectangle(frame, (0, h // 2 - 40), (w, h // 2 + 40), RED, -1)
        cv2.putText(frame, "POSIBLE CAIDA DETECTADA", (20, h // 2 + 12),
                    cv2.FONT_HERSHEY_SIMPLEX, 1.0, WHITE, 2, cv2.LINE_AA)
    return frame


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--video", type=str, default=None, help="usar un archivo de video en lugar de la cámara")
    ap.add_argument("--urfd", action="store_true", help="el video es del UR Fall Dataset: usar solo la mitad RGB")
    ap.add_argument("--model", type=str, default=None, help="ruta a fall_model.joblib")
    ap.add_argument("--baseline", action="store_true", help="forzar el baseline de umbrales")
    ap.add_argument("--fps", type=float, default=15.0, help="cuadros por segundo a analizar")
    ap.add_argument("--headless", action="store_true", help="sin ventana: solo imprime eventos")
    ap.add_argument("--no-sound", action="store_true")
    args = ap.parse_args()

    src = args.video if args.video else args.camera
    cap = cv2.VideoCapture(src)
    if not cap.isOpened():
        sys.exit(f"No se pudo abrir {'el video' if args.video else 'la cámara'} {src}.")
    video_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0

    det = OnlineDetector(None) if args.baseline else OnlineDetector.from_file(
        Path(args.model) if args.model else None)
    print(f"detector: {det.kind}, umbral {det.threshold:.3f}. Prototipo académico, no es un dispositivo médico.")

    step_every = 1.0 / args.fps
    last_t, alert_until, score, n_alarms = -1e9, -1e9, 0.0, 0
    kp = np.full((33, 4), np.nan, dtype=np.float32)
    fps_meter, t_fps, i = 0.0, time.monotonic(), 0
    with PoseExtractor("lite", 0.3) as pose:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if args.urfd:
                frame = frame[:, frame.shape[1] // 2:]
                frame = cv2.resize(frame, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
            t = i / video_fps if args.video else time.monotonic()
            i += 1
            if t - last_t >= step_every - 1e-6:
                last_t = t
                det.image_aspect = frame.shape[1] / frame.shape[0]
                kp = pose(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB), int(t * 1000))
                step = det.update(t, kp)
                score = step.score
                if step.alarm:
                    n_alarms += 1
                    alert_until = t + ALERT_SECONDS
                    print(f"[{t:7.2f} s] ALERTA: posible caída (puntaje {score:.2f})", flush=True)
                    if not args.no_sound:
                        beep()
                now = time.monotonic()
                fps_meter = 0.9 * fps_meter + 0.1 / max(now - t_fps, 1e-3)
                t_fps = now
            if not args.headless:
                view = draw(frame.copy(), kp, score, det.threshold, t < alert_until, det.kind, fps_meter)
                cv2.imshow("Deteccion de caidas (prototipo)", view)
                key = cv2.waitKey(1) & 0xFF
                if key == ord("q"):
                    break
                if key == ord("r"):
                    det.reset()
                    alert_until = -1e9
    cap.release()
    if not args.headless:
        cv2.destroyAllWindows()
    print(f"fin: {n_alarms} alarma(s).")


if __name__ == "__main__":
    main()
