"""Связывает всё вместе: сервер -> модель -> таймеры -> уведомления -> оверлей/звук."""
from __future__ import annotations

import logging
import queue
import time

from .alerts import Alert, AlertManager
from .audio import Audio
from .clock import GameClock
from .gsi_server import GSIServer
from .hotkeys import start_hotkeys
from .state import GameModel
from .timers import Context, TimerEngine

log = logging.getLogger("app")


class App:
    def __init__(self, cfg: dict, dump_dir: str | None = None, start_server: bool = True):
        self.cfg = cfg
        self.inbox: queue.Queue = queue.Queue()
        self.clock = GameClock(offset=float(cfg.get("clock_offset_sec", 0)))
        self.engine = TimerEngine.from_config(cfg)
        self.model = GameModel(cfg, self.engine)
        self.alerts = AlertManager(max_visible=6)
        self.audio = Audio(cfg)
        self.overlay_visible = True
        self.quit_requested = False
        self.last_packet_wall: float | None = None

        srv = cfg.get("server", {})
        self.server = GSIServer(
            srv.get("host", "127.0.0.1"), int(srv.get("port", 3000)), srv.get("token"),
            on_payload=lambda d: self.inbox.put(("gsi", d)), dump_dir=dump_dir,
        )
        if start_server:
            self.server.start()
        start_hotkeys(cfg.get("hotkeys", {}), lambda a: self.inbox.put(("cmd", a)))

    # вызывается из главного потока (оверлея) каждый кадр
    def tick(self) -> None:
        while True:
            try:
                kind, payload = self.inbox.get_nowait()
            except queue.Empty:
                break
            if kind == "gsi":
                self._on_gsi(payload)
            elif kind == "cmd":
                self.command(payload)

        now = self.clock.now()
        if now is not None and self.model.in_game:
            ctx = Context(alive=self.model.hero_alive, zone_check=self.model.zone_check)
            self._emit(self.engine.tick(now, ctx))

    def _on_gsi(self, data: dict) -> None:
        self.last_packet_wall = time.monotonic()
        m = data.get("map") or {}
        old_match = self.model.match_id
        if "clock_time" in m:
            self.clock.sync(m["clock_time"], bool(m.get("paused", False)))
        alerts = self.model.update(data, self.clock.now())
        if self.model.match_id != old_match:
            self.alerts.clear()
        self._emit(alerts)

    def _emit(self, alerts: list[Alert]) -> None:
        for a in alerts:
            if self.alerts.push(a):
                self.audio.play(a.sound, a.voice)

    def command(self, action: str) -> None:
        now = self.clock.now()
        if action == "roshan_killed" and now is not None:
            self._emit(self.model.mark_roshan_killed(now))
        elif action == "toggle_pull":
            on = self.engine.toggle_group("pull")
            self._emit([Alert(key=f"toggle_pull@{time.monotonic()}",
                              title="Отводы и стаки: " + ("ВКЛ" if on else "ВЫКЛ"),
                              color="#81c784" if on else "#9e9e9e", hold=2)])
        elif action == "quit":
            self.quit_requested = True
        elif action == "toggle_overlay":
            self.overlay_visible = not self.overlay_visible
        elif action == "toggle_sound":
            on = self.audio.toggle_mute()
            self._emit([Alert(key=f"toggle_sound@{time.monotonic()}",
                              title="Звук: " + ("ВКЛ" if on else "ВЫКЛ"),
                              color="#90a4ae", hold=2)])

    @property
    def connected(self) -> bool:
        return self.last_packet_wall is not None and time.monotonic() - self.last_packet_wall < 40
