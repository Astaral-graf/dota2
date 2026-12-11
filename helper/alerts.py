"""Уведомления, которые рисует оверлей."""
from __future__ import annotations

import time
from dataclasses import dataclass, field


@dataclass
class Alert:
    key: str                     # одинаковый key = одно и то же уведомление (без дублей)
    title: str
    subtitle: str = ""
    color: str = "#ffffff"
    deadline: float | None = None  # игровое время события; None = просто сообщение
    lead: float = 0.0            # за сколько секунд до deadline показали (для полоски)
    hold: float = 3.0            # сколько держать после deadline (или всего, если deadline нет)
    sound: str | None = None
    voice: str | None = None
    flash: bool = False          # вспышка по краям экрана в момент deadline
    created: float = field(default_factory=time.monotonic)
    flashed: bool = False

    def remaining(self, clock: float | None) -> float | None:
        if self.deadline is None or clock is None:
            return None
        return self.deadline - clock

    def expired(self, clock: float | None, wall: float) -> bool:
        if self.deadline is None:
            return wall - self.created > self.hold
        if clock is None:
            return wall - self.created > self.lead + self.hold + 5
        return clock > self.deadline + self.hold


class AlertManager:
    def __init__(self, max_visible: int = 6):
        self.max_visible = max_visible
        self._alerts: dict[str, Alert] = {}

    def push(self, alert: Alert) -> bool:
        """True, если уведомление новое (тогда стоит проиграть звук)."""
        is_new = alert.key not in self._alerts
        self._alerts[alert.key] = alert
        return is_new

    def clear(self) -> None:
        self._alerts.clear()

    def active(self, clock: float | None, wall: float | None = None) -> list[Alert]:
        wall = time.monotonic() if wall is None else wall
        for k in [k for k, a in self._alerts.items() if a.expired(clock, wall)]:
            del self._alerts[k]
        items = sorted(self._alerts.values(), key=lambda a: a.created)
        return items[-self.max_visible:]
