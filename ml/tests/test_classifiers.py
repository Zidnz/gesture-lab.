"""Clasificador de reglas: sentido geométrico y prueba de humo con manos reales públicas."""
import json
from pathlib import Path

import numpy as np
import pytest

from gesturelab.classifiers import Prediction, RuleClassifier
from gesturelab.dataset import features
from gesturelab.labels import LABELS
from gesturelab.synthetic import make_dataset

PUBLIC = json.loads((Path(__file__).parent / "fixtures" / "public_hands.json").read_text())["cases"]


@pytest.mark.parametrize("case", [c for c in PUBLIC if c["label"]], ids=lambda c: c["image"])
def test_rules_on_public_real_hands(case):
    pred = RuleClassifier().predict(case["landmarks"], case["handedness"], case["aspect"])
    assert isinstance(pred, Prediction)
    assert pred.label == case["label"]
    assert 0.5 <= pred.confidence <= 1.0


def test_rules_output_contract_labels_and_beat_chance():
    df = make_dataset(n_participants=2, bursts_per_class=1, frames_per_burst=20, seed=9)
    labels, conf = RuleClassifier().predict_features(features(df))
    assert set(labels) <= set(LABELS)
    assert ((conf >= 0.5) & (conf <= 1)).all()
    acc = (labels == df["label"].to_numpy()).mean()
    assert acc > 0.6  # azar = 1/9


def test_rules_degenerate_input_is_none():
    assert RuleClassifier().predict(np.full((21, 3), 0.5), "Right").label == "none"
