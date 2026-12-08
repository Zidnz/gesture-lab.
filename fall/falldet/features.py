"""Señales por cuadro y features por ventana deslizante.

Convenciones:
- MediaPipe entrega x, y normalizadas en [0, 1] y la `y` crece hacia ABAJO.
  Por eso una caída es un AUMENTO de `y` de la cadera.
- Para que las medidas no dependan de qué tan lejos está la persona de la
  cámara, las distancias se expresan en "largos de torso" (distancia entre el
  punto medio de los hombros y el de las caderas). La referencia de escala es
  el máximo largo de torso visto en los últimos `scale_horizon` segundos (el
  torso de pie es el más largo; acostado y visto de frente se acorta). Se usan
  10 s: con 3 s, a una persona que lleva más de 3 s acostada se le encogía la
  referencia y cualquier movimiento pequeño parecía enorme.
- Todo es CAUSAL: cada valor solo usa el pasado. Así lo que se entrena con
  video grabado es lo mismo que corre en vivo en la demo.
"""

from __future__ import annotations

import warnings

import numpy as np
import pandas as pd

from .pose import L_HIP, L_SHOULDER, NOSE, R_HIP, R_SHOULDER

FEATURES = [
    "hip_drop",            # caída de la cadera dentro de la ventana (largos de torso)
    "hip_vy_max",          # máxima velocidad hacia abajo de la cadera (torsos/s)
    "hip_acc_max",         # máxima aceleración vertical absoluta (torsos/s^2)
    "torso_angle_end",     # ángulo del torso vs. la vertical al final (grados; 0 = erguido)
    "torso_angle_change",  # cuánto se inclinó el torso dentro de la ventana (grados)
    "aspect_end",          # ancho/alto de la caja del cuerpo al final (>1 = más ancho que alto)
    "aspect_change",       # aumento de esa relación dentro de la ventana
    "head_drop",           # caída de la cabeza (nariz) dentro de la ventana (largos de torso)
    "stillness_post",      # movimiento medio de los puntos en el último tramo (bajo = inmóvil)
    "missing_frac",        # fracción de cuadros sin persona detectada en la ventana
]
# El modelo NO usa `missing_frac`: en este dataset las ADL pierden la detección
# más seguido que las caídas (persona tapada por muebles o fuera de cuadro), así
# que el modelo aprendería "si no te veo, no es caída", un atajo del dataset que
# sería peligroso en una casa real. Se conserva como diagnóstico.
MODEL_FEATURES = [f for f in FEATURES if f != "missing_frac"]


def _causal_smooth(x: np.ndarray, k: int) -> np.ndarray:
    """Media móvil causal de k muestras que ignora NaN."""
    if k <= 1:
        return x.copy()
    s = pd.Series(x)
    return s.rolling(k, min_periods=1).mean().to_numpy()


def frame_signals(t: np.ndarray, kp: np.ndarray, image_aspect: float = 4 / 3,
                  smooth: int = 3, scale_horizon: float = 10.0) -> pd.DataFrame:
    """Convierte keypoints (T, 33, 4) en señales por cuadro.

    image_aspect = ancho/alto de la imagen original; corrige x para que los
    ángulos se midan en proporciones reales de píxel.
    """
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # cuadros sin persona: NaN esperado
        return _frame_signals(t, kp, image_aspect, smooth, scale_horizon)


def _frame_signals(t, kp, image_aspect, smooth, scale_horizon) -> pd.DataFrame:
    t = np.asarray(t, dtype=float)
    kp = np.asarray(kp, dtype=float)
    detected = ~np.isnan(kp[:, 0, 0])
    x = kp[:, :, 0] * image_aspect
    y = kp[:, :, 1]

    sh_x = (x[:, L_SHOULDER] + x[:, R_SHOULDER]) / 2
    sh_y = (y[:, L_SHOULDER] + y[:, R_SHOULDER]) / 2
    hip_x = (x[:, L_HIP] + x[:, R_HIP]) / 2
    hip_y = (y[:, L_HIP] + y[:, R_HIP]) / 2
    dx, dy = sh_x - hip_x, sh_y - hip_y
    torso_len = np.hypot(dx, dy)
    # Ángulo respecto a la vertical: vector cadera->hombros comparado con "arriba" (0, -1)
    torso_angle = np.degrees(np.arctan2(np.abs(dx), -dy))
    with np.errstate(invalid="ignore", divide="ignore"):
        bw = np.nanmax(x, axis=1) - np.nanmin(x, axis=1)
        bh = np.nanmax(y, axis=1) - np.nanmin(y, axis=1)
        aspect = bw / np.maximum(bh, 1e-6)

    df = pd.DataFrame({
        "t": t, "detected": detected,
        "hip_y": hip_y, "nose_y": y[:, NOSE], "torso_len": torso_len,
        "torso_angle": torso_angle, "aspect": aspect,
    })
    # Escala de referencia causal: máximo largo de torso en el horizonte reciente
    ref = np.full(len(t), np.nan)
    j = 0
    for i in range(len(t)):
        while t[i] - t[j] > scale_horizon:
            j += 1
        seg = torso_len[j:i + 1]
        if np.any(~np.isnan(seg)):
            ref[i] = np.nanmax(seg)
    df["scale"] = pd.Series(ref).ffill().to_numpy()
    df["scale"] = np.maximum(df["scale"].to_numpy(), 0.03)

    # Huecos: arrastrar el último valor conocido (causal) y suavizar
    for c in ["hip_y", "nose_y", "torso_angle", "aspect"]:
        df[c] = _causal_smooth(df[c].ffill().to_numpy(), smooth)

    # Velocidad y aceleración verticales de la cadera, en torsos/s. Solo son
    # válidas cuando el cuadro actual y el anterior tienen detección real.
    dt = np.diff(t, prepend=np.nan)
    both = detected & np.roll(detected, 1)
    both[0] = False
    vy = np.diff(df["hip_y"].to_numpy(), prepend=np.nan) / dt / df["scale"].to_numpy()
    vy[~both] = np.nan
    df["hip_vy"] = vy
    acc = np.diff(vy, prepend=np.nan) / dt
    df["hip_acc"] = acc

    # Movimiento global: mediana de la rapidez de los 33 puntos (torsos/s)
    disp = np.hypot(np.diff(x, axis=0), np.diff(y, axis=0))
    speed = np.nanmedian(disp, axis=1) if len(t) > 1 else np.array([])
    speed = np.concatenate([[np.nan], speed]) / dt / df["scale"].to_numpy()
    speed[~both] = np.nan
    df["speed"] = speed
    return df


def window_features(sig: pd.DataFrame, end: int, window: float = 1.5,
                    tail: float = 0.5) -> dict[str, float]:
    """Features de la ventana (t_end - window, t_end] que termina en el índice `end`."""
    t = sig["t"].to_numpy()
    t_end = t[end]
    start = int(np.searchsorted(t, t_end - window, side="right"))
    w = sig.iloc[start:end + 1]
    tail_mask = w["t"].to_numpy() > t_end - tail
    end_mask = w["t"].to_numpy() > t_end - 0.3
    scale = float(w["scale"].iloc[-1])

    def nanmax(a):
        a = np.asarray(a, dtype=float)
        return float(np.nanmax(a)) if np.any(~np.isnan(a)) else np.nan

    def nanmean(a):
        a = np.asarray(a, dtype=float)
        return float(np.nanmean(a)) if np.any(~np.isnan(a)) else np.nan

    hip = w["hip_y"].to_numpy()
    nose = w["nose_y"].to_numpy()
    ang = w["torso_angle"].to_numpy()
    asp = w["aspect"].to_numpy()
    hip_end = nanmean(hip[end_mask])
    ang_end = nanmean(ang[end_mask])
    asp_end = nanmean(asp[end_mask])
    hip_min = np.nanmin(hip) if np.any(~np.isnan(hip)) else np.nan
    nose_min = np.nanmin(nose) if np.any(~np.isnan(nose)) else np.nan
    return {
        "t_end": float(t_end),
        "hip_drop": (hip_end - hip_min) / scale,
        "hip_vy_max": nanmax(w["hip_vy"]),
        "hip_acc_max": nanmax(np.abs(w["hip_acc"].to_numpy())),
        "torso_angle_end": ang_end,
        "torso_angle_change": ang_end - (np.nanmin(ang) if np.any(~np.isnan(ang)) else np.nan),
        "aspect_end": asp_end,
        "aspect_change": asp_end - (np.nanmin(asp) if np.any(~np.isnan(asp)) else np.nan),
        "head_drop": (nanmean(nose[end_mask]) - nose_min) / scale,
        "stillness_post": nanmean(w["speed"].to_numpy()[tail_mask]),
        "missing_frac": float(1 - w["detected"].mean()),
    }


def sequence_windows(t: np.ndarray, kp: np.ndarray, window: float = 1.5,
                     stride: int = 1, min_history: float = 1.0, **kw) -> pd.DataFrame:
    """Todas las ventanas de una secuencia: una por cuadro, desde que hay al
    menos `min(window, min_history)` segundos de historia.

    Por qué `min_history`: varias caídas del UR Fall duran apenas 2 s y la
    caída empieza a los 0.3-0.5 s; exigir 1.5-2 s completos de historia
    dejaría fuera justo el momento del impacto. Las primeras ventanas son
    entonces parciales. En la demo en vivo esto solo pasa en el primer segundo.
    """
    sig = frame_signals(t, kp, **kw)
    tt = sig["t"].to_numpy()
    need = min(window, min_history)
    rows = []
    for end in range(0, len(tt), stride):
        if tt[end] - tt[0] < need - 1e-6:
            continue
        rows.append(window_features(sig, end, window))
    return pd.DataFrame(rows, columns=["t_end"] + FEATURES)


def label_windows(t_end: np.ndarray, onset: float | None, impact: float | None,
                  pos_before: float = 0.2, pos_after: float = 1.0) -> np.ndarray:
    """Etiqueta de entrenamiento por ventana.

    1  = la ventana termina cerca del impacto: [impact - pos_before, impact + pos_after]
    0  = actividad normal: toda la ADL o, en una caída, antes de que empiece
    -1 = ambigua (durante la caída o ya acostado después): no se usa para entrenar
    """
    t_end = np.asarray(t_end, dtype=float)
    if impact is None:  # ADL: todo es negativo (incluye acostarse a propósito)
        return np.zeros(len(t_end), dtype=int)
    lab = np.full(len(t_end), -1, dtype=int)
    start = onset if onset is not None else impact
    lab[t_end <= start] = 0
    lab[(t_end >= impact - pos_before) & (t_end <= impact + pos_after)] = 1
    return lab
