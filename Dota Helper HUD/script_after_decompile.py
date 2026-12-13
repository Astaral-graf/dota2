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

Ещё здесь собираются свои звуки мода (папка sounds рядом с этим файлом).
Игра играет звук только по имени звукового события из своих файлов, а новое
событие мод добавить не может. Поэтому каждый WAV собирается под именем
старого звука игры, который она больше нигде не играет (крафт предметов,
старый экран versus), и мод вызывает событие этого звука. Каждый звук
компилируется отдельным запуском компилятора до общей компиляции Minify:
если звук не собрался, он пропускается с предупреждением, а остальной мод
собирается как обычно.
"""

import base64
import os
import re
import shutil
import subprocess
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


# Свой звук -> файл игры, под именем которого он собирается (без расширения).
# Событие, которое его играет, указано справа; мод вызывает именно его.
SOUNDS = (
    ("old_god.wav", "sounds/ui/crafting/crafting_pulse"),  # ui.crafting_pulse
    ("subo.wav", "sounds/ui/tower_callout"),  # versus_screen.towers_callout
    ("eaolw.wav", "sounds/ui/crafting/mech_open"),  # ui.crafting_mech
)
SOUND_LOG = "dota_helper_sounds.txt"


def run_compiler(compiler, path):
    """Один запуск resourcecompiler на один файл, как helper.compile в Minify."""
    command = [compiler, "-i", path]
    is_win = getattr(base, "is_win", os.name == "nt")
    if not is_win:
        command.insert(0, "wine")
    result = subprocess.run(
        command,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        timeout=300,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if is_win else 0,
    )
    return result.returncode, result.stdout or b""


def compile_sounds(mod_dir, input_dir, output_dir, compiler, runner=run_compiler, log_path=None):
    """Собирает WAV из mod_dir/sounds в output_dir. Возвращает (собранные, несобранные)."""
    src_dir = os.path.join(mod_dir, "sounds")
    done, failed = [], []
    if not os.path.isdir(src_dir):
        return done, failed
    log_parts = []
    for name, target in SOUNDS:
        src = os.path.join(src_dir, name)
        if not os.path.isfile(src):
            continue
        parts = target.split("/")
        wav = os.path.join(input_dir, *parts) + ".wav"
        out = os.path.join(output_dir, *parts) + ".vsnd_c"
        ok = False
        try:
            os.makedirs(os.path.dirname(wav), exist_ok=True)
            shutil.copyfile(src, wav)
            if os.path.exists(out):
                os.remove(out)
            if not compiler or not os.path.isfile(compiler):
                raise FileNotFoundError("resourcecompiler.exe не найден: %s" % compiler)
            code, text = runner(compiler, wav)
            log_parts.append(b"== %s -> %s (code %d)\n" % (name.encode(), target.encode(), code) + text)
            ok = code == 0 and os.path.isfile(out) and os.path.getsize(out) > 0
        except Exception as error:
            log_parts.append(("== %s: %s\n" % (name, error)).encode("utf-8", "replace"))
        finally:
            # исходник убирается, чтобы общая компиляция Minify его не трогала
            if os.path.exists(wav):
                os.remove(wav)
        if ok:
            done.append(name)
        else:
            if os.path.exists(out):
                os.remove(out)
            failed.append(name)
    if log_path and log_parts:
        try:
            os.makedirs(os.path.dirname(log_path), exist_ok=True)
            with open(log_path, "wb") as file:
                file.write(b"\n".join(log_parts))
        except OSError:
            pass
    return done, failed


def sound_log_path():
    rescomp_log = getattr(base, "log_rescomp", None)
    return os.path.join(os.path.dirname(rescomp_log), SOUND_LOG) if rescomp_log else None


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

    try:
        done, failed = compile_sounds(
            current_dir,
            constants.minify_dota_compile_input_path,
            constants.minify_dota_compile_output_path,
            getattr(constants, "dota_resource_compiler_path", None),
            log_path=sound_log_path(),
        )
        if done:
            output.add_text("Dota Helper HUD: свои звуки собраны: {} из {}", len(done), len(done) + len(failed), indent=True)
        if failed:
            log.write_warning(
                "Dota Helper HUD: не собрались свои звуки ({}), вместо них будут звуки игры. Подробности: {}".format(
                    ", ".join(failed), sound_log_path() or SOUND_LOG
                )
            )
    except Exception as error:  # патч не должен падать из-за звуков
        log.write_warning(f"Dota Helper HUD: свои звуки не собраны: {error}")
