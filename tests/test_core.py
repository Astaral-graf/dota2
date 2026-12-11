import json
import sys
import time
import unittest
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "tools"))

from helper import geometry as geo  # noqa: E402
from helper.clock import GameClock, fmt_clock  # noqa: E402
from helper.config import load_config  # noqa: E402
from helper.gsi_server import GSIServer  # noqa: E402
from helper.state import GameModel  # noqa: E402
from helper.timers import Context, Rule, TimerEngine  # noqa: E402
from simulate import build_payload  # noqa: E402


class FakeTime:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


class TestRule(unittest.TestCase):
    def test_periodic(self):
        r = Rule(id="p", label="p", start=360, interval=120)
        self.assertEqual(r.next_occurrence(0), 360)
        self.assertEqual(r.next_occurrence(360), 480)
        self.assertEqual(r.occurrences_between(350, 600), [360, 480, 600])
        self.assertEqual(r.occurrences_between(360, 479), [])

    def test_at_and_until(self):
        r = Rule(id="w", label="w", at=[120, 240])
        self.assertEqual(r.next_occurrence(130), 240)
        self.assertIsNone(r.next_occurrence(240))
        r2 = Rule(id="pull", label="pull", start=75, interval=30, until=135)
        self.assertEqual(r2.occurrences_between(0, 1000), [75, 105, 135])

    def test_bounty_at_zero(self):
        r = Rule(id="b", label="b", start=0, interval=240)
        self.assertEqual(r.occurrences_between(-1, 0), [0])


class TestEngine(unittest.TestCase):
    def run_clock(self, eng, a, b, step=0.25, ctx=None):
        out, t = [], a
        while t <= b:
            out += eng.tick(t, ctx)
            t += step
        return out

    def test_alert_fires_once_with_lead(self):
        eng = TimerEngine([Rule(id="power", label="Силовая", start=360, interval=120, lead=[20])])
        alerts = self.run_clock(eng, 300, 500)
        self.assertEqual([a.key for a in alerts], ["power@360", "power@480"])
        self.assertEqual(alerts[0].deadline, 360)

    def test_no_spam_on_jump(self):
        eng = TimerEngine([Rule(id="r", label="r", start=0, interval=10, lead=[1])])
        eng.tick(0)
        self.assertEqual(eng.tick(500), [])   # прыжок часов: тишина
        self.assertEqual(len(self.run_clock(eng, 500.25, 520)), 2)

    def test_zone_and_group(self):
        eng = TimerEngine([Rule(id="pull", label="Отвод", start=75, interval=30,
                                lead=[6], zone="safelane", group="pull")])
        far = Context(alive=True, zone_check=lambda z: False)
        self.assertEqual(self.run_clock(eng, 60, 100, ctx=far), [])
        eng.reset()
        near = Context(alive=True, zone_check=lambda z: True)
        self.assertEqual(len(self.run_clock(eng, 60, 100, ctx=near)), 2)
        eng.reset()
        eng.toggle_group("pull")
        self.assertEqual(self.run_clock(eng, 60, 100, ctx=near), [])

    def test_config_rules_load(self):
        eng = TimerEngine.from_config(load_config())
        ids = {r.id for r in eng.rules}
        self.assertTrue({"bounty", "power", "water", "wisdom", "pull", "stack"} <= ids)


class TestClock(unittest.TestCase):
    def test_interpolation_is_capped_and_monotonic(self):
        ft = FakeTime()
        c = GameClock(time_fn=ft)
        c.sync(100, False)
        ft.t += 0.5
        self.assertAlmostEqual(c.now(), 100.5)
        ft.t += 3
        self.assertLess(c.now(), 101)       # без нового пакета дальше 101 не уходим
        c.sync(100, False)                  # тот же clock_time: базу не сбрасываем
        self.assertGreater(c.now(), 100.9)
        c.sync(101, True)
        ft.t += 5
        self.assertEqual(c.now(), 101)      # пауза

    def test_fmt(self):
        self.assertEqual(fmt_clock(-15), "-0:15")
        self.assertEqual(fmt_clock(367), "6:07")
        self.assertEqual(fmt_clock(3725), "1:02:05")


class TestGeometry(unittest.TestCase):
    def test_zones(self):
        self.assertEqual(geo.zone_of(0, 0), "mid")
        self.assertEqual(geo.zone_of(-6200, 1500), "top")
        self.assertEqual(geo.zone_of(2500, -6300), "bot")
        self.assertEqual(geo.zone_of(-7000, -6500), "base_radiant")
        self.assertEqual(geo.zone_of(6500, 6000), "base_dire")
        self.assertEqual(geo.zone_of(-2500, 2300), "river_top")
        self.assertEqual(geo.zone_of(1500, -3500), "jungle_radiant_bot")
        self.assertEqual(geo.zone_of(-1000, 3500), "jungle_dire_top")
        self.assertTrue(geo.in_safelane_area(2500, -6300, "radiant"))
        self.assertFalse(geo.in_safelane_area(2500, -6300, "dire"))
        self.assertTrue(geo.in_safelane_area(-6200, 1500, "dire"))


class TestModel(unittest.TestCase):
    def setUp(self):
        self.cfg = load_config()
        self.eng = TimerEngine.from_config(self.cfg)
        self.model = GameModel(self.cfg, self.eng)

    def feed(self, a, b):
        alerts = []
        for clock in range(a, b + 1):
            alerts += self.model.update(build_payload(clock, "t"), float(clock))
        return alerts

    def test_roshan_and_aegis_from_events(self):
        alerts = self.feed(-5, 110)
        self.assertIn("roshan_dead@100", [a.key for a in alerts])
        self.assertEqual(self.model.roshan_killed_at, 100)
        self.assertEqual(self.eng.oneshots["roshan_min"].at, [580])
        self.assertEqual(self.eng.oneshots["roshan_max"].at, [760])
        self.assertEqual(self.eng.oneshots["aegis"].at, [403])
        # повторная отправка тех же событий не дублирует уведомление
        self.assertNotIn("roshan_dead@100", [a.key for a in self.feed(111, 115)])

    def test_enemy_mia(self):
        alerts = self.feed(-5, 70)
        mia = [a for a in alerts if a.key.startswith("mia:")]
        self.assertEqual(len(mia), 1)
        self.assertIn("Axe", mia[0].title)
        self.assertTrue(mia[0].title.startswith("Нет на карте"))
        axe = self.model.enemies["npc_dota_hero_axe"]
        self.assertFalse(axe.visible)
        self.assertEqual(axe.last_seen, 64)
        self.assertTrue(self.model.enemies["npc_dota_hero_lina"].visible)

    def test_hero_alerts(self):
        self.feed(-5, 145)
        self.assertTrue(self.model.low_hp)
        alerts = self.feed(146, 200)
        keys = [a.key for a in alerts]
        self.assertTrue(any(k.startswith("ult@") for k in keys))
        self.assertIn("buyback@1", keys)

    def test_new_match_resets(self):
        self.feed(-5, 110)
        self.model.update(build_payload(5, "t", match_id="sim-2"), 5.0)
        self.assertIsNone(self.model.roshan_killed_at)
        self.assertEqual(self.model.match_id, "sim-2")


class TestServer(unittest.TestCase):
    def test_roundtrip_and_token(self):
        got = []
        srv = GSIServer("127.0.0.1", 0, "secret", got.append)
        srv.start()
        port = srv._httpd.server_address[1]
        try:
            def post(token):
                body = json.dumps(build_payload(10, token)).encode()
                req = urllib.request.Request(f"http://127.0.0.1:{port}/", data=body)
                try:
                    return urllib.request.urlopen(req, timeout=2).status
                except urllib.error.HTTPError as e:
                    return e.code
            self.assertEqual(post("secret"), 200)
            self.assertEqual(post("wrong"), 401)
            time.sleep(0.05)
            self.assertEqual(len(got), 1)
            self.assertEqual(got[0]["map"]["clock_time"], 10)
        finally:
            srv.stop()


if __name__ == "__main__":
    unittest.main()
