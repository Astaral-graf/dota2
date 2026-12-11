"""Модель матча: разбирает пакеты GSI и следит за тем, что в них меняется.

Здесь только данные, которые игра сама отдаёт игроку:
свой герой, способности, события матча (убийство Рошана, подбор Аегиса),
миникарта в том виде, в каком её отдаёт GSI. Туман войны соблюдается:
если врага не видно, его позиции в данных нет. Мы лишь запоминаем,
где он был, когда его последний раз было видно.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass

from . import geometry as geo
from .alerts import Alert
from .clock import fmt_clock
from .timers import Rule, TimerEngine

log = logging.getLogger("state")

IN_GAME_STATES = {
    "DOTA_GAMERULES_STATE_PRE_GAME",
    "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
}

HERO_PREFIX = "npc_dota_hero_"


def hero_display_name(unit: str) -> str:
    name = unit[len(HERO_PREFIX):] if unit.startswith(HERO_PREFIX) else unit
    return " ".join(p.capitalize() for p in name.split("_"))


@dataclass
class EnemySighting:
    unit: str
    x: float
    y: float
    first_seen: float   # начало текущего «окна видимости»
    last_seen: float
    visible: bool = True
    last_mia_alert: float = -1e9

    @property
    def name(self) -> str:
        return hero_display_name(self.unit)

    @property
    def zone(self) -> str:
        return geo.zone_name(self.x, self.y)


class GameModel:
    def __init__(self, cfg: dict, engine: TimerEngine):
        self.cfg = cfg
        self.engine = engine
        self.reset()

    # ---------- состояние ----------
    def reset(self) -> None:
        self.match_id: str | None = None
        self.game_state: str = ""
        self.team: str | None = None
        self.hero: dict = {}
        self.player: dict = {}
        self.enemies: dict[str, EnemySighting] = {}
        self.minimap_seen = False   # пришла ли вообще миникарта с героями врагов
        self.roshan_killed_at: float | None = None
        self.aegis_picked_at: float | None = None
        self._seen_events: set[str] = set()
        self._ult_cd: dict[str, float] = {}
        self._buyback_alerted_death: int | None = None
        self.engine.reset()

    @property
    def in_game(self) -> bool:
        return self.game_state in IN_GAME_STATES

    @property
    def hero_alive(self) -> bool:
        return bool(self.hero.get("alive", True))

    @property
    def hero_pos(self) -> tuple[float, float] | None:
        if "xpos" in self.hero and "ypos" in self.hero:
            return float(self.hero["xpos"]), float(self.hero["ypos"])
        return None

    @property
    def low_hp(self) -> bool:
        thr = self.cfg.get("hero_alerts", {}).get("low_hp_percent", 0)
        hp = self.hero.get("health_percent")
        return bool(thr) and self.hero_alive and hp is not None and 0 < hp <= thr

    def zone_check(self, zone: str) -> bool:
        pos, team = self.hero_pos, self.team
        if pos is None or team is None:
            return True  # нет данных: лучше напомнить, чем промолчать
        if zone == "safelane":
            return geo.in_safelane_area(*pos, team)
        if zone == "own_jungle":
            return geo.in_own_jungle(*pos, team) or geo.in_safelane_area(*pos, team)
        return True

    # ---------- разбор пакета ----------
    def update(self, data: dict, clock: float | None) -> list[Alert]:
        alerts: list[Alert] = []
        m = data.get("map") or {}

        match_id = m.get("matchid")
        if match_id and match_id != self.match_id:
            log.info("Новый матч %s", match_id)
            self.reset()
            self.match_id = match_id

        self.game_state = m.get("game_state", self.game_state)
        self.player = data.get("player") or self.player
        if self.player.get("team_name") in (geo.RADIANT, geo.DIRE):
            self.team = self.player["team_name"]
        if isinstance(data.get("hero"), dict):
            self.hero = data["hero"]

        if clock is None or not self.in_game:
            return alerts

        alerts += self._handle_events(data, m, clock)
        alerts += self._handle_hero(data, clock)
        if self.cfg.get("enemy_tracking", {}).get("enabled", True):
            alerts += self._handle_minimap(data, clock)
        return alerts

    # ---------- события матча ----------
    def _handle_events(self, data: dict, m: dict, clock: float) -> list[Alert]:
        events = data.get("events")
        if not isinstance(events, list):
            return []
        # события приходят с game_time, переводим в часы матча
        shift = 0.0
        if "game_time" in m and "clock_time" in m:
            shift = m["game_time"] - m["clock_time"]
        out = []
        for ev in events:
            key = json.dumps(ev, sort_keys=True)
            if key in self._seen_events:
                continue
            self._seen_events.add(key)
            etype = ev.get("event_type")
            t = ev.get("game_time", clock + shift) - shift
            fresh = clock - t < 15
            if etype == "roshan_killed":
                out += self.mark_roshan_killed(t, announce=fresh)
            elif etype in ("aegis_picked_up",):
                out += self.mark_aegis(t, announce=fresh)
            elif etype == "aegis_denied":
                self.engine.remove_oneshot("aegis")
        return out

    def mark_roshan_killed(self, t: float, announce: bool = True) -> list[Alert]:
        rc = self.cfg.get("roshan", {})
        lo, hi = rc.get("respawn_min_sec", 480), rc.get("respawn_max_sec", 660)
        self.roshan_killed_at = t
        self.engine.add_oneshot(Rule(
            id="roshan_min", label="Рошан может ожить", at=[t + lo], lead=[60, 0],
            color="#ef5350", sound="roshan", flash=True,
            subtitle=f"окно {fmt_clock(t + lo)} – {fmt_clock(t + hi)}",
        ))
        self.engine.add_oneshot(Rule(
            id="roshan_max", label="Рошан точно жив", at=[t + hi], lead=[0],
            color="#ef5350", sound="roshan", panel=False,
        ))
        if not announce:
            return []
        return [Alert(
            key=f"roshan_dead@{t:.0f}", title="Рошан убит",
            subtitle=f"возрождение {fmt_clock(t + lo)} – {fmt_clock(t + hi)}",
            color="#ef5350", hold=6, sound="roshan", voice="Рошан убит",
        )]

    def mark_aegis(self, t: float, announce: bool = True) -> list[Alert]:
        dur = self.cfg.get("roshan", {}).get("aegis_duration_sec", 300)
        self.aegis_picked_at = t
        self.engine.add_oneshot(Rule(
            id="aegis", label="Аегис исчезнет", at=[t + dur], lead=[30],
            color="#ffd54f", sound="soft",
        ))
        return []

    # ---------- свой герой ----------
    def _handle_hero(self, data: dict, clock: float) -> list[Alert]:
        out: list[Alert] = []
        ha = self.cfg.get("hero_alerts", {})

        if ha.get("ultimate_ready", True) and isinstance(data.get("abilities"), dict):
            for ab in data["abilities"].values():
                if not isinstance(ab, dict) or not ab.get("ultimate") or ab.get("level", 0) <= 0:
                    continue
                name = ab.get("name", "ult")
                cd = float(ab.get("cooldown", 0))
                prev = self._ult_cd.get(name)
                self._ult_cd[name] = cd
                if prev is not None and prev > 0 and cd == 0 and self.hero_alive:
                    out.append(Alert(
                        key=f"ult@{clock:.0f}", title="Ульта готова",
                        subtitle=hero_display_name(name), color="#ffca28",
                        hold=3, sound="soft", voice="Ульта готова",
                    ))

        if ha.get("buyback", True) and self.hero and not self.hero_alive:
            deaths = self.player.get("deaths")
            cost = self.hero.get("buyback_cost", 0)
            gold = self.player.get("gold", 0)
            if (self.hero.get("buyback_cooldown", 1) == 0 and cost and gold >= cost
                    and deaths != self._buyback_alerted_death):
                self._buyback_alerted_death = deaths
                out.append(Alert(
                    key=f"buyback@{deaths}", title="Можно выкупиться",
                    subtitle=f"{cost} золота, воскрешение через {self.hero.get('respawn_seconds', '?')} с",
                    color="#ffd54f", hold=6, sound="soft", voice="Можно выкупиться",
                ))
        return out

    # ---------- миникарта ----------
    def _handle_minimap(self, data: dict, clock: float) -> list[Alert]:
        mm = data.get("minimap")
        if not isinstance(mm, dict) or self.team is None:
            return []
        et = self.cfg.get("enemy_tracking", {})
        my_num = geo.TEAM_NUM[self.team]

        visible_now: dict[str, tuple[float, float]] = {}
        for el in mm.values():
            if not isinstance(el, dict):
                continue
            unit = el.get("unitname", "")
            if not unit.startswith(HERO_PREFIX) or el.get("team") in (None, my_num):
                continue
            visible_now[unit] = (float(el.get("xpos", 0)), float(el.get("ypos", 0)))

        if visible_now:
            self.minimap_seen = True

        out: list[Alert] = []
        for unit, (x, y) in visible_now.items():
            s = self.enemies.get(unit)
            if s is None:
                self.enemies[unit] = EnemySighting(unit, x, y, clock, clock)
            else:
                if not s.visible:
                    s.first_seen = clock
                s.x, s.y, s.last_seen, s.visible = x, y, clock, True

        for unit, s in self.enemies.items():
            if s.visible and unit not in visible_now:
                s.visible = False
                was_on_lane = geo.zone_of(s.x, s.y) in geo.LANES
                long_enough = s.last_seen - s.first_seen >= et.get("mia_min_visible_sec", 3)
                cooled = clock - s.last_mia_alert >= et.get("mia_cooldown_sec", 25)
                if et.get("mia_alert", True) and was_on_lane and long_enough and cooled:
                    s.last_mia_alert = clock
                    out.append(Alert(
                        key=f"mia:{unit}@{clock:.0f}", title=f"Нет на карте: {s.name}",
                        subtitle=f"последний раз: {s.zone}", color="#ff7043",
                        hold=5, sound="mia", voice=f"{s.name} нет на карте",
                    ))

        forget = et.get("forget_after_sec", 240)
        for unit in [u for u, s in self.enemies.items() if not s.visible and clock - s.last_seen > forget]:
            del self.enemies[unit]
        return out
