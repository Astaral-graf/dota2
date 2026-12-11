"""Имитация матча: шлёт помощнику такие же JSON-пакеты, как Dota 2.

Нужна, чтобы проверить оверлей без запуска игры:
    python run.py --preview          (в одном окне)
    python tools/simulate.py         (в другом)

Сценарий (игровое время):
  -0:20  начало, герой Света стоит на нижней линии (лёгкая линия)
  0:30–1:05  Axe виден на миде, потом пропадает (уведомление «пропал»)
  0:40–2:10  Lina видна на верхней линии
  1:40  убит Рошан (запускается таймер возрождения), Аегис подобран
  2:20–2:35  у героя мало HP
  2:45  ульта откатилась
  3:00–3:30  герой мёртв, можно выкупиться
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from helper.config import load_config  # noqa: E402

SHIFT = 90  # game_time - clock_time


def build_payload(clock: int, token: str, match_id: str = "sim-1") -> dict:
    state = ("DOTA_GAMERULES_STATE_PRE_GAME" if clock < 0
             else "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS")
    dead = 180 <= clock < 210
    hp = 22 if 140 <= clock < 155 else 85
    ult_cd = max(0, 165 - clock) if clock >= 120 else 0

    # герой ходит туда-сюда по нижней линии
    hx = 2500 + 1200 * math.sin(clock / 15)
    hero = {
        "name": "npc_dota_hero_crystal_maiden", "xpos": int(hx), "ypos": -6300,
        "alive": not dead, "health_percent": 0 if dead else hp,
        "respawn_seconds": max(0, 210 - clock) if dead else 0,
        "buyback_cost": 300, "buyback_cooldown": 0, "smoked": False,
    }

    minimap = {
        "o1": {"xpos": int(hx), "ypos": -6300, "image": "minimap_plaincircle",
               "team": 2, "unitname": "npc_dota_hero_crystal_maiden", "visionrange": 1200},
    }
    if 30 <= clock < 65:
        minimap["o2"] = {"xpos": 300 + (clock - 30) * 10, "ypos": 200, "team": 3,
                         "unitname": "npc_dota_hero_axe", "image": "minimap_enemyicon"}
    if 40 <= clock < 130:
        minimap["o3"] = {"xpos": -6100, "ypos": 2500 + (clock - 40) * 15, "team": 3,
                         "unitname": "npc_dota_hero_lina", "image": "minimap_enemyicon"}

    events = []
    if clock >= 100:
        events.append({"game_time": 100 + SHIFT, "event_type": "roshan_killed",
                       "killed_by_team": "radiant", "killer_player_id": 2})
    if clock >= 103:
        events.append({"game_time": 103 + SHIFT, "event_type": "aegis_picked_up",
                       "player_id": 2, "snatched": False})

    return {
        "provider": {"name": "Dota 2", "appid": 570, "version": 47, "timestamp": int(time.time())},
        "map": {"name": "start", "matchid": match_id, "game_time": clock + SHIFT,
                "clock_time": clock, "daytime": True, "game_state": state, "paused": False},
        "player": {"team_name": "radiant", "gold": 1200, "deaths": 1 if clock >= 180 else 0,
                   "name": "you"},
        "hero": hero,
        "abilities": {"ability3": {"name": "crystal_maiden_freezing_field", "level": 1,
                                   "ultimate": True, "cooldown": ult_cd,
                                   "can_cast": ult_cd == 0}},
        "minimap": minimap,
        "events": events,
        "auth": {"token": token},
    }


def main() -> None:
    cfg = load_config()
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=int, default=-20, help="с какого игрового времени начать")
    ap.add_argument("--end", type=int, default=480)
    ap.add_argument("--speed", type=float, default=1.0, help="ускорение времени")
    ap.add_argument("--port", type=int, default=cfg["server"]["port"])
    args = ap.parse_args()

    url = f"http://127.0.0.1:{args.port}/"
    token = cfg["server"].get("token", "")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))  # мимо системного прокси
    print(f"Шлю пакеты на {url}, скорость x{args.speed}")
    clock = args.start
    while clock <= args.end:
        body = json.dumps(build_payload(clock, token)).encode()
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"})
        try:
            opener.open(req, timeout=2).read()
        except OSError as e:
            print(f"Помощник не отвечает ({e}). Он запущен?")
            return
        print(f"\rclock {clock:4d}", end="", flush=True)
        time.sleep(1 / args.speed)
        clock += 1
    print()


if __name__ == "__main__":
    main()
