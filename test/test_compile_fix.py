"""Проверка script_after_decompile.py и script_after_recompile.py без Minify.

Собирает во временной папке поддельный Minify (core.base, core.constants,
core.log, core.output), кладёт туда мод и запускает скрипты так же, как
Minify: importlib + main(). Запуск: python3 test/test_compile_fix.py
"""

import hashlib
import importlib.util
import os
import shutil
import sys
import tempfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOD = os.path.join(REPO, "Dota Helper HUD")

HUD_XML = """<root>
  <snippets>
    <snippet name="HealthBarDeath_FirstBlood">
      <MoviePanel class="HealthBarDieEffect" src="file://{resources}/videos/healthbar_deaths/healthbar_firstblood_02.webm" />
    </snippet>
    <snippet name="HealthBarDeath_First">
      <MoviePanel class="HealthBarDieEffect" src="file://{resources}/videos/healthbar_deaths/healthbar_death_n_1st.webm" />
    </snippet>
    <snippet name="HealthBarDeath_First_Enemy">
      <MoviePanel class="HealthBarDieEffect" src="file://{resources}/videos/healthbar_deaths/healthbar_death_n_1st.webm" />
    </snippet>
    <snippet name="InGameDir">
      <MoviePanel src="file://{resources}/videos/in_game_dir.webm" />
    </snippet>
    <snippet name="FromOtherMod">
      <MoviePanel src="s2r://panorama/videos/background.webm" />
    </snippet>
    <snippet name="Escape">
      <MoviePanel src="file://{resources}/../../escape.webm" />
    </snippet>
  </snippets>
  <Panel id="HUDElements" />
</root>
"""

FAKE_CORE = {
    "__init__.py": "",
    "base.py": (
        "import os\n"
        'build_dir = "vpk_build"\n'
        "is_win = True\n"
        "log_rescomp = os.path.join(os.getcwd(), 'logs', 'resourcecompiler.txt')\n"
    ),
    "constants.py": (
        "import os\n"
        "dota_resource_compiler_path = os.path.join(os.getcwd(), 'config', 'rescomproot', 'game', 'bin', 'win64', 'resourcecompiler.exe')\n"
        "minify_dota_compile_input_path = os.path.join(os.getcwd(), 'config', 'rescomproot', 'content', 'dota_addons', 'minify')\n"
        "minify_dota_compile_output_path = os.path.join(os.getcwd(), 'config', 'rescomproot', 'game', 'dota_addons', 'minify')\n"
    ),
    "log.py": "warnings = []\ndef write_warning(text='', *args, **kwargs):\n    warnings.append(text)\n",
    "output.py": (
        "lines = []\n"
        "def add_text(text, *args, msg_type=None, indent=False, **kwargs):\n"
        "    lines.append(text.format(*args) if args else text)\n"
    ),
}

# Подставной resourcecompiler: собирает content/.../x.wav в game/.../x.vsnd_c.
# Если путь содержит текст из DH_FAKE_FAIL, падает, как настоящий на плохом файле.
FAKE_COMPILER = """#!/usr/bin/env python3
import os, sys
path = sys.argv[sys.argv.index("-i") + 1]
fail = os.environ.get("DH_FAKE_FAIL")
if fail and fail in path:
    print("Can't compile %s, not a valid .wav file" % path)
    sys.exit(1)
with open(path, "rb") as f:
    head = f.read(12)
if head[:4] != b"RIFF" or head[8:12] != b"WAVE":
    sys.exit(2)
sep = os.sep
out = path.replace(sep + "content" + sep, sep + "game" + sep)[:-4] + ".vsnd_c"
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "wb") as f:
    f.write(b"VSND" + head)
print("1 compiled, 0 failed")
"""

failures = []


def check(cond, what):
    print(("ok   " if cond else "FAIL ") + what)
    if not cond:
        failures.append(what)


def run_script(minify, name):
    """Как helper.exec_script в Minify: importlib + main()."""
    path = os.path.join(minify, "mods", "Dota Helper HUD", name)
    spec = importlib.util.spec_from_file_location("dotahelperhud_" + name[:-3], path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.main()
    return module


def main():
    tmp = tempfile.mkdtemp(prefix="dh_compile_fix_")
    old_cwd = os.getcwd()
    try:
        minify = os.path.join(tmp, "Minify")
        core = os.path.join(minify, "core")
        os.makedirs(core)
        for name, text in FAKE_CORE.items():
            with open(os.path.join(core, name), "w", encoding="utf-8") as file:
                file.write(text)
        mod_dir = os.path.join(minify, "mods", "Dota Helper HUD")
        os.makedirs(mod_dir)
        for name in ("script_after_decompile.py", "script_after_recompile.py"):
            shutil.copy(os.path.join(MOD, name), mod_dir)
        shutil.copytree(os.path.join(MOD, "sounds"), os.path.join(mod_dir, "sounds"))

        hud = os.path.join(minify, "vpk_build", "panorama", "layout", "hud", "hud_reborn.xml")
        os.makedirs(os.path.dirname(hud))
        with open(hud, "w", encoding="utf-8") as file:
            file.write(HUD_XML)

        root = os.path.join(minify, "config", "rescomproot")
        out = os.path.join(root, "game", "dota_addons", "minify")
        game_dota = os.path.join(root, "game", "dota")
        # видео, которое компилятор и так видит (game/dota рядом с компилятором)
        os.makedirs(os.path.join(game_dota, "panorama", "videos"))
        with open(os.path.join(game_dota, "panorama", "videos", "in_game_dir.webm"), "wb") as file:
            file.write(b"real video")
        # видео, которое положил другой мод (как Custom Background Video)
        os.makedirs(os.path.join(out, "panorama", "videos"))
        other = os.path.join(out, "panorama", "videos", "background.webm")
        with open(other, "wb") as file:
            file.write(b"user background")

        compiler = os.path.join(root, "game", "bin", "win64", "resourcecompiler.exe")
        os.makedirs(os.path.dirname(compiler))
        with open(compiler, "w", encoding="utf-8") as file:
            file.write(FAKE_COMPILER)
        os.chmod(compiler, 0o755)

        os.chdir(tmp)
        dec = run_script(minify, "script_after_decompile.py")
        check(os.getcwd() == minify, "скрипт переходит в папку Minify, как встроенные моды")

        deaths = os.path.join(out, "panorama", "videos", "healthbar_deaths")
        made = sorted(os.listdir(deaths)) if os.path.isdir(deaths) else []
        check(made == ["healthbar_death_n_1st.webm", "healthbar_firstblood_02.webm"],
              "заглушки только для недостающих видео, повтор ссылки один раз: %s" % made)
        with open(os.path.join(deaths, "healthbar_death_n_1st.webm"), "rb") as file:
            data = file.read()
        check(data == dec.STANDIN, "в заглушке прозрачное видео")
        check(data[:4] == b"\x1a\x45\xdf\xa3", "заглушка начинается с заголовка WebM (EBML)")
        check(not os.path.exists(os.path.join(out, "panorama", "videos", "in_game_dir.webm")),
              "видео из game/dota не подменяется")
        with open(other, "rb") as file:
            check(file.read() == b"user background", "видео другого мода не тронуто")
        check(not os.path.exists(os.path.join(tmp, "escape.webm"))
              and not os.path.exists(os.path.join(root, "game", "escape.webm")),
              "путь с .. пропущен")

        from core import log, output  # noqa: E402  (поддельный core из временной папки)
        check(any("2 видео" in line for line in output.lines), "Minify пишет, сколько заглушек: %s" % output.lines)
        check(log.warnings == [], "без предупреждений: %s" % log.warnings)

        # Свои звуки: собраны под именами старых звуков игры, исходники из сборки убраны
        content = os.path.join(root, "content", "dota_addons", "minify")
        for target in dec.SOUNDS:
            vsnd = os.path.join(out, *target[1].split("/")) + ".vsnd_c"
            check(os.path.isfile(vsnd), "звук %s собран в %s" % (target[0], target[1]))
        left = [f for _r, _d, fs in os.walk(content) for f in fs if f.endswith(".wav")]
        check(left == [], "WAV не остаются в папке общей компиляции: %s" % left)
        check(any("свои звуки собраны: 3 из 3" in line for line in output.lines), "Minify пишет про звуки: %s" % output.lines)
        check(os.path.isfile(os.path.join(minify, "logs", "dota_helper_sounds.txt")), "лог сборки звуков рядом с логом компилятора")
        for name, _target in dec.SOUNDS:
            with open(os.path.join(MOD, "sounds", name), "rb") as file:
                head = file.read(44)
            check(head[:4] == b"RIFF" and head[8:16] == b"WAVEfmt " and head[20:22] == b"\x01\x00",
                  "%s: обычный WAV PCM" % name)
        js = open(os.path.join(MOD, "files_uncompiled", "panorama", "scripts", "dota_helper.js"), encoding="utf-8").read()
        for event in ("ui.crafting_pulse", "versus_screen.towers_callout", "ui.crafting_mech"):
            check('"%s"' % event in js, "мод вызывает событие %s" % event)

        # Один звук не собрался: он пропущен, остальные на месте, патч не падает
        os.environ["DH_FAKE_FAIL"] = "mech_open"
        output.lines.clear()
        run_script(minify, "script_after_decompile.py")
        del os.environ["DH_FAKE_FAIL"]
        check(not os.path.exists(os.path.join(out, "sounds", "ui", "crafting", "mech_open.vsnd_c")),
              "несобранный звук не попадает в VPK")
        check(os.path.isfile(os.path.join(out, "sounds", "ui", "crafting", "crafting_pulse.vsnd_c")),
              "остальные звуки собраны")
        check(any("2 из 3" in line for line in output.lines), "Minify пишет 2 из 3: %s" % output.lines)
        check(len(log.warnings) == 1 and "eaolw.wav" in log.warnings[0], "предупреждение называет звук: %s" % log.warnings)
        left = [f for _r, _d, fs in os.walk(content) for f in fs if f.endswith(".wav")]
        check(left == [], "после сбоя WAV тоже убраны: %s" % left)
        log.warnings.clear()

        # Нет компилятора: звуки пропущены с предупреждением
        os.rename(compiler, compiler + ".off")
        run_script(minify, "script_after_decompile.py")
        os.rename(compiler + ".off", compiler)
        check(len(log.warnings) == 1 and "old_god.wav" in log.warnings[0], "без компилятора только предупреждение")
        check(not os.path.exists(os.path.join(out, "sounds", "ui", "crafting", "crafting_pulse.vsnd_c")),
              "без компилятора старый собранный звук не остаётся")
        log.warnings.clear()

        rec = run_script(minify, "script_after_recompile.py")
        check(rec.STANDIN_SIZE == len(dec.STANDIN), "размер заглушки совпадает в обоих скриптах")
        check(rec.STANDIN_SHA256 == hashlib.sha256(dec.STANDIN).hexdigest(), "хеш заглушки совпадает в обоих скриптах")
        check(not os.path.exists(deaths), "после компиляции заглушки и их пустая папка удалены")
        check(os.path.exists(other), "видео другого мода осталось")
        check(os.path.isdir(os.path.join(out, "panorama")), "папка panorama сборки осталась")

        # Сборка без ссылок на видео: ничего не создаётся
        os.remove(hud)
        output.lines.clear()
        run_script(minify, "script_after_decompile.py")
        check(not os.path.exists(deaths) and not [line for line in output.lines if "видео" in line],
              "без hud_reborn.xml заглушек нет")

        # Сломанная папка сборки не роняет патч
        constants_backup = sys.modules["core.constants"].minify_dota_compile_output_path
        sys.modules["core.constants"].minify_dota_compile_output_path = None
        log.warnings.clear()
        run_script(minify, "script_after_recompile.py")
        check(len(log.warnings) == 1, "ошибка уходит в предупреждения Minify, а не в исключение")
        sys.modules["core.constants"].minify_dota_compile_output_path = constants_backup
    finally:
        os.chdir(old_cwd)
        shutil.rmtree(tmp, ignore_errors=True)

    print("FAILED: %d" % len(failures) if failures else "OK")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
