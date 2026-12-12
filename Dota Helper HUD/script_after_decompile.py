"""Dota Helper HUD: заглушки для видео игры на время компиляции.

Галочка «Подключать мод ещё и к главному HUD» правит hud_reborn.xml. В этом
файле есть ссылки на видео смертей над полоской здоровья
(panorama/videos/healthbar_deaths/*.webm). Игра хранит видео отдельными
файлами, а компилятор, которого скачивает Minify (config/rescomproot), их не
видит и падает: File does not exist.

Перед компиляцией этот скрипт кладёт в папку сборки на место каждого такого
видео крошечную прозрачную заглушку: компилятору нужно только, чтобы файл был.
После компиляции script_after_recompile.py удаляет заглушки, поэтому в VPK они
не попадают и игра показывает свои настоящие видео.
"""

import base64
import os
import re
import sys

current_dir = os.path.dirname(os.path.abspath(__file__))
minify_root = os.path.abspath(os.path.join(current_dir, os.pardir, os.pardir))
if os.getcwd() != minify_root:
    os.chdir(minify_root)

if minify_root not in sys.path:
    sys.path.insert(0, minify_root)

# isort: split

from core import base, constants, log, output

# Прозрачное видео 2x2 точки, один кадр (VP8 с альфа-каналом, 515 байт).
# Сделано для мода, к файлам игры отношения не имеет.
STANDIN = base64.b64decode(
    "GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAHTEU2bdLpNu4tT"
    "q4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEQTbuMU6uEHFO7a1OsggG97AEA"
    "AAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
    "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZm"
    "V0GETGF2ZkSJiEBEAAAAAAAAFlSua8WuAQAAAAAAADzXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSI"
    "gQCGhVZfVlA4g4EBI+ODhAJiWgDgjbCBArqBApqBAlPAgQESVMNn0HNzzWPAi2PFiAAAAAAAAAAB"
    "Z8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDowMC4wNDAw"
    "MDAwMDAAH0O2ddPngQCgzqGjgQAAABACAJ0BKgIAAgAARwiFhYiFhIgCAgAMDWAA/v+rUIB1oaam"
    "pO6BAaWfEAIAnQEqAgACAABHCIWFiIWEiAICAAwNYAD+/7r/QBxTu2uRu4+zgQC3iveBAfGCAWXw"
    "gQM="
)

# src="file://{resources}/videos/x.webm" и src="s2r://panorama/videos/x.webm"
VIDEO_REF = re.compile(r"(?:file://\{resources\}|s2r://panorama)/([^\"'<>\s]+?\.webm)", re.IGNORECASE)


def video_refs(build_dir):
    """Пути видео (panorama/...), на которые ссылаются XML из папки сборки."""
    found = set()
    for root, _dirs, files in os.walk(build_dir):
        for name in files:
            if not name.lower().endswith(".xml"):
                continue
            try:
                with open(os.path.join(root, name), encoding="utf-8", errors="replace") as file:
                    text = file.read()
            except OSError:
                continue
            for match in VIDEO_REF.finditer(text):
                rel = "panorama/" + match.group(1).replace("\\", "/")
                if ".." not in rel.split("/"):
                    found.add(rel)
    return sorted(found)


def add_standins(build_dir, input_dir, output_dir):
    """Кладёт заглушки в output_dir для видео, которых компилятор не найдёт. Возвращает их пути."""
    # Компилятор ищет файлы в content и game своего мода и в папке game/dota рядом с собой
    # (у полной Workshop Tools из Steam это настоящая папка игры с видео).
    game_dota = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(output_dir))), "dota")
    made = []
    for rel in video_refs(build_dir):
        parts = rel.split("/")
        if any(os.path.exists(os.path.join(folder, *parts)) for folder in (input_dir, output_dir, game_dota)):
            continue
        target = os.path.join(output_dir, *parts)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "wb") as file:
            file.write(STANDIN)
        made.append(rel)
    return made


def main():
    try:
        made = add_standins(
            base.build_dir,
            constants.minify_dota_compile_input_path,
            constants.minify_dota_compile_output_path,
        )
        if made:
            output.add_text(
                "Dota Helper HUD: временные заглушки для {} видео игры, после компиляции удаляются",
                len(made),
                indent=True,
            )
    except Exception as error:  # патч не должен падать из-за заглушек
        log.write_warning(f"Dota Helper HUD: заглушки для видео не созданы: {error}")
