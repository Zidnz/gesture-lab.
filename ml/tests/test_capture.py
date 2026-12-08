"""Lógica de captura sin cámara: estados, conteos, deshacer y esquema del archivo."""
import numpy as np
import pandas as pd

from gesturelab.capture import CaptureConfig, CaptureSession
from gesturelab.dataset import read_raw
from pathlib import Path

from gesturelab.mp import HandObservation


def _hand(rng):
    return HandObservation(rng.uniform(0.3, 0.7, (21, 3)), "Right", 0.97)


def test_burst_cycle_and_files(tmp_path):
    rng = np.random.default_rng(0)
    cfg = CaptureConfig("P01", "s1", frames_per_burst=5, countdown_ms=1000, frame_stride=2)
    out = tmp_path / "P01_s1.csv"
    s = CaptureSession(cfg, out)
    s.select(3)  # point
    t = 0
    s.start(t)
    s.update(t, _hand(rng), (720, 1280))
    assert s.state == "COUNTDOWN"
    for _ in range(80):
        t += 33
        s.update(t, _hand(rng), (720, 1280))
        if s.state == "IDLE":
            break
    assert s.state == "IDLE" and s.counts["point"] == 5
    df = pd.read_csv(out)
    assert len(df) == 5 and set(df["label"]) == {"point"} and df["burst_id"].nunique() == 1
    assert (df["frame_w"] == 1280).all()
    # el archivo es legible por el cargador del dataset
    assert len(read_raw(tmp_path)) == 5


def test_frames_without_hand_are_skipped_and_timeout(tmp_path):
    cfg = CaptureConfig("P01", "s1", frames_per_burst=5, countdown_ms=0, frame_stride=1, burst_timeout_ms=500)
    s = CaptureSession(cfg, tmp_path / "a.csv")
    s.start(0)
    for t in range(0, 700, 33):
        s.update(t, None, (480, 640))
    assert s.state == "IDLE" and sum(s.counts.values()) == 0
    assert "incompleta" in s.message


def test_undo_and_select_locked_while_capturing(tmp_path):
    rng = np.random.default_rng(1)
    cfg = CaptureConfig("P02", "s1", frames_per_burst=3, countdown_ms=0, frame_stride=1)
    out = tmp_path / "b.csv"
    s = CaptureSession(cfg, out)
    s.select(1)
    s.start(0)
    s.update(0, _hand(rng), (480, 640))
    s.select(2)  # ignorado durante la ráfaga
    for t in (33, 66):
        s.update(t, _hand(rng), (480, 640))
    assert s.counts["open_palm"] == 3 and s.label == "open_palm"
    s.undo()
    assert s.counts["open_palm"] == 0 and not out.exists()


def test_model_download_is_pinned_and_verifies_sha256(tmp_path, monkeypatch):
    import pytest

    from gesturelab import mp

    def fake_download(url, dest):
        assert "/latest/" not in url  # versión fija del modelo
        Path(dest).write_bytes(b"no es el modelo")

    monkeypatch.setattr(mp.urllib.request, "urlretrieve", fake_download)
    monkeypatch.setenv("GESTURELAB_MODEL_DIR", str(tmp_path))
    with pytest.raises(RuntimeError, match="SHA-256"):
        mp.ensure_model()
    assert list(tmp_path.iterdir()) == []  # no queda un modelo corrupto en caché
