"""Звук: короткие сигналы (winsound) или голос (встроенный синтезатор речи Windows).

Если в папке sounds/ лежит файл <тип>.wav (rune.wav, pull.wav, roshan.wav, mia.wav,
soft.wav), играет он вместо писка.
"""
from __future__ import annotations

import logging
import queue
import subprocess
import sys
import threading
from pathlib import Path

log = logging.getLogger("audio")

IS_WIN = sys.platform == "win32"
SOUNDS_DIR = Path(__file__).resolve().parent.parent / "sounds"

# (частота Гц, длительность мс) для каждого типа сигнала
BEEPS = {
    "rune":   [(880, 90), (1175, 140)],
    "pull":   [(660, 80), (660, 80)],
    "roshan": [(440, 150), (330, 220)],
    "mia":    [(988, 70), (784, 70), (988, 70)],
    "soft":   [(740, 90)],
    "now":    [(1320, 120)],
}

PS_SCRIPT = r"""
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq '%CULTURE%' } | Select-Object -First 1
  if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
} catch {}
$s.Rate = 2
while (($line = [Console]::In.ReadLine()) -ne $null) { $s.SpeakAsync($line) | Out-Null }
"""


class Audio:
    def __init__(self, cfg: dict):
        sc = cfg.get("sound", {})
        self.mode = sc.get("mode", "beep")  # beep | voice | off
        self.culture = sc.get("voice_culture", "ru-RU")
        self.muted = self.mode == "off"
        self._q: queue.Queue = queue.Queue()
        self._tts: subprocess.Popen | None = None
        threading.Thread(target=self._worker, daemon=True, name="audio").start()

    def toggle_mute(self) -> bool:
        self.muted = not self.muted
        return not self.muted

    def play(self, kind: str | None, voice: str | None = None) -> None:
        if self.muted or not kind:
            return
        self._q.put((kind, voice))

    # ---------- поток ----------
    def _worker(self) -> None:
        while True:
            kind, voice = self._q.get()
            try:
                if self.mode == "voice" and voice and IS_WIN:
                    self._speak(voice)
                else:
                    self._beep(kind)
            except Exception:
                log.exception("Не удалось воспроизвести звук")

    def _beep(self, kind: str) -> None:
        if not IS_WIN:
            sys.stdout.write("\a")
            sys.stdout.flush()
            return
        import winsound

        wav = SOUNDS_DIR / f"{kind}.wav"
        if wav.exists():
            winsound.PlaySound(str(wav), winsound.SND_FILENAME)
            return
        for freq, ms in BEEPS.get(kind, BEEPS["soft"]):
            winsound.Beep(freq, ms)

    def _speak(self, text: str) -> None:
        if self._tts is None or self._tts.poll() is not None:
            self._tts = subprocess.Popen(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command",
                 PS_SCRIPT.replace("%CULTURE%", self.culture)],
                stdin=subprocess.PIPE, text=True, encoding="utf-8",
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        assert self._tts.stdin is not None
        self._tts.stdin.write(text.replace("\n", " ") + "\n")
        self._tts.stdin.flush()
