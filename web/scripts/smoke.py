"""Prueba de humo con Playwright: abre cada ruta en modo simulación, revisa que no haya
errores en consola ni descargas del modelo de MediaPipe, y guarda capturas.

Uso:
    npm run build
    python3 scripts/smoke.py [--out /ruta/capturas] [--routes inicio,dibujar] [--wait 4000]

Requiere: pip install playwright (usa Chrome del sistema si existe, o Chromium de Playwright).
"""
from __future__ import annotations

import argparse
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent

# ruta, escenario, espera (ms), nombre de captura
DEFAULT_SHOTS = [
    ("inicio", "auto", 1500, "inicio"),
    ("dibujar", "auto", 14200, "dibujar"),
    ("portal", "auto", 4200, "portal"),
    ("portal", "auto", 6700, "portal-filtro"),
    ("corazon", "auto", 2200, "corazon"),
    ("corazon", "auto", 10800, "corazon-estallido"),
    ("secreto", "auto", 3400, "secreto-progreso"),
    ("secreto", "auto", 16000, "secreto-carta"),
    ("lab", "gestures", 5600, "lab"),
    ("lab", "help", 5200, "lab-ayuda"),
    ("recuerdos", None, 800, "recuerdos"),
    ("manos", "auto", 3200, "manos-corazon"),
    ("manos", "auto", 6400, "manos-aplauso"),
    ("manos", "auto", 9800, "manos-frase"),
    ("album", "auto", 1000, "album"),
    ("album", "auto", 9600, "album-pie"),
    ("album", "auto", 13200, "album-zoom"),
    ("album", "auto", 17600, "album-presentacion"),
    ("lluvia", "auto", 2500, "lluvia"),
    ("musica", "auto", 2500, "musica"),
    ("dibujar", "swipes", 5200, "dibujar-deslizar"),
]


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(WEB / "smoke-shots"))
    ap.add_argument("--routes", default="")
    ap.add_argument("--prefix", default="")
    ap.add_argument("--mobile", action="store_true", help="también captura en tamaño celular")
    args = ap.parse_args()
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    shots = [s for s in DEFAULT_SHOTS if not args.routes or s[0] in args.routes.split(",")]

    if not (WEB / "dist" / "index.html").exists():
        print("Falta dist/: ejecuta npm run build", file=sys.stderr)
        return 2
    port = free_port()
    server = subprocess.Popen(
        [str(WEB / "node_modules" / ".bin" / "vite"), "preview", "--port", str(port), "--strictPort", "--host", "127.0.0.1"],
        cwd=WEB,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    failures: list[str] = []
    try:
        for _ in range(300):
            try:
                socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        chrome = shutil.which("google-chrome") or "/usr/bin/google-chrome"
        with sync_playwright() as p:
            launch = dict(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
            if os.path.exists(chrome):
                launch["executable_path"] = chrome
            browser = p.chromium.launch(**launch)
            sizes = [("", {"width": 1440, "height": 900}, 1)]
            if args.mobile:
                sizes.append(("-movil", {"width": 390, "height": 844}, 2))
            for suffix, viewport, scale in sizes:
                for route, scenario, wait, name in shots:
                    ctx = browser.new_context(viewport=viewport, device_scale_factor=scale)
                    page = ctx.new_page()
                    errors: list[str] = []
                    model_requests: list[str] = []
                    page.on("console", lambda m: errors.append(f"console.{m.type}: {m.text}") if m.type == "error" else None)
                    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
                    page.on("request", lambda r: model_requests.append(r.url) if ("hand_landmarker" in r.url or "vision_wasm" in r.url) else None)
                    query = f"?replay={scenario}" if scenario else ""
                    url = f"http://127.0.0.1:{port}/{query}#/{'' if route == 'inicio' else route}"
                    page.goto(url)
                    page.wait_for_timeout(wait)
                    path = out / f"{args.prefix}{name}{suffix}.png"
                    page.screenshot(path=str(path))
                    status = "ok"
                    if errors:
                        status = "ERRORES"
                        failures.append(f"{name}{suffix}: " + " | ".join(errors))
                    if model_requests:
                        status = "DESCARGÓ MODELO"
                        failures.append(f"{name}{suffix}: el modo simulación pidió {model_requests}")
                    print(f"[{status}] {name}{suffix} -> {path}")
                    ctx.close()
            browser.close()
    finally:
        try:
            os.killpg(server.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        server.wait(timeout=10)
    if failures:
        print("\nFallas:")
        for f in failures:
            print(" -", f)
        return 1
    print("\nTodo en orden.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
