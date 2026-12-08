"""Acciones del sistema detrás de una interfaz, para poder simularlas en pruebas.

- SimulatedBackend: registra las acciones en una lista; no toca el mouse ni el teclado.
- PynputBackend: mueve el mouse y manda teclas reales con pynput.

Las coordenadas del cursor son normalizadas: (0, 0) esquina superior izquierda, (1, 1) inferior derecha.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Protocol


class ActionBackend(Protocol):
    def move(self, x: float, y: float) -> None: ...
    def click(self, button: str = "left") -> None: ...
    def scroll(self, clicks: int) -> None: ...
    def press(self, key: str) -> None: ...
    def release_all(self) -> None: ...


@dataclass
class SimulatedBackend:
    log: list = field(default_factory=list)
    cursor: tuple = (0.5, 0.5)

    def move(self, x: float, y: float) -> None:
        self.cursor = (x, y)
        self.log.append(("move", round(x, 4), round(y, 4)))

    def click(self, button: str = "left") -> None:
        self.log.append(("click", button))

    def scroll(self, clicks: int) -> None:
        self.log.append(("scroll", clicks))

    def press(self, key: str) -> None:
        self.log.append(("press", key))

    def release_all(self) -> None:
        self.log.append(("release_all",))

    def of(self, kind: str) -> list:
        return [a for a in self.log if a[0] == kind]


def screen_size(default: tuple[int, int] = (1920, 1080)) -> tuple[int, int]:
    try:
        import tkinter

        root = tkinter.Tk()
        root.withdraw()
        size = (root.winfo_screenwidth(), root.winfo_screenheight())
        root.destroy()
        return size
    except Exception:  # sin pantalla o sin tkinter
        return default


class PynputBackend:  # pragma: no cover - mueve el mouse real
    def __init__(self, screen: tuple[int, int] | None = None):
        from pynput import keyboard, mouse

        self._mouse = mouse.Controller()
        self._kb = keyboard.Controller()
        self._Button, self._Key = mouse.Button, keyboard.Key
        self.w, self.h = screen or screen_size()

    def move(self, x: float, y: float) -> None:
        self._mouse.position = (int(x * (self.w - 1)), int(y * (self.h - 1)))

    def click(self, button: str = "left") -> None:
        self._mouse.click(getattr(self._Button, button))

    def scroll(self, clicks: int) -> None:
        self._mouse.scroll(0, clicks)

    def press(self, key: str) -> None:
        k = getattr(self._Key, key, None) or key
        self._kb.press(k)
        self._kb.release(k)

    def release_all(self) -> None:
        for b in (self._Button.left, self._Button.right):
            try:
                self._mouse.release(b)
            except Exception:
                pass
