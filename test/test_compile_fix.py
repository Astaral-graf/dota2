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
    "base.py": 'build_dir = "vpk_build"\n',
    "constants.py": (
        "import os\n"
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
        check(log.warnings == [], "без предупреждений")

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
        check(not os.path.exists(deaths) and output.lines == [], "без hud_reborn.xml заглушек нет")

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
