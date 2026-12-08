"""falldet: prototipo académico de detección de caídas con pose de cuerpo completo.

NO es un dispositivo médico. Ver fall/README.md.
"""

from pathlib import Path

FALL_DIR = Path(__file__).resolve().parent.parent
DATA_RAW = FALL_DIR / "data" / "raw"
DATA_PROCESSED = FALL_DIR / "data" / "processed"
MODELS_DIR = FALL_DIR / "models"
FIGURES_DIR = FALL_DIR / "figures"
RESULTS_DIR = FALL_DIR / "results"

SEED = 42
