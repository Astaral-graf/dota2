"""Локальный HTTP-сервер, на который Dota 2 сама присылает JSON (Game State Integration).

Слушает только 127.0.0.1: снаружи к нему не подключиться.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Callable

log = logging.getLogger("gsi")


class GSIServer:
    def __init__(
        self,
        host: str,
        port: int,
        token: str | None,
        on_payload: Callable[[dict], None],
        dump_dir: str | Path | None = None,
    ):
        self.host = host
        self.port = port
        self.token = token
        self.on_payload = on_payload
        self.dump_dir = Path(dump_dir) if dump_dir else None
        self.packets = 0
        self.last_packet_at: float | None = None
        self._httpd: ThreadingHTTPServer | None = None

    def _make_handler(self):
        server = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):  # noqa: N802 (имя задаёт http.server)
                try:
                    length = int(self.headers.get("Content-Length", 0))
                    data = json.loads(self.rfile.read(length) or b"{}")
                except (ValueError, json.JSONDecodeError):
                    self.send_response(400)
                    self.end_headers()
                    return

                if server.token and data.get("auth", {}).get("token") != server.token:
                    log.warning("Пакет с неверным токеном отклонён")
                    self.send_response(401)
                    self.end_headers()
                    return

                self.send_response(200)
                self.end_headers()
                server._handle(data)

            def log_message(self, *args):  # тишина в консоли
                pass

        return Handler

    def _handle(self, data: dict) -> None:
        self.packets += 1
        self.last_packet_at = time.monotonic()
        if self.dump_dir:
            self._dump(data)
        try:
            self.on_payload(data)
        except Exception:  # сервер не должен падать из-за ошибки в логике
            log.exception("Ошибка обработки пакета")

    def _dump(self, data: dict) -> None:
        self.dump_dir.mkdir(parents=True, exist_ok=True)
        # последний пакет целиком + журнал всех ключей minimap/events
        (self.dump_dir / "last_packet.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        if data.get("events") or data.get("minimap"):
            with open(self.dump_dir / "events_minimap.jsonl", "a", encoding="utf-8") as f:
                f.write(json.dumps({
                    "clock": data.get("map", {}).get("clock_time"),
                    "events": data.get("events"),
                    "minimap": data.get("minimap"),
                }, ensure_ascii=False) + "\n")

    def start(self) -> None:
        self._httpd = ThreadingHTTPServer((self.host, self.port), self._make_handler())
        threading.Thread(target=self._httpd.serve_forever, daemon=True, name="gsi").start()
        log.info("GSI-сервер слушает http://%s:%s/", self.host, self.port)

    def stop(self) -> None:
        if self._httpd:
            self._httpd.shutdown()
