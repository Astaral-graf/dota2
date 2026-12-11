"""Прозрачное окно поверх игры.

На Windows окно растягивается на весь экран, его фон прозрачен, а клики
проходят сквозь него в игру (WS_EX_TRANSPARENT). Dota должна быть в режиме
«Окно без рамки» (borderless): поверх эксклюзивного полноэкранного режима
Windows не показывает чужие окна.

На других системах (или с --preview) открывается обычное окно с серым фоном,
чтобы посмотреть, как всё выглядит.
"""
from __future__ import annotations

import math
import sys
import time
import tkinter as tk

from . import geometry as geo
from .alerts import Alert
from .app import App
from .clock import fmt_clock

IS_WIN = sys.platform == "win32"
KEY = "#010203"          # этот цвет Windows делает прозрачным
PREVIEW_BG = "#33402f"   # «трава» для режима предпросмотра

CARD_BG = "#12151b"
CARD_EDGE = "#2a2f3a"
TEXT = "#f2f4f8"
TEXT_DIM = "#9aa3b2"


def _mix(c1: str, c2: str, k: float) -> str:
    """Смешать два цвета #rrggbb, k=0 -> c1, k=1 -> c2."""
    k = max(0.0, min(1.0, k))
    a = [int(c1[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(c2[i:i + 2], 16) for i in (1, 3, 5)]
    r = [round(x + (y - x) * k) for x, y in zip(a, b)]
    if r == [1, 2, 3]:  # не попасть случайно в прозрачный цвет
        r[2] = 4
    return "#%02x%02x%02x" % tuple(r)


def _enable_dpi_awareness() -> None:
    if not IS_WIN:
        return
    import ctypes
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


class Overlay:
    def __init__(self, app: App, preview: bool = False):
        self.app = app
        self.cfg = app.cfg.get("overlay", {})
        self.preview = preview or not IS_WIN
        self.s = float(self.cfg.get("scale", 1.0))
        self.fps = int(self.cfg.get("fps", 30))
        self.font = "Segoe UI" if IS_WIN else "DejaVu Sans"

        _enable_dpi_awareness()
        self.root = tk.Tk()
        self.root.title("Dota Helper")
        if self.preview:
            w, h = self.cfg.get("preview_size", [1280, 720])
            self.root.geometry(f"{w}x{h}+40+40")
            bg = PREVIEW_BG
        else:
            geom = self.cfg.get("geometry")  # [x, y, w, h], если нужен другой монитор
            if geom:
                x, y, w, h = geom
            else:
                x, y = 0, 0
                w, h = self.root.winfo_screenwidth(), self.root.winfo_screenheight()
            self.root.geometry(f"{w}x{h}+{x}+{y}")
            self.root.overrideredirect(True)
            self.root.attributes("-topmost", True)
            self.root.attributes("-transparentcolor", KEY)
            self.root.attributes("-alpha", float(self.cfg.get("alpha", 0.93)))
            bg = KEY
        self.W, self.H = w, h
        self.bg = bg
        self.canvas = tk.Canvas(self.root, width=w, height=h, bg=bg, highlightthickness=0)
        self.canvas.pack(fill="both", expand=True)
        self.root.update_idletasks()
        if not self.preview:
            self._make_click_through()
        self.root.bind("<Escape>", lambda e: self.root.destroy())

        self._cards: dict[str, dict] = {}
        self._flash: tuple[float, float, str] | None = None  # (начало, конец, цвет)
        self._last_topmost = 0.0

    # ---------- Windows: клики насквозь ----------
    def _make_click_through(self) -> None:
        import ctypes
        user32 = ctypes.windll.user32
        hwnd = user32.GetParent(self.root.winfo_id())
        GWL_EXSTYLE = -20
        WS_EX_LAYERED, WS_EX_TRANSPARENT = 0x80000, 0x20
        WS_EX_TOOLWINDOW, WS_EX_NOACTIVATE = 0x80, 0x08000000
        style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        user32.SetWindowLongW(
            hwnd, GWL_EXSTYLE,
            style | WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
        )

    # ---------- цикл ----------
    def run(self) -> None:
        self.root.after(0, self._frame)
        self.root.mainloop()

    def _frame(self) -> None:
        t0 = time.monotonic()
        self.app.tick()
        if self.app.quit_requested:
            self.root.destroy()
            return
        self.draw()
        if not self.preview and t0 - self._last_topmost > 3:
            self._last_topmost = t0
            self.root.attributes("-topmost", True)
        spent = (time.monotonic() - t0) * 1000
        self.root.after(max(5, int(1000 / self.fps - spent)), self._frame)

    def f(self, size: float, bold: bool = False):
        return (self.font, max(6, int(size * self.s)), "bold" if bold else "normal")

    # ---------- отрисовка ----------
    def draw(self) -> None:
        c = self.canvas
        c.delete("all")
        if not self.app.overlay_visible:
            return
        wall = time.monotonic()
        clock = self.app.clock.now()
        model = self.app.model

        if model.low_hp:
            self._draw_low_hp(wall)
        self._draw_flash(wall)
        if self.cfg.get("show_panel", True):
            self._draw_panel(clock, wall)
        self._draw_cards(clock, wall)

    def _border(self, thickness: float, color: str, inset: float = 0) -> None:
        W, H, t, i = self.W, self.H, thickness, inset
        for x0, y0, x1, y1 in ((i, i, W - i, i + t), (i, H - i - t, W - i, H - i),
                               (i, i, i + t, H - i), (W - i - t, i, W - i, H - i)):
            self.canvas.create_rectangle(x0, y0, x1, y1, fill=color, width=0)

    def _draw_low_hp(self, wall: float) -> None:
        pulse = 0.5 + 0.5 * math.sin(wall * 6.0)
        layers = 4
        total = (6 + 10 * pulse) * self.s
        step = total / layers
        for i in range(layers):
            col = _mix("#ff1744", "#6d0000", i / (layers - 1))
            self._border(step, col, inset=i * step)
        hp = self.app.model.hero.get("health_percent", 0)
        self.canvas.create_text(
            self.W / 2, total + 22 * self.s, text=f"МАЛО HP · {hp}%",
            fill=_mix("#ff5252", "#ffffff", pulse * 0.6), font=self.f(16, True),
        )

    def _draw_flash(self, wall: float) -> None:
        if not self._flash:
            return
        start, end, color = self._flash
        if wall > end:
            self._flash = None
            return
        k = 1 - (wall - start) / (end - start)  # 1 -> 0
        self._border(22 * self.s * k, _mix(color, "#ffffff", 0.35 * k))
        if k > 0.6:
            self._border(4 * self.s, "#ffffff", inset=22 * self.s * k)

    # ---------- карточки уведомлений ----------
    def _draw_cards(self, clock: float | None, wall: float) -> None:
        s = self.s
        cw, ch, gap, margin = 340 * s, 66 * s, 10 * s, 24 * s
        active = self.app.alerts.active(clock, wall)
        keys = {a.key for a in active}
        for a in active:
            st = self._cards.setdefault(a.key, {"off": 1.0})
            st["alert"], st["leaving"] = a, False
            rem = a.remaining(clock)
            if a.flash and not a.flashed and rem is not None and rem <= 0:
                a.flashed = True
                self._flash = (wall, wall + 0.9, a.color)
                if a.lead > 0:
                    self.app.audio.play("now")
        for k, st in list(self._cards.items()):
            if k not in keys:
                st["leaving"] = True
            target = 1.0 if st["leaving"] else 0.0
            st["off"] += (target - st["off"]) * 0.3
            if st["leaving"] and st["off"] > 0.97:
                del self._cards[k]

        right = self.cfg.get("cards_side", "right") == "right"
        y = self.H * float(self.cfg.get("cards_y_frac", 0.17))
        for st in sorted(self._cards.values(), key=lambda st: st["alert"].created):
            slide = st["off"] * (cw + margin + 20 * s)
            x = (self.W - margin - cw + slide) if right else (margin - slide)
            self._card(st["alert"], x, y, cw, ch, clock, wall)
            y += ch + gap

    def _card(self, a: Alert, x: float, y: float, cw: float, ch: float,
              clock: float | None, wall: float) -> None:
        c, s = self.canvas, self.s
        rem = a.remaining(clock)
        blink = 0.5 + 0.5 * math.sin(wall * 12)
        now_phase = rem is not None and rem <= 0

        edge = _mix(a.color, "#ffffff", blink * 0.5) if now_phase else CARD_EDGE
        bg = _mix(CARD_BG, a.color, 0.18 + 0.12 * blink) if now_phase else CARD_BG
        c.create_rectangle(x, y, x + cw, y + ch, fill=bg, outline=edge, width=max(1, int(2 * s)))
        c.create_rectangle(x, y, x + 6 * s, y + ch, fill=a.color, width=0)

        c.create_text(x + 18 * s, y + 12 * s, anchor="nw", text=a.title,
                      fill=TEXT, font=self.f(13, True))
        if a.subtitle:
            c.create_text(x + 18 * s, y + 38 * s, anchor="nw", text=a.subtitle,
                          fill=TEXT_DIM, font=self.f(10))

        if rem is not None:
            if now_phase:
                label, col = "СЕЙЧАС", _mix(a.color, "#ffffff", blink)
            else:
                label = str(math.ceil(rem)) if rem < 60 else fmt_clock(rem)
                col = _mix(a.color, "#ffffff", blink) if rem <= 5 else a.color
            c.create_text(x + cw - 16 * s, y + ch / 2, anchor="e", text=label,
                          fill=col, font=self.f(20 if not now_phase else 15, True))
            frac = 0.0 if now_phase or a.lead <= 0 else max(0.0, min(1.0, rem / a.lead))
        else:
            frac = max(0.0, 1 - (wall - a.created) / max(a.hold, 0.1))
        if frac > 0:
            x0 = x + 6 * s
            c.create_rectangle(x0, y + ch - 4 * s, x0 + (cw - 6 * s) * frac, y + ch,
                               fill=a.color, width=0)

    # ---------- левая панель + миникарта ----------
    def _draw_panel(self, clock: float | None, wall: float) -> None:
        c, s, app, model = self.canvas, self.s, self.app, self.app.model
        x = float(self.cfg.get("panel_x", 18)) * s
        y = self.H * float(self.cfg.get("panel_y_frac", 0.30))
        pw, row = 260 * s, 22 * s
        pad = 10 * s

        upcoming = app.engine.upcoming(clock, int(self.cfg.get("panel_rows", 6))) \
            if clock is not None and model.in_game else []
        enemies = sorted((e for e in model.enemies.values()), key=lambda e: -e.last_seen)
        missing = [e for e in enemies if not e.visible][:5]
        show_mm = self.cfg.get("show_minimap", True) and model.in_game
        mm = 190 * s

        h = pad + 30 * s + max(1, len(upcoming)) * row + 26 * s
        if show_mm:
            h += mm + 12 * s + max(1, len(missing)) * 18 * s + 8 * s
        c.create_rectangle(x, y, x + pw, y + h, fill="#0e1116", outline=CARD_EDGE)

        # шапка
        cy = y + pad
        dot = "#4caf50" if app.connected else _mix("#616161", "#bdbdbd", 0.5 + 0.5 * math.sin(wall * 3))
        c.create_oval(x + pad, cy + 6 * s, x + pad + 10 * s, cy + 16 * s, fill=dot, width=0)
        c.create_text(x + pad + 18 * s, cy + 11 * s, anchor="w", text="DOTA HELPER",
                      fill=TEXT_DIM, font=self.f(10, True))
        c.create_text(x + pw - pad, cy + 11 * s, anchor="e",
                      text=fmt_clock(clock) + (" ⏸" if app.clock.paused else ""),
                      fill=TEXT, font=self.f(15, True))
        cy += 30 * s

        if not app.connected:
            c.create_text(x + pad, cy + row / 2, anchor="w", text="Жду данные от Dota 2…",
                          fill=TEXT_DIM, font=self.f(10))
            cy += row
        elif not upcoming:
            c.create_text(x + pad, cy + row / 2, anchor="w",
                          text="Матч ещё не начался" if not model.in_game else "—",
                          fill=TEXT_DIM, font=self.f(10))
            cy += row
        for rule, t in upcoming:
            rem = t - clock
            soon = rem <= max(rule.lead or [10])
            col = _mix(rule.color, "#ffffff", 0.5 + 0.5 * math.sin(wall * 8)) if soon else rule.color
            c.create_oval(x + pad, cy + row / 2 - 4 * s, x + pad + 8 * s, cy + row / 2 + 4 * s,
                          fill=rule.color, width=0)
            c.create_text(x + pad + 16 * s, cy + row / 2, anchor="w", text=rule.label,
                          fill=TEXT, font=self.f(10))
            c.create_text(x + pw - pad, cy + row / 2, anchor="e", text=fmt_clock(math.ceil(rem)),
                          fill=col, font=self.f(11, True))
            cy += row

        pulls_on = "pull" not in app.engine.disabled_groups
        c.create_text(x + pad, cy + 12 * s, anchor="w",
                      text=f"Отводы/стаки: {'вкл' if pulls_on else 'выкл'}  ·  звук: "
                           f"{'выкл' if app.audio.muted else 'вкл'}",
                      fill="#81c784" if pulls_on else "#757575", font=self.f(9))
        cy += 26 * s

        if show_mm:
            self._draw_minimap(x + (pw - mm) / 2, cy, mm, clock, enemies)
            cy += mm + 12 * s
            if not model.minimap_seen:
                c.create_text(x + pad, cy + 8 * s, anchor="w",
                              text="Игра не прислала врагов на миникарте",
                              fill="#757575", font=self.f(9))
                cy += 18 * s
            elif not missing:
                c.create_text(x + pad, cy + 8 * s, anchor="w", text="Все видимые враги на карте",
                              fill="#757575", font=self.f(9))
            for e in missing:
                ago = (clock - e.last_seen) if clock is not None else 0
                c.create_text(x + pad, cy + 8 * s, anchor="w", text=e.name,
                              fill=self._age_color(ago), font=self.f(9, True))
                c.create_text(x + pw - pad, cy + 8 * s, anchor="e",
                              text=f"{fmt_clock(ago)} назад · {e.zone}",
                              fill=TEXT_DIM, font=self.f(9))
                cy += 18 * s

    @staticmethod
    def _age_color(age: float) -> str:
        if age < 20:
            return "#ff7043"
        if age < 60:
            return _mix("#ff7043", "#ffb300", (age - 20) / 40)
        return _mix("#ffb300", "#757575", min(1, (age - 60) / 120))

    def _draw_minimap(self, x: float, y: float, size: float, clock, enemies) -> None:
        c, s, model = self.canvas, self.s, self.app.model
        c.create_rectangle(x, y, x + size, y + size, fill="#141a14", outline=CARD_EDGE)

        def P(wx, wy):
            px, py = geo.world_to_minimap(wx, wy, size)
            return x + px, y + py

        lane = "#3b4250"
        w = max(1, int(3 * s))
        # линии (приблизительно)
        c.create_line(*P(-6200, -5200), *P(-6200, 6000), *P(5200, 6000), fill=lane, width=w)
        c.create_line(*P(-5200, -6200), *P(6200, -6200), *P(6200, 5200), fill=lane, width=w)
        c.create_line(*P(-5000, -4600), *P(4600, 4300), fill=lane, width=w)
        c.create_line(*P(-7600, 7600), *P(7600, -7600), fill="#1f4a73", width=max(1, int(4 * s)))
        r = 18 * s
        bx, by = P(-6500, -6000)
        c.create_rectangle(bx - r, by - r, bx + r, by + r, outline="#2e7d32", width=w)
        bx, by = P(6200, 5700)
        c.create_rectangle(bx - r, by - r, bx + r, by + r, outline="#8e2424", width=w)

        if model.hero_pos:
            hx, hy = P(*model.hero_pos)
            c.create_oval(hx - 5 * s, hy - 5 * s, hx + 5 * s, hy + 5 * s,
                          fill="#00e5ff", outline="#ffffff")

        for e in enemies:
            ex, ey = P(e.x, e.y)
            if e.visible:
                rr = 5 * s
                c.create_oval(ex - rr, ey - rr, ex + rr, ey + rr, fill="#ff1744", outline="#ffffff")
            else:
                ago = (clock - e.last_seen) if clock is not None else 0
                col = self._age_color(ago)
                rr = 4 * s
                c.create_oval(ex - rr, ey - rr, ex + rr, ey + rr, outline=col, width=max(1, int(2 * s)))
            c.create_text(ex + 7 * s, ey - 7 * s, anchor="w", text=e.name[:7],
                          fill="#ffffff" if e.visible else TEXT_DIM, font=self.f(7))
