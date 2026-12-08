"""El agente con acciones simuladas: nunca mueve el mouse real."""
import numpy as np
import pytest

from desktop.actions import SimulatedBackend
from desktop.agent import Agent, FrameClassifier, Hand
from desktop.config import load_config
from gesturelab.synthetic import Person, Session, simulate_stream

FPS = 30
DT = 1000 / FPS


class LabeledHand(Hand):
    def __init__(self, label, x=0.5, y=0.5, handedness="Right", aspect=16 / 9):
        lm = np.full((21, 3), 0.0)
        lm[:, 0], lm[:, 1] = x, y
        lm[0, 1] = y + 0.1  # muñeca abajo
        super().__init__(lm, handedness, aspect)
        self.label = label


class FakeClassifier:
    def __call__(self, hand):
        return hand.label, 0.95, {hand.label: 0.95}


def make(profile="mouse", **over):
    cfg = load_config(overrides={"profile": profile, **over})
    actions = SimulatedBackend()
    alerts = []
    agent = Agent(cfg, actions, classifier=FakeClassifier(), alerter=lambda t, d: alerts.append(t))
    return agent, actions, alerts


def play(agent, frames, t0=0.0):
    """frames: lista de (LabeledHand o None, n_cuadros)."""
    t, states = t0, []
    for hand, n in frames:
        for _ in range(n):
            states.append(agent.process(hand, t))
            t += DT
    return states, t


def events(states):
    return [e for s in states for e in s.events]


def test_starts_disarmed_and_does_nothing():
    agent, actions, _ = make()
    states, _ = play(agent, [(LabeledHand("point"), 30), (LabeledHand("pinch"), 30)])
    assert not states[-1].armed and actions.log == []


def test_fist_hold_arms_then_point_moves_and_pinch_clicks():
    agent, actions, _ = make()
    states, t = play(agent, [(LabeledHand("fist"), 40), (LabeledHand("open_palm"), 10)])
    assert "armado" in events(states)
    states, t = play(agent, [(LabeledHand("point", x=0.3, y=0.4), 20), (LabeledHand("pinch", x=0.3, y=0.4), 15),
                             (LabeledHand("point", x=0.3, y=0.4), 10)], t)
    assert actions.of("move") and len(actions.of("click")) == 1
    # mano a la izquierda del cuadro (sin espejar) = derecha en la vista espejo
    assert actions.cursor[0] > 0.5


def test_short_fist_does_not_arm():
    agent, _, _ = make()
    states, _ = play(agent, [(LabeledHand("fist"), 20), (LabeledHand("open_palm"), 10)])
    assert "armado" not in events(states)


def test_fist_again_disarms_and_requires_release():
    agent, _, _ = make()
    states, t = play(agent, [(LabeledHand("fist"), 80)])  # sostener mucho no alterna dos veces
    assert events(states).count("armado") == 1 and states[-1].armed
    states, t = play(agent, [(LabeledHand("open_palm"), 10), (LabeledHand("fist"), 40)], t)
    assert "desarmado: gesto" in events(states) and not states[-1].armed


def test_hand_lost_disarms_and_brief_dropout_does_not():
    agent, actions, _ = make()
    _, t = play(agent, [(LabeledHand("fist"), 40), (LabeledHand("point"), 10)])
    states, t = play(agent, [(None, 5), (LabeledHand("point"), 5)], t)  # 166 ms sin mano
    assert states[-1].armed
    states, t = play(agent, [(None, 40)], t)
    assert "desarmado: mano perdida" in events(states) and ("release_all",) in actions.log


def test_panic_disarms_and_locks():
    agent, actions, _ = make()
    _, t = play(agent, [(LabeledHand("fist"), 40)])
    assert agent.armed
    agent.panic(t)
    assert not agent.armed
    states, t = play(agent, [(LabeledHand("open_palm"), 5), (LabeledHand("fist"), 40)], t)
    assert "armado" not in events(states)  # bloqueado durante panic_lock_ms (3 s)
    states, t = play(agent, [(LabeledHand("open_palm"), 60), (LabeledHand("fist"), 40)], t)
    assert "armado" in events(states)


def test_peace_vertical_motion_scrolls():
    agent, actions, _ = make()
    _, t = play(agent, [(LabeledHand("fist"), 40), (LabeledHand("open_palm"), 10)])
    frames = [(LabeledHand("peace", y=0.6 - 0.01 * i), 1) for i in range(20)]  # mano sube
    play(agent, frames, t)
    clicks = [a[1] for a in actions.of("scroll")]
    assert clicks and all(c > 0 for c in clicks) and sum(clicks) >= 5


def test_presentation_swipe_with_hysteresis_and_pause():
    agent, actions, _ = make("presentacion")
    _, t = play(agent, [(LabeledHand("fist"), 40), (LabeledHand("open_palm"), 10)])
    # deslizamiento rápido: la mano cruza 0.36 del cuadro en ~0.2 s (sin espejar: x baja = derecha en espejo)
    swipe = [(LabeledHand("open_palm", x=0.5 - 0.06 * i), 1) for i in range(7)]
    _, t = play(agent, swipe + [(LabeledHand("open_palm", x=0.14), 15)], t)
    assert actions.of("press") == [("press", "right")]
    swipe_back = [(LabeledHand("open_palm", x=0.14 + 0.06 * i), 1) for i in range(7)]
    _, t = play(agent, swipe_back + [(LabeledHand("open_palm", x=0.5), 60)], t)
    keys = [a[1] for a in actions.of("press")]
    assert keys[:2] == ["right", "left"] and keys.count("b") == 1  # pausa tras 1.5 s quieta


def test_help_signal_alerts_even_when_disarmed():
    agent, actions, alerts = make()
    states, _ = play(agent, [(LabeledHand("none"), 20), (LabeledHand("palm_thumb_tucked"), 20),
                             (LabeledHand("fist_over_thumb"), 20), (LabeledHand("none"), 10)])
    assert len(alerts) == 1 and "señal de ayuda" in events(states)
    assert actions.log == [] and not states[-1].armed  # el puño de la señal no armó nada


@pytest.mark.parametrize("profile", ["mouse", "presentacion"])
def test_end_to_end_with_synthetic_landmarks_and_rules(profile):
    """Landmarks sintéticos -> normalización -> reglas -> agente -> acciones simuladas."""
    rng = np.random.default_rng(4)
    person = Person.sample("demo", rng)
    person.noise = 0.0015
    session = Session.sample("demo-s", rng)
    script = [("open_palm", 500), ("fist", 1500), ("open_palm", 600), ("point", 1500), ("pinch", 600),
              ("point", 600), ("palm_thumb_tucked", 700), ("fist_over_thumb", 800), ("open_palm", 500)]
    st = simulate_stream(script, rng, person, session, fps=FPS)
    cfg = load_config(overrides={"profile": profile, "classifier": "rules"})
    actions, alerts = SimulatedBackend(), []
    agent = Agent(cfg, actions, FrameClassifier("rules"), alerter=lambda t, d: alerts.append(t))
    evs = []
    for lm, t in zip(st.landmarks, st.times_ms):
        evs += agent.process(Hand(lm, st.handedness, st.aspect), float(t)).events
    assert "armado" in evs
    assert len(alerts) == 1
    if profile == "mouse":
        assert actions.of("move") and actions.of("click")


def test_panic_from_another_thread_mid_frame_wins_over_arming():
    """Carrera: el pánico llega (hilo de pynput) cuando el cuadro ya decidió armar pero aún no
    asignó armed = True. Sin sincronización, el agente quedaría armado después del pánico."""
    import threading
    import time

    threads = []

    class RacyAgent(Agent):
        trigger = False

        @property
        def armed(self):
            # Primera lectura de "armed" en el cuadro que completa el puño: ya se decidió armar
            # (pasaron las comprobaciones) y falta asignar armed = True. Ahí se cuela el pánico.
            if self.trigger and not threads and threading.current_thread() is threading.main_thread():
                th = threading.Thread(target=self.panic, args=(0.0,))
                threads.append(th)
                th.start()
                time.sleep(0.05)
            return self.__dict__.get("_armed", False)

        @armed.setter
        def armed(self, v):
            self.__dict__["_armed"] = v

    cfg = load_config(overrides={"profile": "mouse"})
    agent = RacyAgent(cfg, SimulatedBackend(), classifier=FakeClassifier())
    hold = cfg["safety"]["arm_hold_ms"]
    t = 0.0
    while t <= hold + 500:
        # el cuadro en que el puño completa arm_hold_ms (según el inicio que registró el agente)
        agent.trigger = agent._arm_start is not None and t - agent._arm_start >= hold
        agent.process(LabeledHand("fist"), t)
        t += DT
    for th in threads:
        th.join(timeout=2)
    assert threads, "la prueba no llegó a provocar la carrera"
    assert not agent.armed


def test_agent_with_exported_model_classifier():
    """El agente funciona con FrameClassifier("model") sobre ml/export/model.json."""
    from desktop.agent import FrameClassifier
    from gesturelab.classifiers import DEFAULT_MODEL_PATH

    if not DEFAULT_MODEL_PATH.exists():
        pytest.skip("no hay model.json exportado")
    rng = np.random.default_rng(11)
    person = Person.sample("m", rng)
    person.noise = 0.0015
    st = simulate_stream([("open_palm", 400), ("fist", 1500), ("open_palm", 500), ("point", 1200)], rng, person,
                         Session.sample("m-s", rng), fps=FPS)
    cfg = load_config(overrides={"classifier": "model"})
    clf = FrameClassifier("model", cfg["model_path"])
    label, conf, probs = clf(Hand(st.landmarks[0], st.handedness, st.aspect))
    assert set(probs) == set(clf.clf.labels) and abs(sum(probs.values()) - 1) < 1e-9 and 0 <= conf <= 1
    actions = SimulatedBackend()
    agent = Agent(cfg, actions, clf)
    evs = []
    for lm, t in zip(st.landmarks, st.times_ms):
        evs += agent.process(Hand(lm, st.handedness, st.aspect), float(t)).events
    assert "armado" in evs and actions.of("move")
