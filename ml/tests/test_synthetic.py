"""El generador sintético produce datos con el esquema del dataset real y propiedades esperadas."""
import numpy as np
import pytest

from gesturelab.dataset import features, validate
from gesturelab.labels import LABELS, NONE
from gesturelab.normalize import normalize
from gesturelab.synthetic import (
    FINGERS, LANDMARK_COLS, META_COLS, PROTOS, Person, Session, make_dataset, render, sample_pose, simulate_stream,
)


@pytest.fixture(scope="module")
def small():
    return make_dataset(n_participants=3, sessions_per_participant=2, bursts_per_class=2, frames_per_burst=10, seed=1)


def test_schema_and_all_labels(small):
    assert list(small.columns) == META_COLS + LANDMARK_COLS
    validate(small)
    assert set(small["label"]) == set(LABELS)
    assert small.groupby("label").size().nunique() == 1  # balanceado por diseño


def test_reproducible_with_seed():
    a = make_dataset(n_participants=2, bursts_per_class=1, frames_per_burst=5, seed=3)
    b = make_dataset(n_participants=2, bursts_per_class=1, frames_per_burst=5, seed=3)
    c = make_dataset(n_participants=2, bursts_per_class=1, frames_per_burst=5, seed=4)
    assert a.equals(b)
    assert not a[LANDMARK_COLS].equals(c[LANDMARK_COLS])


def test_groups_and_handedness(small):
    assert small["participant"].nunique() == 3
    assert small.groupby("participant")["session"].nunique().eq(2).all()
    assert set(small["hand"]) <= {"Left", "Right"}
    # cada ráfaga es de una sola persona, sesión, mano y etiqueta
    assert small.groupby("burst_id")[["participant", "session", "hand", "label"]].nunique().eq(1).all().all()


def test_features_finite_and_unit_scale(small):
    X = features(small)
    assert X.shape == (len(small), 63) and np.isfinite(X).all()
    mid = X[:, 27:30]
    np.testing.assert_allclose(np.linalg.norm(mid, axis=1), 1.0, atol=1e-9)


def _tip_dist(X, a, b):
    p = X.reshape(-1, 21, 3)
    return np.linalg.norm(p[:, a] - p[:, b], axis=1)


def _extended(X, finger):
    p = X.reshape(-1, 21, 3)
    mcp, pip_, _, tip = FINGERS[finger]
    return np.linalg.norm(p[:, tip], axis=1) > np.linalg.norm(p[:, pip_], axis=1)


def test_geometry_matches_label_semantics(small):
    X = features(small)
    y = small["label"].to_numpy()
    fingers = ["index", "middle", "ring", "pinky"]
    ext = {f: _extended(X, f) for f in fingers}
    assert all(ext[f][y == "open_palm"].mean() > 0.95 for f in fingers)
    assert all(ext[f][y == "palm_thumb_tucked"].mean() > 0.95 for f in fingers)
    assert all((~ext[f][y == "fist"]).mean() > 0.95 for f in fingers)
    assert ext["index"][y == "point"].mean() > 0.95 and (~ext["middle"][y == "point"]).mean() > 0.95
    assert ext["middle"][y == "peace"].mean() > 0.95 and (~ext["ring"][y == "peace"]).mean() > 0.95
    pinch = _tip_dist(X, 4, 8)
    assert np.median(pinch[y == "pinch"]) < 0.2 < np.median(pinch[y == "open_palm"])
    # Pulgar doblado: su punta queda más cerca del meñique que con la palma abierta
    tuck = _tip_dist(X, 4, 17)
    assert np.median(tuck[y == "palm_thumb_tucked"]) < np.median(tuck[y == "open_palm"]) * 0.7


def test_persons_differ():
    rng = np.random.default_rng(0)
    a, b = Person.sample("a", rng), Person.sample("b", rng)
    assert not np.allclose(a.finger_len, b.finger_len)


def test_left_hand_normalizes_like_right():
    rng = np.random.default_rng(5)
    person, session = Person.sample("p", rng), Session.sample("s", rng)
    pose = sample_pose("peace", 4, rng, person, session)
    center = np.tile([0.5, 0.5], (4, 1))
    person.noise = 0.0
    r = render(pose, person, session, np.random.default_rng(1), center=center, is_left=np.zeros(4, bool))
    l = render(pose, person, session, np.random.default_rng(1), center=center, is_left=np.ones(4, bool))
    for i in range(4):
        np.testing.assert_allclose(normalize(r[i], "Right", session.aspect), normalize(l[i], "Left", session.aspect),
                                   atol=1e-9)


def test_aspect_correction_makes_resolution_irrelevant():
    """La misma pose renderizada a 4:3 y a 16:9 da el mismo vector solo si se corrige el aspecto."""
    rng = np.random.default_rng(8)
    person = Person.sample("p", rng)
    person.noise = 0.0
    pose = sample_pose("point", 3, rng, person, Session.sample("s", rng))
    out = {}
    for w, h in [(640, 480), (1280, 720)]:
        sess = Session(sid="s", hand_scale=0.2, noise_mult=1.0, aspect=w / h, frame=(w, h))
        lm = render(pose, person, sess, np.random.default_rng(0), center=np.tile([0.5, 0.5], (3, 1)))
        out[(w, h)] = (lm, w / h)
    (a, ra), (b, rb) = out.values()
    for i in range(3):
        np.testing.assert_allclose(normalize(a[i], "Right", ra), normalize(b[i], "Right", rb), atol=1e-9)
        assert np.abs(normalize(a[i], "Right") - normalize(b[i], "Right")).max() > 0.05


def test_frame_columns(small):
    assert set(zip(small["frame_w"], small["frame_h"])) <= {(640, 480), (1280, 720)}


def test_stream_labels_and_timing():
    rng = np.random.default_rng(2)
    st = simulate_stream([("open_palm", 500), ("fist", 1000)], rng, fps=30)
    lm, labels, t = st
    assert st.aspect in (4 / 3, 16 / 9) and st.handedness == "Right"
    assert lm.shape == (len(labels), 21, 3)
    assert labels[0] == "open_palm" and labels[-1] == "fist"
    assert NONE in labels  # la transición se etiqueta como "none"
    assert np.all(np.diff(t) > 0)


def test_protos_cover_contract():
    assert set(PROTOS) | {NONE} == set(LABELS)
