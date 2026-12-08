"""Uso: python -m desktop [--profile mouse|presentacion] [--classifier rules|model] [--dry-run] [--no-preview]

Ejecutar desde la raíz del repositorio. Ver desktop/README.md.
"""
from __future__ import annotations

import argparse
import sys


def main(argv=None) -> int:
    from .config import load_config

    p = argparse.ArgumentParser(prog="python -m desktop", description="Controla la PC con gestos de la mano.")
    p.add_argument("--config", help="YAML con cambios sobre desktop/config.yaml")
    p.add_argument("--profile", choices=["mouse", "presentacion"])
    p.add_argument("--classifier", choices=["rules", "model"])
    p.add_argument("--camera", type=int)
    p.add_argument("--video", help="archivo de video en lugar de cámara (pruebas)")
    p.add_argument("--no-preview", action="store_true", help="sin ventana de vista previa")
    p.add_argument("--dry-run", action="store_true", help="simular acciones: no mueve el mouse ni manda teclas")
    p.add_argument("--no-help-signal", action="store_true", help="desactivar la detección de la señal de ayuda")
    a = p.parse_args(argv)

    over: dict = {}
    if a.profile:
        over["profile"] = a.profile
    if a.classifier:
        over["classifier"] = a.classifier
    if a.camera is not None:
        over["camera"] = {"index": a.camera}
    if a.no_help_signal:
        over["help_signal"] = {"enabled": False}
    cfg = load_config(a.config, over)

    from .actions import PynputBackend, SimulatedBackend
    from .agent import Agent
    from .alerts import LocalAlerter
    from .camera import run

    if cfg["classifier"] == "model":
        print("AVISO: ml/export/model.json se entrenó con datos sintéticos hasta que reentrenes con tus datos; "
              "las reglas son más confiables por ahora.", file=sys.stderr)
    actions = SimulatedBackend() if a.dry_run else PynputBackend()
    hs = cfg["help_signal"]
    alerter = LocalAlerter(hs["log_path"], hs["sound"], hs["notify"]) if hs.get("enabled", True) else None
    agent = Agent(cfg, actions, alerter=alerter)
    code = run(agent, cfg["camera"]["index"], cfg["camera"]["width"], cfg["camera"]["height"],
               preview=not a.no_preview, panic_hotkey=cfg["safety"]["panic_hotkey"], video=a.video)
    if a.dry_run:
        print(f"Acciones simuladas: {len(actions.log)}")
    return code


if __name__ == "__main__":
    raise SystemExit(main())
