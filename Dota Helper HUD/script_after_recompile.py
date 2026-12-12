"""Dota Helper HUD: убирает заглушки видео после компиляции.

script_after_decompile.py перед компиляцией кладёт прозрачные заглушки на место
видео игры, которых не видит компилятор. Здесь, до упаковки VPK, они удаляются:
скрипт узнаёт их по размеру и хешу, чужие файлы не трогает. Поэтому в VPK
заглушки не попадают, и игра показывает свои видео.
"""

import hashlib
import os
import sys

current_dir = os.path.dirname(os.path.abspath(__file__))
minify_root = os.path.abspath(os.path.join(current_dir, os.pardir, os.pardir))
if os.getcwd() != minify_root:
    os.chdir(minify_root)

if minify_root not in sys.path:
    sys.path.insert(0, minify_root)

# isort: split

from core import constants, log

STANDIN_SIZE = 515
STANDIN_SHA256 = "a1fc8a4d61000983fbb7b5e1aa69e55be94d64078dce6f10feb02c4a9345ddfd"


def is_standin(path):
    try:
        if os.path.getsize(path) != STANDIN_SIZE:
            return False
        with open(path, "rb") as file:
            return hashlib.sha256(file.read()).hexdigest() == STANDIN_SHA256
    except OSError:
        return False


def remove_standins(output_dir):
    """Удаляет заглушки из output_dir/panorama и опустевшие после этого папки. Возвращает их число."""
    top = os.path.join(output_dir, "panorama")
    removed = 0
    emptied = set()
    for root, _dirs, files in os.walk(top):
        for name in files:
            path = os.path.join(root, name)
            if name.lower().endswith(".webm") and is_standin(path):
                os.remove(path)
                removed += 1
                emptied.add(root)
    for folder in sorted(emptied, key=len, reverse=True):
        while os.path.normcase(os.path.abspath(folder)) != os.path.normcase(os.path.abspath(top)):
            try:
                if os.listdir(folder):
                    break
                os.rmdir(folder)
            except OSError:
                break
            folder = os.path.dirname(folder)
    return removed


def main():
    try:
        remove_standins(constants.minify_dota_compile_output_path)
    except Exception as error:
        log.write_warning(f"Dota Helper HUD: заглушки видео не удалены: {error}")
