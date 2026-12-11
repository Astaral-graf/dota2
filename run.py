"""Запуск помощника.

    python run.py              обычный режим (оверлей поверх игры)
    python run.py --preview    окно предпросмотра вместо прозрачного оверлея
    python run.py --dump       сохранять пакеты от игры в logs/ (для отладки)
    python run.py --console    без оверлея, уведомления печатаются в консоль
"""
from __future__ import annotations

import argparse
import logging
import sys
import time
from pathlib import Path

from helper.config import load_config

ROOT = Path(__file__).resolve().parent


def main() -> int:
    ap = argparse.ArgumentParser(description="Dota 2 helper (Game State Integration)")
    ap.add_argument("--config", help="путь к config.json")
    ap.add_argument("--preview", action="store_true", help="обычное окно вместо оверлея")
    ap.add_argument("--dump", action="store_true", help="сохранять пакеты в logs/")
    ap.add_argument("--console", action="store_true", help="без графики, только консоль")
    args = ap.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s",
                        datefmt="%H:%M:%S")
    cfg = load_config(args.config)

    from helper.app import App
    try:
        app = App(cfg, dump_dir=str(ROOT / "logs") if args.dump else None)
    except OSError as e:
        logging.error("Не удалось открыть порт %s: %s. Помощник уже запущен?",
                      cfg.get("server", {}).get("port"), e)
        return 1

    import signal
    signal.signal(signal.SIGINT, lambda *_: app.command("quit"))

    if args.console:
        return run_console(app)

    try:
        from helper.overlay import Overlay
    except ImportError as e:  # нет tkinter
        logging.error("Нет tkinter (%s). Запускаю в консольном режиме.", e)
        return run_console(app)
    Overlay(app, preview=args.preview).run()
    return 0


def run_console(app) -> int:
    from helper.clock import fmt_clock

    shown: set[str] = set()
    print("Жду данные от Dota 2... (Ctrl+C для выхода)")
    try:
        while not app.quit_requested:
            app.tick()
            clock = app.clock.now()
            for a in app.alerts.active(clock):
                if a.key not in shown:
                    shown.add(a.key)
                    print(f"[{fmt_clock(clock)}] {a.title}  {a.subtitle}")
            time.sleep(0.1)
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
