"""Таймеры по игровому времени: руны, отводы, стаки, Рошан, Аегис."""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable, Iterable

from .alerts import Alert
from .clock import fmt_clock

# если часы прыгнули больше чем на столько (реконнект, перемотка), уведомления не сыплем
MAX_STEP = 3.0


@dataclass
class Rule:
    id: str
    label: str
    at: list[float] = field(default_factory=list)  # разовые моменты
    start: float | None = None                     # периодические: start, start+interval, ...
    interval: float | None = None
    until: float | None = None
    lead: list[float] = field(default_factory=lambda: [10.0])
    color: str = "#ffffff"
    sound: str | None = "soft"
    flash: bool = False
    enabled: bool = True
    zone: str | None = None   # None | "safelane" | "own_jungle"
    group: str | None = None
    panel: bool = True        # показывать в списке ближайших таймеров
    voice: str | None = None
    subtitle: str = ""

    @classmethod
    def from_dict(cls, d: dict) -> "Rule":
        known = {f for f in cls.__dataclass_fields__}
        kw = {k: v for k, v in d.items() if k in known}
        if isinstance(kw.get("lead"), (int, float)):
            kw["lead"] = [kw["lead"]]
        return cls(**kw)

    def occurrences_between(self, a: float, b: float) -> list[float]:
        """Все моменты события t, для которых a < t <= b."""
        out = [t for t in self.at if a < t <= b]
        if self.start is not None and self.interval:
            k = max(0, math.floor((a - self.start) / self.interval) + 1)
            t = self.start + k * self.interval
            while t <= b:
                if t > a and (self.until is None or t <= self.until):
                    out.append(t)
                k += 1
                t = self.start + k * self.interval
        return sorted(set(out))

    def next_occurrence(self, clock: float) -> float | None:
        cands = [t for t in self.at if t > clock]
        if self.start is not None and self.interval:
            if clock < self.start:
                t = self.start
            else:
                t = self.start + (math.floor((clock - self.start) / self.interval) + 1) * self.interval
            if self.until is None or t <= self.until:
                cands.append(t)
        return min(cands) if cands else None


@dataclass
class Context:
    """Что движку нужно знать об игроке, чтобы решить, показывать ли таймер."""
    alive: bool = True
    zone_check: Callable[[str], bool] | None = None  # zone -> подходит ли позиция героя


class TimerEngine:
    def __init__(self, rules: Iterable[Rule]):
        self.rules: list[Rule] = list(rules)
        self.disabled_groups: set[str] = set()
        self._prev: float | None = None
        # разовые таймеры (Рошан, Аегис), добавляются во время игры
        self.oneshots: dict[str, Rule] = {}

    @classmethod
    def from_config(cls, cfg: dict) -> "TimerEngine":
        return cls(Rule.from_dict(d) for d in cfg.get("timers", []))

    def reset(self) -> None:
        self._prev = None
        self.oneshots.clear()

    def toggle_group(self, group: str) -> bool:
        """Переключает группу, возвращает True, если группа теперь включена."""
        if group in self.disabled_groups:
            self.disabled_groups.discard(group)
            return True
        self.disabled_groups.add(group)
        return False

    def add_oneshot(self, rule: Rule) -> None:
        self.oneshots[rule.id] = rule

    def remove_oneshot(self, rule_id: str) -> None:
        self.oneshots.pop(rule_id, None)

    def _all_rules(self) -> list[Rule]:
        return self.rules + list(self.oneshots.values())

    def _active(self, rule: Rule, ctx: Context) -> bool:
        if not rule.enabled or (rule.group and rule.group in self.disabled_groups):
            return False
        if rule.zone:
            if not ctx.alive:
                return False
            if ctx.zone_check and not ctx.zone_check(rule.zone):
                return False
        return True

    def tick(self, clock: float, ctx: Context | None = None) -> list[Alert]:
        ctx = ctx or Context()
        prev, self._prev = self._prev, clock
        if prev is None or clock < prev or clock - prev > MAX_STEP:
            return []
        alerts: list[Alert] = []
        for rule in self._all_rules():
            if not self._active(rule, ctx):
                continue
            for lead in rule.lead:
                # событие t, у которого момент предупреждения t - lead попал в (prev, clock]
                for t in rule.occurrences_between(prev + lead, clock + lead):
                    alerts.append(self._make_alert(rule, t, lead))
        return alerts

    def _make_alert(self, rule: Rule, t: float, lead: float) -> Alert:
        voice = rule.voice
        if voice is None:
            voice = f"{rule.label}, {int(round(lead))} секунд" if lead >= 1 else rule.label
        return Alert(
            key=f"{rule.id}@{t:.0f}",
            title=rule.label,
            subtitle=rule.subtitle or f"в {fmt_clock(t)}",
            color=rule.color,
            deadline=t,
            lead=lead,
            hold=3.0,
            sound=rule.sound,
            voice=voice,
            flash=rule.flash,
        )

    def upcoming(self, clock: float, limit: int = 6) -> list[tuple[Rule, float]]:
        items = []
        for rule in self._all_rules():
            if not rule.panel or not rule.enabled:
                continue
            t = rule.next_occurrence(clock)
            if t is not None:
                items.append((rule, t))
        items.sort(key=lambda it: it[1])
        return items[:limit]
