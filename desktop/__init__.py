"""Agente de escritorio de gesture-lab: controla la PC con gestos de la mano.

Usa el paquete ``gesturelab`` de ml/ (normalización del contrato, clasificadores y
detector de la señal de ayuda). Si no está instalado, se agrega ml/ al path.
"""
import sys
from pathlib import Path

_ML = Path(__file__).resolve().parent.parent / "ml"
try:  # pragma: no cover - depende del entorno
    import gesturelab  # noqa: F401
except ImportError:  # pragma: no cover
    sys.path.insert(0, str(_ML))

__version__ = "0.1.0"
