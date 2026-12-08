"""La normalización de gesturelab debe reproducir el contrato (contracts/fixtures)."""
import json

import numpy as np
import pytest

from gesturelab.labels import CONTRACTS_DIR
from gesturelab.normalize import normalize, normalize_batch

FIXTURES = json.loads((CONTRACTS_DIR / "fixtures" / "normalize_cases.json").read_text())
TOL = FIXTURES["tolerance"]
assert TOL <= 1e-6


@pytest.mark.parametrize("case", FIXTURES["cases"], ids=lambda c: c["handedness"])
def test_normalize_matches_fixture(case):
    out = normalize(case["landmarks"], case["handedness"])
    assert out.shape == (63,)
    np.testing.assert_allclose(out, case["expected"], atol=TOL, rtol=0)


def test_batch_matches_fixtures():
    lm = np.array([c["landmarks"] for c in FIXTURES["cases"]])
    left = np.array([c["handedness"] == "Left" for c in FIXTURES["cases"]])
    out = normalize_batch(lm, left)
    np.testing.assert_allclose(out, [c["expected"] for c in FIXTURES["cases"]], atol=TOL, rtol=0)


def test_matches_reference_implementation_on_random_inputs():
    import importlib.util

    spec = importlib.util.spec_from_file_location("ref_normalize", CONTRACTS_DIR / "normalize.py")
    ref = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(ref)
    rng = np.random.default_rng(7)
    for i in range(200):
        lm = rng.uniform(0, 1, (21, 3))
        hand = "Left" if i % 2 else "Right"
        np.testing.assert_allclose(normalize(lm, hand), ref.normalize(lm.tolist(), hand), atol=1e-9)


def test_degenerate_returns_zeros():
    assert not normalize([[0.5, 0.5, 0.0]] * 21, "Right").any()


def test_left_is_mirror_of_right():
    rng = np.random.default_rng(0)
    lm = rng.uniform(0, 1, (21, 3))
    mirrored = lm.copy()
    mirrored[:, 0] = 1 - mirrored[:, 0]
    np.testing.assert_allclose(normalize(lm, "Right"), normalize(mirrored, "Left"), atol=1e-12)


@pytest.mark.parametrize("bad", [np.zeros((20, 3)), np.zeros((21, 2))])
def test_rejects_bad_shape(bad):
    with pytest.raises(ValueError):
        normalize(bad, "Right")


def test_rejects_bad_handedness():
    with pytest.raises(ValueError):
        normalize(np.zeros((21, 3)), "left")
