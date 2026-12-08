import numpy as np
import pytest

from falldet import synthetic
from falldet.features import FEATURES, frame_signals, label_windows, sequence_windows


def test_standing_has_no_drop_and_upright_torso():
    t, kp = synthetic.standing()
    w = sequence_windows(t, kp)
    assert list(w.columns) == ["t_end"] + FEATURES
    assert w.hip_drop.abs().max() < 1e-3
    assert w.torso_angle_end.max() < 1.0
    assert w.missing_frac.max() == 0


def test_fall_produces_drop_speed_and_tilt():
    t, kp, impact = synthetic.fall()
    w = sequence_windows(t, kp)
    at = w.iloc[(w.t_end - (impact + 0.2)).abs().argmin()]
    assert at.hip_drop > 1.0          # ~1.6 torsos (escala = torso de pie)
    assert at.hip_vy_max > 2.0        # torsos/s
    assert at.torso_angle_end > 70
    assert at.aspect_end > 1.0        # acostado: más ancho que alto
    assert at.head_drop > at.hip_drop # la cabeza baja más que la cadera


def test_slow_lie_down_is_slower_than_fall():
    t1, kp1, _ = synthetic.fall()
    t2, kp2 = synthetic.lie_down_slowly()
    v_fall = sequence_windows(t1, kp1).hip_vy_max.max()
    v_lie = sequence_windows(t2, kp2).hip_vy_max.max()
    assert v_fall > 3 * v_lie


def test_sit_down_keeps_torso_upright():
    t, kp = synthetic.sit_down()
    w = sequence_windows(t, kp)
    assert w.torso_angle_end.max() < 20


def test_stillness_after_fall_is_low():
    t, kp, impact = synthetic.fall(after=3.0)
    w = sequence_windows(t, kp)
    late = w[w.t_end > impact + 1.0]
    assert late.stillness_post.max() < 0.05


def test_scale_invariance():
    """Misma caída más lejos de la cámara (cuerpo más pequeño): features casi iguales."""
    t, kp, impact = synthetic.fall()
    small = kp.copy()
    small[:, :, :2] = 0.5 + (small[:, :, :2] - 0.5) * 0.5
    a = sequence_windows(t, kp)
    b = sequence_windows(t, small)
    for c in ["hip_drop", "hip_vy_max", "torso_angle_end", "head_drop"]:
        assert np.allclose(a[c], b[c], rtol=0.05, atol=0.05), c


def test_missing_frames_are_reported_and_do_not_crash():
    t, kp, _ = synthetic.fall()
    kp[20:30] = np.nan
    sig = frame_signals(t, kp)
    assert sig.detected.sum() == len(t) - 10
    w = sequence_windows(t, kp)
    assert w.missing_frac.max() > 0.3
    assert np.isfinite(w.hip_drop).all()


def test_causality_future_does_not_change_past():
    t, kp, impact = synthetic.fall()
    full = sequence_windows(t, kp)
    cut = int(len(t) * 0.5)
    part = sequence_windows(t[:cut], kp[:cut])
    np.testing.assert_allclose(full.iloc[:len(part)][FEATURES].to_numpy(),
                               part[FEATURES].to_numpy(), equal_nan=True)


@pytest.mark.parametrize("window", [1.0, 1.5, 2.0])
def test_window_count(window):
    t, kp = synthetic.standing(seconds=4.0, fps=15)
    w = sequence_windows(t, kp, window=window, min_history=1.0)
    need = min(window, 1.0)
    assert len(w) == int((t >= t[0] + need - 1e-6).sum())
    assert w.t_end.iloc[0] >= need - 1e-6


def test_label_windows():
    t = np.arange(0, 6, 0.5)
    lab = label_windows(t, onset=2.0, impact=3.0)
    assert (lab[t <= 2.0] == 0).all()
    assert (lab[(t > 2.0) & (t < 2.8)] == -1).all()
    assert (lab[(t >= 2.8) & (t <= 4.0)] == 1).all()
    assert (lab[t > 4.0] == -1).all()
    assert (label_windows(t, None, None) == 0).all()
