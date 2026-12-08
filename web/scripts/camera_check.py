"""Comprueba el camino real de cámara con la cámara falsa de Chrome (patrón de prueba, sin manos):
carga del wasm desde el mismo origen, descarga del modelo, delegado y bucle de detección sin errores.

Uso: npm run build && python3 scripts/camera_check.py [--out captura.png]
"""
from __future__ import annotations

import argparse
import os
import signal
import socket
import subprocess
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

WEB = Path(__file__).resolve().parent.parent


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="")
    ap.add_argument("--route", default="lab")
    args = ap.parse_args()
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    server = subprocess.Popen([str(WEB / "node_modules/.bin/vite"), "preview", "--port", str(port), "--strictPort", "--host", "127.0.0.1"], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        for _ in range(300):
            try:
                socket.create_connection(("127.0.0.1", port), timeout=0.2).close()
                break
            except OSError:
                time.sleep(0.1)
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
            ctx = b.new_context(viewport={"width": 1280, "height": 800}, permissions=["camera"])
            page = ctx.new_page()
            logs: list[str] = []
            page.on("console", lambda m: logs.append(f"{m.type}: {m.text}"))
            page.on("pageerror", lambda e: logs.append(f"pageerror: {e}"))
            reqs: list[str] = []
            page.on("requestfinished", lambda r: reqs.append(r.url) if ("wasm" in r.url or ".task" in r.url) else None)
            page.goto(f"http://127.0.0.1:{port}/#/{args.route}")
            page.wait_for_function("() => { const f = window.__app?.engine?.last; return !!f && f.fps > 0; }", timeout=90000)
            page.wait_for_timeout(3000)
            info = page.evaluate("() => { const a = window.__app; const s = a.activeSource; return { fps: a.engine.last.fps, inf: a.engine.last.inferenceMs, delegate: s && s.delegate, w: s && s.width, h: s && s.height }; }")
            print("estado:", info)
            print("recursos:", *reqs, sep="\n  ")
            errs = [l for l in logs if l.startswith(("error", "pageerror"))]
            print("errores de consola:", errs or "ninguno")
            if args.out:
                page.screenshot(path=args.out)
            b.close()
            return 1 if errs else 0
    finally:
        os.killpg(server.pid, signal.SIGTERM)


if __name__ == "__main__":
    raise SystemExit(main())
