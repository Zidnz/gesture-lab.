import numpy as np
import pytest

from desktop.filters import OneEuroFilter
from desktop.smoothing import GestureSmoother


def test_one_euro_reduces_jitter_when_still():
    rng = np.random.default_rng(0)
    f = OneEuroFilter(min_cutoff=1.0, beta=0.5)
    raw = 0.5 + rng.normal(0, 0.01, 300)
    out = np.array([f(i / 30, x) for i, x in enumerate(raw)])
    assert out[30:].std() < raw[30:].std() / 3


def test_one_euro_follows_fast_motion_with_little_lag():
    f = OneEuroFilter(min_cutoff=1.0, beta=5.0)
    t = np.arange(60) / 30
    x = np.clip(t * 2, 0, 1)  # recorre la pantalla en 0.5 s
    out = [f(ti, xi) for ti, xi in zip(t, x)]
    assert abs(out[-1] - 1.0) < 0.02


def test_smoother_hysteresis_ignores_single_glitches():
    s = GestureSmoother(window=6, enter=4, exit=2)
    seq = ["point"] * 6 + ["pinch"] + ["point"] * 3 + ["pinch"] * 5
    out = [s.update(x) for x in seq]
    assert out[5] == "point" and out[6] == "point"  # un cuadro suelto no cambia nada
    assert out[-1] == "pinch"
    assert "none" not in out[4:]


def test_smoother_rejects_bad_params():
    with pytest.raises(ValueError):
        GestureSmoother(window=4, enter=5, exit=1)
