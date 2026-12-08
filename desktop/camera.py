"""Bucle de cámara: OpenCV + MediaPipe -> Agent, con vista previa opcional y tecla de pánico."""
from __future__ import annotations

import sys
import time

import numpy as np

from .agent import Agent, FrameState, Hand

WHITE, GREY, OK, WARN, ALERT = (235, 235, 235), (150, 150, 150), (110, 200, 120), (60, 170, 250), (60, 60, 230)



def _put(frame, text, *args):
    """cv2.putText sin acentos (las fuentes de OpenCV solo dibujan ASCII)."""
    import cv2

    from gesturelab.mp import ascii_text

    cv2.putText(frame, ascii_text(str(text)), *args)

def draw_overlay(frame: np.ndarray, st: FrameState, agent: Agent, fps: float, hand_xy: np.ndarray | None) -> None:
    """Dibuja el estado sobre la vista espejo. Sin emojis: solo texto y formas."""
    import cv2

    from gesturelab.mp import draw_hand

    h, w = frame.shape[:2]
    if hand_xy is not None:
        draw_hand(frame, hand_xy, color=OK if st.armed else GREY)
    if agent.profile_name == "mouse":
        x0, y0, x1, y1 = agent.cfg["profiles"]["mouse"]["active_zone"]
        cv2.rectangle(frame, (int(x0 * w), int(y0 * h)), (int(x1 * w), int(y1 * h)), GREY, 1)
    panel = frame.copy()
    cv2.rectangle(panel, (0, 0), (w, 64), (20, 20, 20), -1)
    cv2.addWeighted(panel, 0.7, frame, 0.3, 0, frame)
    font = cv2.FONT_HERSHEY_SIMPLEX
    estado = "BLOQUEADO" if st.locked else ("ARMADO" if st.armed else "DESARMADO")
    color = WARN if st.locked else (OK if st.armed else GREY)
    _put(frame, estado, (14, 28), font, 0.8, color, 2, cv2.LINE_AA)
    _put(frame, f"perfil: {agent.profile_name}", (200, 28), font, 0.55, WHITE, 1, cv2.LINE_AA)
    _put(frame, f"gesto: {st.gesture}  ({st.raw_label} {st.confidence:.2f})", (14, 54), font, 0.55, WHITE, 1,
                cv2.LINE_AA)
    ayuda = {"IDLE": "en espera", "PASO1": "paso 1 visto", "ESPERA": "alerta reciente"}.get(st.help_state, st.help_state)
    _put(frame, f"senal de ayuda: {ayuda}", (w - 330, 28), font, 0.55, WHITE, 1, cv2.LINE_AA)
    _put(frame, f"{fps:4.1f} fps", (w - 110, 54), font, 0.5, GREY, 1, cv2.LINE_AA)
    _put(frame, "puño 1 s: armar/desarmar   ESC: pánico   q: salir   p: cambiar perfil", (14, h - 14), font,
                0.45, GREY, 1, cv2.LINE_AA)
    if agent.alerter is not None and getattr(agent.alerter, "count", 0) and st.help_state != "IDLE":
        cv2.rectangle(frame, (0, 64), (w, 104), ALERT, -1)
        _put(frame, "SEÑAL DE AYUDA DETECTADA (alerta local)", (14, 92), font, 0.7, WHITE, 2, cv2.LINE_AA)


def start_panic_hotkey(agent: Agent, hotkey: str | None, now, preview: bool):
    """Registra la tecla de pánico global; si no se puede, lo avisa en consola."""
    import os
    import platform

    fallback = "ESC en la vista previa o Ctrl+C en la terminal" if preview else "solo Ctrl+C en la terminal"
    if not hotkey:
        print(f"AVISO: sin tecla de pánico global configurada; usa {fallback}.", file=sys.stderr)
        return None
    if platform.system() == "Linux" and os.environ.get("WAYLAND_DISPLAY"):
        print("AVISO: sesión Wayland: la tecla de pánico global y el control del mouse pueden no funcionar "
              f"(usa una sesión X11). Alternativa: {fallback}.", file=sys.stderr)
    try:
        from pynput import keyboard

        listener = keyboard.GlobalHotKeys({hotkey: lambda: agent.panic(now())})
        listener.start()
        print(f"Tecla de pánico global: {hotkey}")
        return listener
    except Exception as exc:
        print(f"AVISO: tecla de pánico global NO disponible ({exc}). Alternativa: {fallback}.", file=sys.stderr)
        return None


def run(agent: Agent, camera_index: int = 0, width: int = 1280, height: int = 720, preview: bool = True,
        panic_hotkey: str | None = None, video: str | None = None) -> int:  # pragma: no cover - requiere cámara
    import cv2

    from gesturelab.mp import HandDetector, mirror_for_display

    cap = cv2.VideoCapture(video if video else camera_index)
    if not video:
        cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
        cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
    if not cap.isOpened():
        print("No se pudo abrir la cámara: revisa el índice y los permisos del sistema (ver desktop/README.md).",
              file=sys.stderr)
        return 1

    t0 = time.monotonic()
    now = lambda: (time.monotonic() - t0) * 1000.0  # noqa: E731
    listener = start_panic_hotkey(agent, panic_hotkey, now, preview)

    fps, last = 0.0, time.monotonic()
    print("Agente iniciado DESARMADO. Sostén un puño 1 s para armar. Ctrl+C para salir.")
    try:
        with HandDetector(num_hands=1) as det:  # convención de web/: el cuadro NO se espeja
            while True:
                ok, frame = cap.read()
                if not ok:
                    break
                t = now()
                hands, seen = det.detect(frame, int(t))
                h, w = seen.shape[:2]
                hand = Hand(hands[0].landmarks, hands[0].handedness, w / h) if hands else None
                st = agent.process(hand, t)
                for e in st.events:
                    print(f"[{t / 1000:8.2f} s] {e}")
                tn = time.monotonic()
                fps = 0.9 * fps + 0.1 / max(tn - last, 1e-3)
                last = tn
                if preview:
                    view, shown = mirror_for_display(seen, hands[:1])
                    draw_overlay(view, st, agent, fps, shown[0] if shown else None)
                    cv2.imshow("gesture-lab escritorio", view)
                    key = cv2.waitKey(1) & 0xFF
                    if key == 27:
                        agent.panic(now())
                        print("[pánico] desarmado")
                    elif key == ord("q"):
                        break
                    elif key == ord("p"):
                        names = list(agent.cfg["profiles"])
                        agent.set_profile(names[(names.index(agent.profile_name) + 1) % len(names)])
                        agent.disarm("cambio de perfil", [])
                        print(f"perfil: {agent.profile_name}")
    except KeyboardInterrupt:
        pass
    finally:
        agent.actions.release_all()
        cap.release()
        if listener is not None:
            listener.stop()
        if preview:
            cv2.destroyAllWindows()
    return 0
