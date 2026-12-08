import numpy as np
import pytest

from falldet import synthetic
from falldet.dataset import FallEvent
from falldet.detector import AlarmLogic, ThresholdDetector
from falldet.evaluation import SeqScores, evaluate_events, poisson_ci, select_threshold, threshold_curve
from falldet.features import sequence_windows


def _baseline_alarms(t, kp):
    det = ThresholdDetector()
    w = sequence_windows(t, kp)
    return AlarmLogic(det.default_threshold, k=2).alarms(w.t_end.to_numpy(), det.score(w))


def test_baseline_fires_on_synthetic_fall_near_impact():
    t, kp, impact = synthetic.fall()
    alarms = _baseline_alarms(t, kp)
    assert len(alarms) == 1
    assert -0.5 <= alarms[0] - impact <= 1.5


def test_baseline_silent_on_adl():
    for t, kp in [synthetic.standing(), synthetic.sit_down(), synthetic.lie_down_slowly()]:
        assert _baseline_alarms(t, kp) == []


def test_alarm_needs_k_consecutive_windows():
    logic = AlarmLogic(0.5, k=3)
    t = np.arange(10) * 0.1
    s = np.array([0, 1, 1, 0, 1, 1, 0, 0, 0, 0], dtype=float)
    assert logic.alarms(t, s) == []
    s2 = np.array([0, 1, 1, 1, 0, 0, 0, 0, 0, 0], dtype=float)
    assert logic.alarms(t, s2) == pytest.approx([0.3])


def test_refractory_period_merges_alarms():
    logic = AlarmLogic(0.5, k=1, refractory=5.0)
    t = np.arange(0, 12, 1.0)
    s = np.ones_like(t)
    assert logic.alarms(t, s) == [0.0, 5.0, 10.0]


def test_online_and_batch_agree():
    t = np.arange(50) * 0.1
    s = np.random.default_rng(0).random(50)
    batch = AlarmLogic(0.7, k=2, refractory=1.0).alarms(t, s)
    logic = AlarmLogic(0.7, k=2, refractory=1.0)
    online = [ti for ti, si in zip(t, s) if logic.update(ti, si)]
    assert batch == online


def test_event_metrics():
    t = np.arange(0, 10, 0.1)
    ev = {"fall-01": FallEvent("fall-01", 4.0, 5.0, True),
          "fall-02": FallEvent("fall-02", 4.0, 5.0, True),
          "adl-01": FallEvent("adl-01", None, None, False)}
    s_hit = np.where((t > 5.2) & (t < 6), 1.0, 0.0)      # detectada, latencia ~0.3 s
    s_miss = np.where((t > 1) & (t < 1.5), 1.0, 0.0)     # alarma ANTES de la caída: falsa + perdida
    s_adl = np.where((t > 7) & (t < 7.5), 1.0, 0.0)      # falsa alarma en ADL
    scores = {k: SeqScores(t, s) for k, s in zip(ev, [s_hit, s_miss, s_adl])}
    summ, per = evaluate_events(scores, ev, threshold=0.5, k=2)
    assert summ["recall"] == 0.5
    assert summ["false_alarms"] == 2
    assert abs(summ["latency_median"] - 0.3) < 0.11
    # tiempo normal: 4 s antes de cada caída + 10 s de ADL
    assert abs(summ["normal_minutes"] * 60 - 18.0) < 0.2


def test_threshold_policy_prefers_highest_threshold_meeting_recall():
    t = np.arange(0, 10, 0.1)
    ev = {"fall-01": FallEvent("fall-01", 4.0, 5.0, True), "adl-01": FallEvent("adl-01", None, None, False)}
    scores = {"fall-01": SeqScores(t, np.where((t > 5) & (t < 6), 0.8, 0.0)),
              "adl-01": SeqScores(t, np.where((t > 2) & (t < 3), 0.4, 0.0))}
    curve = threshold_curve(scores, ev, thresholds=np.array([0.3, 0.5, 0.7, 0.9]))
    assert select_threshold(curve, 0.9) == 0.7
    assert curve.set_index("threshold").loc[0.3, "false_alarms"] == 1


def test_poisson_ci_contains_rate():
    lo, hi = poisson_ci(3, 1.0)
    assert lo < 3 < hi
    assert poisson_ci(0, 1.0)[0] == 0.0
