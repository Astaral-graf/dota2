"""Глобальные горячие клавиши через RegisterHotKey (только Windows).

Клавиши в игру не отправляются, помощник их только слушает.
"""
from __future__ import annotations

import logging
import sys
import threading
from typing import Callable

log = logging.getLogger("hotkeys")

MODS = {"alt": 0x1, "ctrl": 0x2, "shift": 0x4, "win": 0x8}
MOD_NOREPEAT = 0x4000
WM_HOTKEY = 0x0312


def parse_combo(combo: str) -> tuple[int, int]:
    """'ctrl+alt+r' -> (модификаторы, виртуальный код клавиши)"""
    mods, vk = 0, 0
    for part in combo.lower().replace(" ", "").split("+"):
        if part in MODS:
            mods |= MODS[part]
        elif len(part) == 1 and part.isalnum():
            vk = ord(part.upper())
        elif part.startswith("f") and part[1:].isdigit() and 1 <= int(part[1:]) <= 24:
            vk = 0x70 + int(part[1:]) - 1
        else:
            raise ValueError(f"Не понимаю клавишу '{part}' в '{combo}'")
    if not vk:
        raise ValueError(f"В '{combo}' нет основной клавиши")
    return mods, vk


def start_hotkeys(bindings: dict[str, str], on_action: Callable[[str], None]) -> None:
    if sys.platform != "win32" or not bindings:
        return

    def run():
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        actions: dict[int, str] = {}
        for i, (combo, action) in enumerate(bindings.items(), start=1):
            try:
                mods, vk = parse_combo(combo)
            except ValueError as e:
                log.warning("%s", e)
                continue
            if user32.RegisterHotKey(None, i, mods | MOD_NOREPEAT, vk):
                actions[i] = action
                log.info("Горячая клавиша %s -> %s", combo, action)
            else:
                log.warning("Не удалось занять %s (уже используется другой программой?)", combo)

        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) != 0:
            if msg.message == WM_HOTKEY and msg.wParam in actions:
                on_action(actions[msg.wParam])

    threading.Thread(target=run, daemon=True, name="hotkeys").start()
