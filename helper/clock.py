"""Плавные игровые часы.

Dota присылает clock_time целыми секундами и не каждый кадр. Между пакетами
досчитываем время сами, но не дальше следующей целой секунды, поэтому часы
никогда не убегают вперёд и не прыгают назад.
"""
from __future__ import annotations

import time
from typing import Callable


class GameClock:
    def __init__(self, offset: float = 0.0, time_fn: Callable[[], float] = time.monotonic):
        self.offset = offset
        self._time = time_fn
        self._base: float | None = None
        self._at = 0.0
        self.paused = False

    def reset(self) -> None:
        self._base = None
        self.paused = False

    def sync(self, clock_time: float, paused: bool) -> None:
        if clock_time != self._base or paused != self.paused:
            self._base = float(clock_time)
            self._at = self._time()
            self.paused = paused

    @property
    def known(self) -> bool:
        return self._base is not None

    def now(self) -> float | None:
        if self._base is None:
            return None
        if self.paused:
            return self._base + self.offset
        return self._base + min(self._time() - self._at, 0.999) + self.offset


def fmt_clock(seconds: float | None) -> str:
    """-0:15, 3:07, 1:02:03"""
    if seconds is None:
        return "--:--"
    sign = "-" if seconds < 0 else ""
    s = int(abs(seconds))
    h, rem = divmod(s, 3600)
    m, s = divmod(rem, 60)
    if h:
        return f"{sign}{h}:{m:02d}:{s:02d}"
    return f"{sign}{m}:{s:02d}"
