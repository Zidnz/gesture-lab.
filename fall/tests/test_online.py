import numpy as np

from falldet import synthetic
from falldet.detector import AlarmLogic, ThresholdDetector
from falldet.features import sequence_windows
from falldet.online import OnlineDetector


def test_online_scores_match_batch_pipeline():
    """La demo en vivo debe calcular lo mismo que el entrenamiento por lotes."""
    t, kp, _ = synthetic.fall(after=3.0)
    batch = sequence_windows(t, kp)
    det = OnlineDetector(model=None)
    online = [det.update(ti, ki) for ti, ki in zip(t, kp)]
    online = {round(s.t, 6): s.score for s in online if s.features}
    expected = ThresholdDetector().score(batch)
    for te, sc in zip(batch.t_end, expected):
        assert abs(online[round(te, 6)] - sc) < 1e-9


def test_online_alarm_on_fall_only():
    t, kp, impact = synthetic.fall()
    det = OnlineDetector(model=None)
    alarms = [s.t for s in (det.update(ti, ki) for ti, ki in zip(t, kp)) if s.alarm]
    assert len(alarms) == 1 and abs(alarms[0] - impact) < 1.5
    det.reset()
    t2, kp2 = synthetic.lie_down_slowly()
    assert not any(det.update(ti, ki).alarm for ti, ki in zip(t2, kp2))


def test_online_with_trained_style_model():
    """Cualquier objeto con predict_proba sirve como modelo."""
    class Dummy:
        def predict_proba(self, X):
            p = (X["hip_vy_max"].fillna(0).to_numpy() > 2).astype(float)
            return np.c_[1 - p, p]

    t, kp, impact = synthetic.fall()
    det = OnlineDetector(model=Dummy(), threshold=0.5, k=2)
    alarms = [s.t for s in (det.update(ti, ki) for ti, ki in zip(t, kp)) if s.alarm]
    assert len(alarms) == 1


def test_missing_pose_frames_do_not_raise():
    t, kp = synthetic.standing()
    kp[10:40] = np.nan
    det = OnlineDetector(model=None)
    steps = [det.update(ti, ki) for ti, ki in zip(t, kp)]
    assert not any(s.alarm for s in steps)


def test_alarm_logic_refractory_in_online_use():
    logic = AlarmLogic(0.5, k=1, refractory=10)
    assert logic.update(0.0, 1.0) is True
    assert logic.update(5.0, 1.0) is False
    assert logic.update(10.0, 1.0) is True
