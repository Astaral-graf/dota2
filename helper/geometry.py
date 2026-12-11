"""Грубая разметка карты Dota 2 по мировым координатам.

Координаты в игре примерно от -8200 до 8200 по обеим осям.
База Света (Radiant) в левом нижнем углу, база Тьмы (Dire) в правом верхнем.
Река идёт по диагонали из левого верхнего угла в правый нижний (x + y ≈ 0),
мид идёт по другой диагонали (x ≈ y).
Границы приблизительные: этого хватает для подписей «мид», «нижняя линия»
и для решения, стоит ли напоминать про отвод.
"""
from __future__ import annotations

MAP_HALF = 8200

RADIANT = "radiant"
DIRE = "dire"
TEAM_NUM = {RADIANT: 2, DIRE: 3}

LANE_EDGE = 5000   # дальше этого от центра по x или y начинается боковая линия
MID_WIDTH = 1200   # |x - y| меньше этого: мид
RIVER_WIDTH = 900  # |x + y| меньше этого: река


def _in_radiant_base(x: float, y: float) -> bool:
    return x < -4400 and y < -3900


def _in_dire_base(x: float, y: float) -> bool:
    return x > 4000 and y > 3600


def zone_of(x: float, y: float) -> str:
    """Машинное имя зоны: base_radiant, mid, top, bot, river_top, jungle_radiant_bot..."""
    if _in_radiant_base(x, y):
        return "base_radiant"
    if _in_dire_base(x, y):
        return "base_dire"
    if abs(x - y) < MID_WIDTH:
        return "mid"
    if x < -LANE_EDGE or y > LANE_EDGE:
        return "top"
    if y < -LANE_EDGE or x > LANE_EDGE:
        return "bot"
    s, d = x + y, y - x
    half = "top" if d > 0 else "bot"
    if abs(s) < RIVER_WIDTH:
        return f"river_{half}"
    side = RADIANT if s < 0 else DIRE
    return f"jungle_{side}_{half}"


ZONE_NAMES_RU = {
    "base_radiant": "база Света",
    "base_dire": "база Тьмы",
    "mid": "мид",
    "top": "верхняя линия",
    "bot": "нижняя линия",
    "river_top": "река (верх)",
    "river_bot": "река (низ)",
    "jungle_radiant_top": "лес Света (верх)",
    "jungle_radiant_bot": "лес Света (низ)",
    "jungle_dire_top": "лес Тьмы (верх)",
    "jungle_dire_bot": "лес Тьмы (низ)",
}

LANES = {"top", "mid", "bot"}


def zone_name(x: float, y: float) -> str:
    return ZONE_NAMES_RU.get(zone_of(x, y), "?")


def safelane(team: str) -> str:
    return "bot" if team == RADIANT else "top"


def in_safelane_area(x: float, y: float, team: str) -> bool:
    """Своя лёгкая линия или примыкающий к ней свой лес: там делают отвод."""
    z = zone_of(x, y)
    if team == RADIANT:
        return z in ("bot", "jungle_radiant_bot")
    return z in ("top", "jungle_dire_top")


def in_own_jungle(x: float, y: float, team: str) -> bool:
    return zone_of(x, y).startswith(f"jungle_{team}")


def world_to_minimap(x: float, y: float, size: float) -> tuple[float, float]:
    px = (x + MAP_HALF) / (2 * MAP_HALF) * size
    py = (MAP_HALF - y) / (2 * MAP_HALF) * size
    return max(0.0, min(size, px)), max(0.0, min(size, py))
