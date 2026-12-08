"""Detector de la señal de ayuda: casos sintéticos de probabilidades con tiempos controlados."""
import numpy as np

from gesturelab.sequence import STEP1, STEP2, HelpSignalConfig, HelpSignalDetector, run_detector

FPS = 30
DT = 1000 / FPS


def _stream(segments):
    """segments: [(etiqueta o None, ms)] -> (proba (N,3), times)."""
    labels = ["none", STEP1, STEP2]
    rows = []
    for lab, ms in segments:
        n = int(round(ms / DT))
        p = np.zeros(3)
        p[labels.index(lab) if lab else 0] = 1.0
        rows += [p] * n
    proba = np.array(rows)
    return proba, np.arange(len(proba)) * DT, labels


def _detections(segments, **kw):
    proba, t, labels = _stream(segments)
    return run_detector(proba, labels, t, HelpSignalConfig(smoothing_frames=1, **kw))


def test_detects_valid_signal_once():
    hits = _detections([(None, 1000), (STEP1, 600), (None, 300), (STEP2, 600), (None, 1000)])
    assert len(hits) == 1
    # se dispara cuando el paso 2 completa min_hold (300 ms) tras empezar en 1900 ms
    assert 2190 <= hits[0] <= 2240


def test_step1_too_short_is_ignored():
    assert len(_detections([(STEP1, 200), (STEP2, 600)])) == 0


def test_step2_too_short_is_ignored():
    assert len(_detections([(STEP1, 600), (STEP2, 200), (None, 1000)])) == 0


def test_gap_too_long_is_ignored():
    assert len(_detections([(STEP1, 600), (None, 2300), (STEP2, 600)])) == 0
    assert len(_detections([(STEP1, 600), (None, 1800), (STEP2, 600)])) == 1


def test_wrong_order_is_ignored():
    assert len(_detections([(STEP2, 800), (STEP1, 800), (None, 500)])) == 0


def test_cooldown_prevents_repeated_alarms():
    seg = [(STEP1, 500), (STEP2, 1500)] * 2
    assert len(_detections(seg, cooldown_ms=10_000)) == 1
    assert len(_detections(seg, cooldown_ms=0)) == 2


def test_lost_hand_counts_as_absence():
    det = HelpSignalDetector(HelpSignalConfig(smoothing_frames=1))
    t, fired = 0.0, False
    for _ in range(20):
        fired |= det.update(t, {STEP1: 1.0}); t += DT
    for _ in range(80):  # 2.6 s sin mano
        fired |= det.update(t, None); t += DT
    for _ in range(20):
        fired |= det.update(t, {STEP2: 1.0}); t += DT
    assert not fired


def test_threshold_controls_sensitivity():
    proba, t, labels = _stream([(STEP1, 600), (STEP2, 600), (None, 500)])
    proba = proba * 0.6
    assert len(run_detector(proba, labels, t, HelpSignalConfig(threshold=0.5, smoothing_frames=1))) == 1
    assert len(run_detector(proba, labels, t, HelpSignalConfig(threshold=0.7, smoothing_frames=1))) == 0


def test_permissive_step2_accepts_plain_fist():
    det_strict = HelpSignalDetector(HelpSignalConfig(smoothing_frames=1))
    det_perm = HelpSignalDetector(HelpSignalConfig(smoothing_frames=1, step2_extra=("fist",)))
    t, hits = 0.0, [0, 0]
    for lab, n in [(STEP1, 20), ("fist", 20)]:
        for _ in range(n):
            hits[0] += det_strict.update(t, {lab: 1.0})
            hits[1] += det_perm.update(t, {lab: 1.0})
            t += DT
    assert hits == [0, 1]


def test_run_detector_does_not_mutate_config():
    cfg = HelpSignalConfig(step2_extra=("fist",))
    proba, t, labels = _stream([(STEP1, 600), (STEP2, 600)])
    run_detector(np.column_stack([proba, np.zeros(len(proba))]), labels + ["fist"], t, cfg)
    assert cfg.step2_extra == ("fist",)
