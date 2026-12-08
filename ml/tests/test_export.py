"""Exportación: model.json válido contra el esquema e inferencia NumPy idéntica a scikit-learn."""
import json

import numpy as np
import pytest

from gesturelab.classifiers import DEFAULT_MODEL_PATH, ModelClassifier, forward, softmax
from gesturelab.dataset import features
from gesturelab.labels import LABELS, ML_DIR
from gesturelab.modeling import export_dict, make_model, validate_model_dict
from gesturelab.normalize import normalize
from gesturelab.synthetic import make_dataset

CASES_PATH = ML_DIR / "export" / "model_cases.json"


@pytest.fixture(scope="module")
def small_model():
    df = make_dataset(n_participants=3, sessions_per_participant=1, bursts_per_class=2, frames_per_burst=15, seed=2)
    X, y = features(df), df["label"].to_numpy()
    pipe = make_model("mlp", seed=0)
    pipe.set_params(mlpclassifier__max_iter=60)
    pipe.fit(X, y)
    return pipe, X


def test_numpy_inference_equals_sklearn(small_model):
    pipe, X = small_model
    model = export_dict(pipe, n_samples=len(X))
    validate_model_dict(model)
    np.testing.assert_allclose(forward(model, X), pipe.predict_proba(X), atol=1e-9)
    assert model["labels"] == list(pipe.classes_)


def test_temperature_is_folded_into_last_layer(small_model):
    pipe, X = small_model
    plain = export_dict(pipe, n_samples=len(X))
    hot = export_dict(pipe, n_samples=len(X), temperature=2.5)
    np.testing.assert_allclose(forward(hot, X), softmax(forward(plain, X, logits=True) / 2.5), atol=1e-12)
    # la temperatura no cambia la clase predicha
    assert (forward(hot, X).argmax(1) == pipe.predict_proba(X).argmax(1)).all()


def test_json_roundtrip_is_exact(small_model, tmp_path):
    pipe, X = small_model
    model = export_dict(pipe, n_samples=len(X), threshold=0.8)
    path = tmp_path / "m.json"
    path.write_text(json.dumps(model))
    clf = ModelClassifier(path)
    np.testing.assert_allclose(clf.predict_proba_features(X), pipe.predict_proba(X), atol=1e-12)
    assert clf.threshold == 0.8


def test_schema_rejects_bad_models(small_model):
    import jsonschema

    pipe, X = small_model
    model = export_dict(pipe, n_samples=len(X))
    with pytest.raises(jsonschema.ValidationError):
        validate_model_dict({**model, "input_dim": 62})
    bad = json.loads(json.dumps(model))
    bad["layers"][0]["W"] = bad["layers"][0]["W"][:10]
    with pytest.raises(ValueError):
        validate_model_dict(bad)


def test_threshold_rejects_to_none(small_model):
    pipe, X = small_model
    clf = ModelClassifier(export_dict(pipe, n_samples=len(X)), threshold=1.01)
    labels, _ = clf.predict_features(X[:5])
    assert set(labels) == {"none"}


@pytest.mark.skipif(not DEFAULT_MODEL_PATH.exists(), reason="no hay model.json exportado")
def test_exported_model_is_valid_and_matches_cases():
    model = json.loads(DEFAULT_MODEL_PATH.read_text())
    validate_model_dict(model)
    assert set(model["labels"]) == set(LABELS)
    cases = json.loads(CASES_PATH.read_text())
    clf = ModelClassifier(model)
    assert clf.threshold == cases["confidence_threshold"]
    for c in cases["cases"]:
        x = normalize(c["landmarks"], c["handedness"], c["aspect"])
        np.testing.assert_allclose(x, c["features"], atol=1e-9)
        np.testing.assert_allclose(forward(model, x[None])[0], c["probabilities"], atol=cases["tolerance"])
        assert clf.predict(c["landmarks"], c["handedness"], c["aspect"]).label == c["label"]
    assert len({c["aspect"] for c in cases["cases"]}) >= 2  # casos con más de una relación de aspecto
