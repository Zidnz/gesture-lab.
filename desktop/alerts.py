"""Alerta LOCAL de la señal de ayuda: registro, sonido y notificación del sistema.

Nada se envía a la red. Las notificaciones usan herramientas del propio sistema
operativo (notify-send en Linux, osascript en macOS, PowerShell en Windows); si no
están disponibles, la alerta queda en consola y en el registro.
"""
from __future__ import annotations

import platform
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

TITLE = "gesture-lab: señal de ayuda detectada"
BODY = "Se detectó la señal de ayuda frente a la cámara. Esta alerta es local y no se envió a nadie."


class LocalAlerter:
    def __init__(self, log_path: str | Path, sound: bool = True, notify: bool = True):
        self.log_path = Path(log_path).expanduser()
        self.sound, self.notify = sound, notify
        self.count = 0

    def __call__(self, t_ms: float, detail: str = "") -> None:
        self.count += 1
        stamp = datetime.now().isoformat(timespec="seconds")
        self.log_path.parent.mkdir(parents=True, exist_ok=True)
        with self.log_path.open("a", encoding="utf-8") as f:
            f.write(f"{stamp}\tseñal de ayuda\t{detail}\n")
        print(f"\n[ALERTA] {TITLE} ({stamp}). Registro: {self.log_path}", file=sys.stderr)
        if self.sound:
            print("\a", end="", file=sys.stderr, flush=True)
        if self.notify:
            self._notify()

    def _notify(self) -> None:  # pragma: no cover - depende del sistema
        system = platform.system()
        try:
            if system == "Linux" and shutil.which("notify-send"):
                cmd = ["notify-send", "-u", "critical", TITLE, BODY]
            elif system == "Darwin":
                cmd = ["osascript", "-e", f'display notification "{BODY}" with title "{TITLE}" sound name "Sosumi"']
            elif system == "Windows":
                cmd = ["powershell", "-NoProfile", "-Command",
                       "[System.Media.SystemSounds]::Exclamation.Play();"
                       f"Add-Type -AssemblyName PresentationFramework;"
                       f"[System.Windows.MessageBox]::Show('{BODY}','{TITLE}') | Out-Null"]
            else:
                return
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            pass
