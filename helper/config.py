"""Загрузка config.json."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_PATH = ROOT / "config.json"


def load_config(path: str | Path | None = None) -> dict:
    p = Path(path) if path else DEFAULT_PATH
    with open(p, encoding="utf-8") as f:
        return json.load(f)
