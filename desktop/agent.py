"""Núcleo del agente: clasifica cada cuadro, aplica seguridad y perfiles, y dispara acciones.

No depende de la cámara: ``Agent.process(mano, t_ms)`` recibe una observación (o None si no
hay mano) y un tiempo. Eso permite probarlo con landmarks sintéticos y acciones simuladas.
"""
from __future__ import annotations

import threading
from collections import deque
from dataclasses import dataclass, field

import numpy as np

from gesturelab.classifiers import ModelClassifier, RuleClassifier
from gesturelab.labels import NONE
from gesturelab.normalize import normalize
from gesturelab.sequence import HelpSignalConfig, HelpSignalDetector

from .actions import ActionBackend
from .filters import OneEuro2D
from .smoothing import GestureSmoother

INDEX_TIP, WRIST, MIDDLE_TIP = 8, 0, 12


@dataclass
class Hand:
    """Una mano detectada, en la convención de web/: cuadro sin espejar."""

    landmarks: np.ndarray  # (21, 3)
    handedness: str
    aspect: float = 16 / 9


# ---------------------------------------------------------------------------
# Clasificador (interfaz única para reglas y modelo)
# ---------------------------------------------------------------------------
class FrameClassifier:
    """Devuelve (etiqueta, confianza, probabilidades por etiqueta) para un cuadro."""

    def __init__(self, kind: str = "rules", model_path: str | None = None):
        self.kind = kind
        if kind == "rules":
            self.clf = RuleClassifier()
        elif kind == "model":
            self.clf = ModelClassifier(model_path) if model_path else ModelClassifier()
        else:
            raise ValueError(f"clasificador desconocido: {kind}")

    def __call__(self, hand: Hand) -> tuple[str, float, dict]:
        x = normalize(hand.landmarks, hand.handedness, hand.aspect)[None]
        if self.kind == "rules":
            lab, conf = self.clf.predict_features(x)
            return str(lab[0]), float(conf[0]), {str(lab[0]): float(conf[0])}
        proba = self.clf.predict_proba_features(x)
        lab, conf = self.clf.decide(proba)
        return str(lab[0]), float(conf[0]), dict(zip(self.clf.labels, proba[0].tolist()))


def screen_point(hand: Hand, idx: int) -> tuple[float, float]:
    """Punto de la mano en coordenadas de la vista espejo (mover la mano a la derecha = x crece)."""
    x, y = hand.landmarks[idx, :2]
    return 1.0 - float(x), float(y)


# ---------------------------------------------------------------------------
# Perfiles
# ---------------------------------------------------------------------------
class MouseProfile:
    """point mueve el cursor (One Euro + zona activa), pinch hace clic, peace con movimiento vertical hace scroll."""

    def __init__(self, cfg: dict, actions: ActionBackend):
        self.cfg, self.actions = cfg, actions
        self.filter = OneEuro2D(**cfg["one_euro"])
        self.reset()

    def reset(self) -> None:
        self.filter.reset()
        self._prev_gesture = NONE
        self._last_click = -1e18
        self._scroll_anchor = None

    def map_zone(self, x: float, y: float) -> tuple[float, float]:
        x0, y0, x1, y1 = self.cfg["active_zone"]
        return (float(np.clip((x - x0) / (x1 - x0), 0, 1)), float(np.clip((y - y0) / (y1 - y0), 0, 1)))

    def step(self, gesture: str, hand: Hand | None, t_ms: float, events: list) -> None:
        c = self.cfg
        if hand is not None and gesture == c["point_gesture"]:
            sx, sy = self.map_zone(*screen_point(hand, INDEX_TIP))
            fx, fy = self.filter(t_ms / 1000.0, sx, sy)
            self.actions.move(fx, fy)
        if gesture == c["click_gesture"] and self._prev_gesture != c["click_gesture"]:
            if t_ms - self._last_click >= c["click_cooldown_ms"]:
                self.actions.click("left")
                self._last_click = t_ms
                events.append("clic")
        if hand is not None and gesture == c["scroll_gesture"]:
            y = (hand.landmarks[INDEX_TIP, 1] + hand.landmarks[MIDDLE_TIP, 1]) / 2
            if self._scroll_anchor is None:
                self._scroll_anchor = y
            steps = int((self._scroll_anchor - y) / c["scroll_step"])  # mano arriba = scroll arriba
            if steps:
                clicks = -steps if c.get("scroll_invert") else steps
                self.actions.scroll(clicks)
                self._scroll_anchor -= steps * c["scroll_step"]
                events.append(f"scroll {clicks:+d}")
        else:
            self._scroll_anchor = None
        self._prev_gesture = gesture


class PresentationProfile:
    """Deslizar la mano a izquierda/derecha cambia de diapositiva; open_palm sostenido = pausa."""

    def __init__(self, cfg: dict, actions: ActionBackend):
        self.cfg, self.actions = cfg, actions
        self.reset()

    def reset(self) -> None:
        self._track: deque = deque()
        self._ready = True
        self._last_swipe = -1e18
        self._pause_start = None
        self._pause_fired = False
        self.speed = 0.0

    def _speed(self, hand: Hand | None, t_ms: float) -> float:
        if hand is None:
            self._track.clear()
            return 0.0
        self._track.append((t_ms, screen_point(hand, WRIST)[0]))
        while self._track and t_ms - self._track[0][0] > self.cfg["speed_window_ms"]:
            self._track.popleft()
        if len(self._track) < 2:
            return 0.0
        (t0, x0), (t1, x1) = self._track[0], self._track[-1]
        return (x1 - x0) / max((t1 - t0) / 1000.0, 1e-3)

    def step(self, gesture: str, hand: Hand | None, t_ms: float, events: list) -> None:
        c = self.cfg
        v = self.speed = self._speed(hand, t_ms)
        if self._ready and abs(v) >= c["swipe_on_speed"] and t_ms - self._last_swipe >= c["swipe_cooldown_ms"]:
            key = c["next_key"] if v > 0 else c["prev_key"]
            self.actions.press(key)
            events.append(f"diapositiva {'siguiente' if v > 0 else 'anterior'}")
            self._ready, self._last_swipe = False, t_ms
            self._pause_start = None
        elif not self._ready and abs(v) < c["swipe_off_speed"]:
            self._ready = True
        # Pausa: open_palm sostenido y con la mano quieta (para no confundirla con un deslizamiento)
        if gesture == c["pause_gesture"] and abs(v) < c["swipe_off_speed"]:
            if self._pause_start is None:
                self._pause_start = t_ms
            if not self._pause_fired and t_ms - self._pause_start >= c["pause_hold_ms"]:
                self.actions.press(c["pause_key"])
                self._pause_fired = True
                events.append("pausa")
        else:
            self._pause_start, self._pause_fired = None, False


PROFILES = {"mouse": MouseProfile, "presentacion": PresentationProfile}


# ---------------------------------------------------------------------------
# Agente
# ---------------------------------------------------------------------------
@dataclass
class FrameState:
    """Lo que el agente sabe tras procesar un cuadro (para la vista previa y las pruebas)."""

    t_ms: float
    raw_label: str
    confidence: float
    gesture: str
    armed: bool
    locked: bool
    help_state: str
    events: list = field(default_factory=list)


class Agent:
    def __init__(self, cfg: dict, actions: ActionBackend, classifier: FrameClassifier | None = None,
                 alerter=None, profile: str | None = None):
        self.cfg, self.actions = cfg, actions
        self.classify = classifier or FrameClassifier(cfg["classifier"], cfg.get("model_path"))
        self.smoother = GestureSmoother(**cfg["smoothing"])
        self.set_profile(profile or cfg["profile"])
        hs = cfg["help_signal"]
        self.help = HelpSignalDetector(HelpSignalConfig(
            threshold=hs["threshold"], smoothing_frames=hs["smoothing_frames"], cooldown_ms=hs["cooldown_ms"],
            step2_extra=tuple(hs.get("step2_extra") or ()))) if hs.get("enabled", True) else None
        self.alerter = alerter
        # panic() llega desde el hilo de pynput; process() corre en el hilo de la cámara.
        # El candado garantiza que un pánico nunca quede "pisado" por un armado a medio cuadro.
        self._lock = threading.RLock()
        self.armed = False
        self._lock_until = -1e18
        self._arm_start = None
        self._arm_latched = False
        self._last_seen = None
        self.last: FrameState | None = None

    def set_profile(self, name: str) -> None:
        if name not in PROFILES:
            raise ValueError(f"perfil desconocido: {name}")
        self.profile_name = name
        self.profile = PROFILES[name](self.cfg["profiles"][name], self.actions)

    # -- seguridad ---------------------------------------------------------
    def disarm(self, reason: str, events: list) -> None:
        if self.armed:
            self.armed = False
            self.actions.release_all()
            self.profile.reset()
            events.append(f"desarmado: {reason}")

    def panic(self, t_ms: float) -> None:
        """Tecla de pánico: desarma y bloquea el rearmado un momento. Segura desde otro hilo."""
        with self._lock:
            self._panic(t_ms)

    def _panic(self, t_ms: float) -> None:
        events: list = []
        self.disarm("pánico", events)
        self.actions.release_all()
        self._lock_until = t_ms + self.cfg["safety"]["panic_lock_ms"]
        self._arm_start, self._arm_latched = None, True
        if self.last is not None:
            self.last.events.extend(events or ["pánico"])

    def _update_arming(self, gesture: str, t_ms: float, events: list) -> None:
        s = self.cfg["safety"]
        # Mientras la señal de ayuda está en curso, el puño es parte de ella, no un comando.
        if gesture != s["arm_gesture"] or (self.help is not None and self.help.state != "IDLE"):
            self._arm_start, self._arm_latched = None, False
            return
        if self._arm_latched or t_ms < self._lock_until:
            return
        if self._arm_start is None:
            self._arm_start = t_ms
        if t_ms - self._arm_start >= s["arm_hold_ms"]:
            self._arm_latched = True  # hay que soltar el gesto antes de volver a alternar
            if self.armed:
                self.disarm("gesto", events)
            else:
                self.armed = True
                self.profile.reset()
                events.append("armado")

    # -- ciclo por cuadro --------------------------------------------------
    def process(self, hand: Hand | None, t_ms: float) -> FrameState:
        with self._lock:
            return self._process(hand, t_ms)

    def _process(self, hand: Hand | None, t_ms: float) -> FrameState:
        events: list = []
        if hand is not None:
            raw, conf, probs = self.classify(hand)
            self._last_seen = t_ms
        else:
            raw, conf, probs = NONE, 0.0, None
            lost = self._last_seen is None or t_ms - self._last_seen >= self.cfg["safety"]["hand_lost_disarm_ms"]
            if lost:
                self.disarm("mano perdida", events)
        gesture = self.smoother.update(raw if hand is not None else None)

        if self.help is not None and self.help.update(t_ms, probs):
            events.append("señal de ayuda")
            if self.alerter is not None:
                self.alerter(t_ms, f"perfil={self.profile_name}")

        self._update_arming(gesture, t_ms, events)
        if self.armed and t_ms >= self._lock_until:
            self.profile.step(gesture, hand, t_ms, events)

        self.last = FrameState(t_ms, raw, conf, gesture, self.armed, t_ms < self._lock_until,
                               self.help.state if self.help else "apagada", events)
        return self.last

