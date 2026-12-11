"use strict";
// Dota Helper HUD v3: меню в стиле чит-меню на Delete, таймеры, оповещения, окна, которые
// можно перетаскивать мышью, трейлы курсора, последнее место врагов на миникарте.
//
// Что скрипт НЕ делает: не нажимает клавиши, не отдаёт приказы, не читает память игры.
// Про врагов он знает только то, что игра уже показала тебе на экране: пока враг в тумане,
// сервер не присылает клиенту его координаты. Скрипт запоминает место, где ты видел героя
// последним, и считает секунды. Дополнительно он сверяет координаты с радиусом обзора
// союзников и не записывает точку, которую союзники видеть не могли.

var DH_VERSION = "3.1.0";

// ===================== НАСТРОЙКИ ПО УМОЛЧАНИЮ =====================
// В игре всё это меняется в меню: Insert, Ctrl+Alt (зажать) или кнопка «Меню» на экране.
// Часть значений по умолчанию задаётся в Minify, в настройках мода (шестерёнка).
var DH_DEFAULTS = {
  menuKey: "INS",
  menuChord: true,             // Ctrl+Alt (зажать) тоже открывает меню
  sound: true,
  allMaps: false,              // таймеры и на нестандартных картах (кастомки)
  timers: {                    // секунды игровых часов; interval 0 = один раз
    bounty:    { on: true,  lead: 10, start: 0,    interval: 240, until: 0,    sound: true },
    water:     { on: true,  lead: 10, start: 120,  interval: 120, until: 240,  sound: true },
    power:     { on: true,  lead: 10, start: 360,  interval: 120, until: 0,    sound: true },
    wisdom:    { on: true,  lead: 20, start: 420,  interval: 420, until: 0,    sound: true },
    pull:      { on: true,  lead: 5,  start: 75,   interval: 30,  until: 720,  sound: true },
    stack:     { on: true,  lead: 5,  start: 113,  interval: 60,  until: 1500, sound: true },
    daynight:  { on: false, lead: 10, start: 300,  interval: 300, until: 0,    sound: true },
    lotus:     { on: false, lead: 10, start: 180,  interval: 180, until: 0,    sound: true },
    tormentor: { on: false, lead: 30, start: 1200, interval: 0,   until: 0,    sound: true }
  },
  roshan: { on: true, min: 480, max: 660, aegis: 300, tormentor: 600 },
  fx: {
    trail: "ribbon", trailLen: 18, trailSize: 12, trailColor: "#5b8cff", trailRainbow: false, trailGlow: true,
    ripples: true, edgeFlash: true, bigCountdown: true,
    killFx: true, deathFx: true, levelFx: true
  },
  ui: {
    accent: "#5b8cff", menuOpacity: 97, menuScale: 100, winOpacity: 92, snap: true,
    timers: true, timersRows: 6, timerBars: true, toasts: true, toastMax: 5, watermark: true, gear: true,
    // позиции в долях экрана; null — место по умолчанию
    pos: { menu: null, timers: null, missing: null, toasts: null, watermark: null, center: null, gear: null },
    size: { timers: 100, missing: 100, toasts: 100, watermark: 100, center: 100, gear: 100 }
  },
  hero: {
    lowHp: 30, ult: true, items: true, itemMinCd: 25, midas: true,
    tp: true, tpEvery: 60, skillPoints: true, death: true, lhGoal: 50
  },
  enemies: {
    lastSeen: true, counter: true, forget: 180, iconSize: 26, opacity: 70,
    list: true, mia: false, miaSec: 8, debug: false
  },
  map: { scaleX: 100, scaleY: 100, offX: 0, offY: 0, calibrate: false },
  accept: { on: true, delay: 3 }
};

var DH_TIMER_DEFS = [
  { id: "bounty", label: "Руны богатства", color: "#f5c542", kind: "rune" },
  { id: "water", label: "Водяные руны", color: "#4fc3f7", kind: "rune" },
  { id: "power", label: "Силовая руна", color: "#b388ff", kind: "rune" },
  { id: "wisdom", label: "Руны мудрости", color: "#80cbc4", kind: "rune" },
  { id: "pull", label: "Отвод", color: "#81c784", kind: "pull", zone: "safelane", panel: false,
    hint: "только когда ты у своей лёгкой линии" },
  { id: "stack", label: "Стак", color: "#ffb74d", kind: "pull", zone: "own_jungle", panel: false,
    hint: "только когда ты в своём лесу" },
  { id: "daynight", label: "Смена дня и ночи", color: "#90a4ae", kind: "soft" },
  { id: "lotus", label: "Лотосы", color: "#f48fb1", kind: "soft", hint: "тайминг зависит от патча" },
  { id: "tormentor", label: "Торментор (первый)", color: "#7986cb", kind: "soft", hint: "тайминг зависит от патча" }
];
// ===================================================================

var DH = (function () {
  var ST_PRE_GAME = 8, ST_IN_PROGRESS = 10, ST_POST_GAME = 11;
  var STAGES = {
    0: "Загрузка", 1: "Ждём игроков", 2: "Настройка игры", 3: "Драфт", 4: "Выбор героев",
    5: "Время стратегии", 6: "Показ команд", 7: "Загрузка карты", 8: "Подготовка (до 0:00)",
    9: "Сценарий", 10: "Игра идёт", 11: "Игра окончена", 12: "Отключение"
  };
  var ULTIMATE = 1, MAX_STEP = 3, TP_SLOT = 15, NEUTRAL_SLOT = 16;
  var SOUNDS = {
    rune: "ui.npe_objective_given", pull: "Tutorial.TaskProgress", roshan: "General.PingAttack",
    soft: "ui_team_select_pick_team", now: "General.PingAttack", click: "General.ButtonClick"
  };
  var TRAILS = [["off", "Выкл"], ["comet", "Комета"], ["neon", "Неон"], ["ribbon", "Лента"], ["rainbow", "Радужная лента"],
    ["spring", "Пружинка"], ["ring", "Кольцо"], ["fairy", "Пыльца фей"], ["bubbles", "Пузыри"], ["snow", "Снег"], ["sparks", "Искры"]];
  // [имя для bind в консоли, подпись, имя клавиши Panorama]
  var KEYS = [["INS", "Insert", "key_insert"], ["F8", "F8", "key_f8"], ["HOME", "Home", "key_home"], ["END", "End", "key_end"],
    ["PGUP", "Page Up", "key_pageup"], ["PGDN", "Page Down", "key_pagedown"], ["DEL", "Delete", "key_delete"]];
  var DEFAULT_BOUNDS = { minX: -8832, maxX: 8832, minY: -8320, maxY: 8320 };
  var MULTI = ["УБИЙСТВО", "ДВОЙНОЕ!", "ТРОЙНОЕ!", "УЛЬТРА!", "RAMPAGE!"];
  var CMD = "dota_helper_menu";

  // ---------------- утилиты ----------------
  function wall() { return Date.now() / 1000; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function safe(fn, dflt) { try { var v = fn(); return v === undefined ? dflt : v; } catch (e) { return dflt; } }
  function has(obj, name) { return !!obj && typeof obj[name] === "function"; }

  function fmt(sec) {
    var neg = sec < 0;
    var s = Math.floor(Math.abs(sec));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    s = s % 60;
    var mm = h > 0 ? (m < 10 ? "0" : "") + m : String(m);
    return (neg ? "-" : "") + (h > 0 ? h + ":" : "") + mm + ":" + (s < 10 ? "0" : "") + s;
  }
  function fmtAgo(sec) { sec = Math.max(0, Math.floor(sec)); return sec < 60 ? sec + "с" : fmt(sec); }

  function hex2(v) { v = clamp(Math.round(v), 0, 255); return (v < 16 ? "0" : "") + v.toString(16); }
  function mixHex(a, b, k) {
    k = clamp(k, 0, 1);
    function p(h, i) { return parseInt(h.substr(1 + i * 2, 2), 16); }
    return "#" + [0, 1, 2].map(function (i) { return hex2(p(a, i) + (p(b, i) - p(a, i)) * k); }).join("");
  }
  function hsl(h, s, l) {
    h = ((h % 360) + 360) % 360;
    var c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    var r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return "#" + hex2((r + m) * 255) + hex2((g + m) * 255) + hex2((b + m) * 255);
  }

  var errSeen = {};
  function logErr(where, e) {
    var msg = "[DotaHelper] " + where + ": " + e;
    errSeen[msg] = (errSeen[msg] || 0) + 1;
    if (errSeen[msg] <= 3) $.Msg(msg);
  }

  // ---------------- таймеры (чистые функции) ----------------
  function occurrencesBetween(rule, a, b) {
    var out = [];
    (rule.at || []).forEach(function (t) { if (t > a && t <= b) out.push(t); });
    if (rule.start !== undefined && rule.interval) {
      var k = Math.max(0, Math.floor((a - rule.start) / rule.interval) + 1);
      var t = rule.start + k * rule.interval;
      while (t <= b) {
        if (t > a && (!rule.until || t <= rule.until)) out.push(t);
        k++;
        t = rule.start + k * rule.interval;
      }
    }
    return out;
  }

  function nextOccurrence(rule, clock) {
    var best = null;
    (rule.at || []).forEach(function (t) { if (t > clock && (best === null || t < best)) best = t; });
    if (rule.start !== undefined && rule.interval) {
      var t = clock < rule.start ? rule.start
        : rule.start + (Math.floor((clock - rule.start) / rule.interval) + 1) * rule.interval;
      if ((!rule.until || t <= rule.until) && (best === null || t < best)) best = t;
    }
    return best;
  }

  // ---------------- зоны карты ----------------
  function zoneOf(x, y) {
    if (x < -4400 && y < -3900) return "base_radiant";
    if (x > 4000 && y > 3600) return "base_dire";
    if (Math.abs(x - y) < 1200) return "mid";
    if (x < -5000 || y > 5000) return "top";
    if (y < -5000 || x > 5000) return "bot";
    var half = (y - x) > 0 ? "top" : "bot";
    if (Math.abs(x + y) < 900) return "river_" + half;
    return "jungle_" + ((x + y) < 0 ? "radiant" : "dire") + "_" + half;
  }
  var ZONE_RU = {
    base_radiant: "база Света", base_dire: "база Тьмы", mid: "мид", top: "верх", bot: "низ",
    river_top: "река (верх)", river_bot: "река (низ)", jungle_radiant_top: "лес Света (верх)",
    jungle_radiant_bot: "лес Света (низ)", jungle_dire_top: "лес Тьмы (верх)", jungle_dire_bot: "лес Тьмы (низ)"
  };
  function isLane(z) { return z === "top" || z === "mid" || z === "bot"; }
  function inSafelane(x, y, team) {
    var z = zoneOf(x, y);
    return team === 2 ? (z === "bot" || z === "jungle_radiant_bot") : (z === "top" || z === "jungle_dire_top");
  }
  function inOwnJungle(x, y, team) {
    return zoneOf(x, y).indexOf("jungle_" + (team === 2 ? "radiant" : "dire")) === 0 || inSafelane(x, y, team);
  }

  // ---------------- настройки ----------------
  var ctx = $.GetContextPanel();
  var shared = getShared();
  var minifyLoaded = false;
  var S = loadSettings();

  function getShared() {
    try {
      var c = GameUI.CustomUIConfig();
      if (c) { if (!c.DotaHelper) c.DotaHelper = {}; return c.DotaHelper; }
    } catch (e) { /* нет общего хранилища: настройки живут до конца матча */ }
    return {};
  }

  function merge(dst, src) {
    if (!src || typeof src !== "object") return dst;
    for (var k in dst) {
      if (!Object.prototype.hasOwnProperty.call(src, k)) continue;
      var a = dst[k], b = src[k];
      if (a && typeof a === "object" && !Array.isArray(a)) merge(a, b);
      else if (typeof a === typeof b) dst[k] = b;
    }
    return dst;
  }

  function parseKV(s) {
    var o = {};
    String(s).split(";").forEach(function (p) {
      var i = p.indexOf("=");
      if (i > 0) o[p.substr(0, i).trim().toLowerCase()] = p.substr(i + 1).trim();
    });
    return o;
  }
  function given(v) { return v !== undefined && v !== "" && String(v).indexOf("<&") < 0; }
  function truthy(v) { v = String(v).trim().toLowerCase(); return !(v === "" || v === "false" || v === "0" || v === "no" || v === "off" || v === "none"); }
  function numOr(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }
  function inList(v, list) { return list.some(function (o) { return o[0] === v; }); }

  // Значения по умолчанию из Minify: мод вставляет скрытую метку с текстом вида
  // "trail=comet;runelead=10;lastseen=True;accept=True;acceptdelay=3;key=DEL".
  function applyMinifyDefaults(s) {
    var lbl = safe(function () { return ctx.FindChildTraverse("DotaHelperDefaults"); }, null);
    if (!lbl || !lbl.text) return;
    var kv = parseKV(lbl.text);
    if (given(kv.trail) && inList(kv.trail, TRAILS)) s.fx.trail = kv.trail;
    if (given(kv.runelead)) {
      var lead = clamp(Math.round(numOr(kv.runelead, 10)), 0, 120);
      ["bounty", "water", "power", "wisdom"].forEach(function (id) { s.timers[id].lead = lead; });
    }
    if (given(kv.lastseen)) s.enemies.lastSeen = truthy(kv.lastseen);
    if (given(kv.accept)) s.accept.on = truthy(kv.accept);
    if (given(kv.acceptdelay)) s.accept.delay = clamp(Math.round(numOr(kv.acceptdelay, 3)), 0, 30);
    if (given(kv.key) && inList(kv.key.toUpperCase(), KEYS)) s.menuKey = kv.key.toUpperCase();
    minifyLoaded = true;
  }

  function loadSettings() {
    var s = clone(DH_DEFAULTS);
    applyMinifyDefaults(s);
    if (shared.settings) merge(s, shared.settings);
    return s;
  }

  function save() { shared.settings = clone(S); }

  // ---------------- состояние ----------------
  var hud = null, root = null;
  var L = {};                        // панели интерфейса
  var G = { ox: 0, oy: 0, sx: 1, sy: 1, at: -1 };   // геометрия корня
  var cards = [];
  var oneshots = {};
  var prevClock = null;
  var bigShown = {};
  var roshanKilledAt = null, roshanManual = false;
  var M = { state: -1, clock: null, map: "", mapKind: "dota", spectator: false, team: 0, hero: -1,
    paused: false, players: 0, bots: 0, lastClock: null, playersAt: -1, resets: 0, lastReset: "" };
  var H = newHeroState();
  var E = {};                        // враги: ent -> запись
  var vis = { at: -1, src: [] };     // источники обзора союзников
  var MAPB = { minX: DEFAULT_BOUNDS.minX, maxX: DEFAULT_BOUNDS.maxX, minY: DEFAULT_BOUNDS.minY, maxY: DEFAULT_BOUNDS.maxY, src: "по умолчанию" };
  var boundsTries = 0, boundsAt = -999;
  var mm = null;                     // {w,h} миникарты в единицах корня
  var calib = [];
  var menu = { open: false, tab: "home", win: null, content: null, tabs: {}, live: [], ctl: [], always: [], paint: [], sliders: [] };
  var hotkey = { cmd: false, bind: false, keys: {}, panel: false, global: false, chordT: 0, chordFired: false };
  var subs = [];
  var FX = { pts: [], dots: [], segs: [], chain: [], spring: null, ring: null, parts: [], rings: [], mouse: [false, false],
    down0: false, center: null, flashes: [], last: 0, lastCur: null, mode: "" };

  function newHeroState() {
    return { kills: null, deaths: null, level: null, ult: {}, items: {}, tpMissingSince: null, tpWarnAt: -999,
      spSince: null, spWarnAt: -999, multi: 0, lastKillW: -999, lowHp: 0 };
  }

  // ---------------- игра ----------------
  function sound(kind) {
    if (!S.sound && kind !== "click") return;
    var name = SOUNDS[kind];
    if (name) { try { Game.EmitSound(name); } catch (e) { logErr("sound", e); } }
  }

  function localPlayer() { return safe(function () { return Players.GetLocalPlayer(); }, -1); }

  function myHero() {
    var pid = localPlayer();
    if (pid < 0) return -1;
    var ent = safe(function () { return Players.GetPlayerHeroEntityIndex(pid); }, -1);
    return (ent > 0 && Entities.IsValidEntity(ent)) ? ent : -1;
  }

  function zoneOk(zone) {
    if (M.spectator) return false;
    var hero = myHero();
    if (hero < 0) return true;
    if (!Entities.IsAlive(hero)) return false;
    var p = Entities.GetAbsOrigin(hero);
    if (!p) return true;
    if (zone === "safelane") return inSafelane(p[0], p[1], M.team);
    if (zone === "own_jungle") return inOwnJungle(p[0], p[1], M.team);
    return true;
  }

  function timersActive() { return M.mapKind !== "custom" || S.allMaps; }

  function mapKindOf(name) {
    var n = String(name || "").toLowerCase();
    if (!n) return "dota";
    if (n.indexOf("hero_demo") >= 0 || n.indexOf("demo") >= 0) return "demo";
    if (/(^|[\/\\])dota(\.vpk)?$/.test(n) || n === "dota") return "dota";
    if (n.indexOf("dota") >= 0 && n.indexOf("addon") < 0) return "dota";
    return "custom";
  }

  function modeText() {
    if (safe(function () { return Game.IsInToolsMode(); }, false)) return "Workshop Tools";
    if (M.spectator) return "Зритель или повтор";
    if (M.mapKind === "demo") return "Демо героя";
    if (M.mapKind === "custom") return "Кастомная карта";
    if (M.players > 0 && M.bots > 0) return "Матч с ботами (" + M.bots + ")";
    return "Обычная карта Dota";
  }

  function updateMatch() {
    var st = safe(function () { return Game.GetState(); }, -1);
    var lp = localPlayer();
    var team = lp >= 0 ? safe(function () { return Players.GetTeam(lp); }, 0) : 0;
    var hero = myHero();
    var mi = safe(function () { return Game.GetMapInfo(); }, null);
    var map = mi ? (mi.map_display_name || mi.map_name || "") : "";
    var clock = (st === ST_PRE_GAME || st === ST_IN_PROGRESS)
      ? safe(function () { return Game.GetDOTATime(false, true); }, null) : null;

    var reason = null;
    if (M.state >= ST_PRE_GAME && M.state <= ST_POST_GAME && st >= 1 && st < ST_PRE_GAME) reason = "новое лобби";
    else if (M.lastClock !== null && clock !== null && clock < M.lastClock - 10) reason = "время пошло назад (новый матч или перемотка)";
    else if (M.hero > 0 && hero > 0 && hero !== M.hero && st >= ST_PRE_GAME) reason = "другой герой";
    else if (M.map && map && map !== M.map) reason = "другая карта";
    if (reason) resetMatch(reason);

    M.state = st;
    M.clock = clock;
    M.team = team;
    if (hero > 0) M.hero = hero;
    M.map = map || M.map;
    M.mapKind = mapKindOf(M.map);
    var spect = lp < 0 || safe(function () { return Players.IsSpectator(lp); }, false) || (team !== 2 && team !== 3);
    if (spect !== M.spectator) clearEnemies();   // сменилась сторона: старые записи врагов не годятся
    M.spectator = spect;
    M.paused = safe(function () { return Game.IsGamePaused(); }, false);
    if (clock !== null) M.lastClock = clock;

    var now = wall();
    if (now - M.playersAt > 2) {
      M.playersAt = now;
      var ids = safe(function () { return Game.GetAllPlayerIDs(); }, []) || [];
      var pl = 0, bots = 0;
      ids.forEach(function (pid) {
        var info = safe(function () { return Game.GetPlayerInfo(pid); }, null);
        if (!info || (info.player_team_id !== 2 && info.player_team_id !== 3)) return;
        pl++;
        if (!info.player_steamid || info.player_steamid === "0") bots++;
      });
      M.players = pl;
      M.bots = bots;
    }
  }

  function resetMatch(reason) {
    M.resets++;
    M.lastReset = reason;
    $.Msg("[DotaHelper] сброс состояния: " + reason);
    cards.forEach(function (c) { if (c.panel.IsValid()) c.panel.DeleteAsync(0); });
    cards = [];
    oneshots = {};
    roshanKilledAt = null;
    roshanManual = false;
    prevClock = null;
    bigShown = {};
    clearEnemies();
    H = newHeroState();
    M.lastClock = null;
    M.hero = -1;
    boundsTries = 0;
    boundsAt = -999;
  }

  function clearEnemies() {
    for (var k in E) if (E[k].mk && E[k].mk.box.IsValid()) E[k].mk.box.DeleteAsync(0);
    E = {};
  }

  // ---------------- тема ----------------
  // Тёмная тема в духе чит-меню: почти чёрные карточки, тонкие рамки, один акцентный цвет.
  var T = {
    bg: "#0b0d12", side: "#08090d", card: "#10131a", card2: "#161a23", line: "#1b2029", line2: "#262c38",
    text: "#e8ecf4", sub: "#8a93a6", dim: "#5b6375", off: "#2a303c", ink: "#0a0c10", red: "#ff5468", green: "#3ddc97"
  };
  var NOSHADOW = "#00000000 0px 0px 0px 0px";
  function acc() { return S.ui.accent; }
  function al(hex, a) { return String(hex).substr(0, 7) + hex2(clamp(a, 0, 1) * 255); }
  var paint = [];                    // перекраска постоянных элементов (акцент, прозрачность)
  var sink = paint;                  // куда новые элементы кладут свою функцию перекраски
  function repaint() { paint.forEach(function (f) { try { f(); } catch (e) { logErr("тема", e); } }); }

  // ---------------- примитивы ----------------
  function apply(p, style) { for (var k in style) p.style[k] = style[k]; return p; }
  function ss(p, k, v) {
    if (!p.dhs) p.dhs = {};
    if (p.dhs[k] !== v) { p.dhs[k] = v; p.style[k] = v; }
  }
  function txt(l, t) { if (l.text !== t) l.text = t; }
  function mk(type, parent, id, style) {
    var p = $.CreatePanel(type, parent, id || "");
    p.hittest = false;
    return apply(p, style || {});
  }
  function lbl(parent, text, style) { var l = mk("Label", parent, "", style); l.text = text; return l; }
  function on(p, ev, fn) { p.SetPanelEvent(ev, function () { try { fn(p); } catch (e) { logErr(ev, e); } }); }
  function clearKids(p) {
    if (has(p, "RemoveAndDeleteChildren")) p.RemoveAndDeleteChildren();
    else if (has(p, "Children")) p.Children().forEach(function (c) { c.DeleteAsync(0); });
  }
  function spacer(parent) { return mk("Panel", parent, "", { width: "fill-parent-flow(1.0)", height: "1px" }); }

  var hintCur = "";                  // подсказка строки, которую сейчас строим
  // Кнопка: подсветка при наведении, звук клика, подсказка внизу меню.
  // opt: hint (текст подсказки), nohover (без подсветки), silent (без звука), hover(b, over).
  function btn(parent, id, style, fn, opt) {
    opt = opt || {};
    var b = $.CreatePanel("Button", parent, id || "");
    b.hittest = true;
    apply(b, style || {});
    var tip = opt.hint !== undefined ? opt.hint : hintCur;
    on(b, "onmouseover", function () {
      if (!opt.nohover) b.style.brightness = "1.3";
      if (tip) setHint(tip);
      if (opt.hover) opt.hover(b, true);
    });
    on(b, "onmouseout", function () {
      if (!opt.nohover) b.style.brightness = "1";
      if (opt.hover) opt.hover(b, false);
    });
    if (fn) on(b, "onactivate", function () { if (!opt.silent) sound("click"); fn(b); });
    return b;
  }

  // стрелка из двух сторон рамки: без символов шрифта, рисуется везде
  function chevron(parent, dir, color, size) {
    var s = size || 6;
    return mk("Panel", parent, "", {
      width: s + "px", height: s + "px", borderTop: "2px solid " + color, borderRight: "2px solid " + color,
      verticalAlign: "center", transform: "rotateZ(" + ({ down: 135, up: -45, left: -135, right: 45 })[dir] + "deg)"
    });
  }
  function cross(parent, color) {
    [45, -45].forEach(function (a) {
      mk("Panel", parent, "", { width: "14px", height: "2px", borderRadius: "1px", backgroundColor: color,
        horizontalAlign: "center", verticalAlign: "center", transform: "rotateZ(" + a + "deg)" });
    });
  }

  // Кнопка-«пилюля». kind: accent | danger | ghost.
  function pill(parent, text, fn, kind, id, style) {
    kind = kind || "ghost";
    var b = btn(parent, id, apply({ height: "30px", padding: "0px 14px", borderRadius: "8px", marginRight: "8px",
      verticalAlign: "center" }, {}), fn);
    apply(b, style || {});
    var l = lbl(b, text, { fontSize: "13px", verticalAlign: "center", horizontalAlign: "center" });
    b.dhLabel = l;
    var f = function () {
      if (kind === "accent") {
        ss(b, "backgroundColor", acc()); ss(b, "border", "1px solid " + acc());
        ss(b, "boxShadow", al(acc(), 0.35) + " 0px 0px 12px 0px");
        ss(l, "color", T.ink); ss(l, "fontWeight", "bold");
      } else if (kind === "danger") {
        ss(b, "backgroundColor", al(T.red, 0.1)); ss(b, "border", "1px solid " + al(T.red, 0.4)); ss(l, "color", "#ff8b98");
      } else {
        ss(b, "backgroundColor", T.card2); ss(b, "border", "1px solid " + T.line2); ss(l, "color", T.text);
      }
    };
    f();
    sink.push(f);
    return b;
  }

  function findHud() {
    var p = ctx, top = ctx;
    while (p) {
      if (p.id === "Hud") return p;
      top = p;
      p = p.GetParent();
    }
    return top;
  }

  // ---------------- элементы на экране ----------------
  // Каждый элемент лежит во внешней панели с position (её двигаем мышью), внутри панель
  // с ui-scale (размер). Позиция хранится в долях экрана, поэтому переживает смену разрешения.
  var ELEMENTS = [
    { id: "timers", name: "Таймеры", w: 270, h: 260 },
    { id: "missing", name: "Пропавшие враги", w: 250, h: 170 },
    { id: "toasts", name: "Оповещения", w: 340, h: 70 },
    { id: "watermark", name: "Водяной знак", w: 330, h: 32 },
    { id: "center", name: "Отсчёт по центру", w: 600, h: 150 },
    { id: "gear", name: "Кнопка «Меню»", w: 130, h: 34 }
  ];
  var ELDEF = {};
  ELEMENTS.forEach(function (d) { ELDEF[d.id] = d; });

  function elShown(id) {
    if (id === "timers") return S.ui.timers;
    if (id === "missing") return S.enemies.list && !M.spectator;
    if (id === "toasts") return S.ui.toasts;
    if (id === "watermark") return S.ui.watermark;
    if (id === "gear") return S.ui.gear;
    return true;
  }

  function elOuter(id) {
    var o = mk("Panel", root, "DotaHelperEl_" + id, { width: "fit-children", height: "fit-children" });
    o.dhIn = mk("Panel", o, "", { width: "fit-children", height: "fit-children" });
    L.el[id] = o;
    return o.dhIn;
  }
  function elVis(id, v) {
    var o = L.el[id];
    o.dhVis = !!v;
    ss(o, "visibility", v ? "visible" : "collapse");
  }

  function rootSize() {
    var w = root ? root.actuallayoutwidth : 0, h = root ? root.actuallayoutheight : 0;
    if (!(w > 0) || !(h > 0)) {
      w = safe(function () { return Game.GetScreenWidth(); }, 1920) || 1920;
      h = safe(function () { return Game.GetScreenHeight(); }, 1080) || 1080;
    }
    return [w / G.sx, h / G.sy];
  }
  function sizeOf(p, w0, h0, k) {
    var w = p.actuallayoutwidth, h = p.actuallayoutheight;
    if (w > 0 && h > 0) return [w / G.sx, h / G.sy];
    return [w0 * k, h0 * k];
  }
  function elSize(id) { return sizeOf(L.el[id], ELDEF[id].w, ELDEF[id].h, (S.ui.size[id] || 100) / 100); }

  function defPos(id, rw, rh, w, h) {
    if (id === "timers") return [16, Math.round(rh * 0.27)];
    if (id === "gear") return [16, Math.max(0, Math.round(rh * 0.27) - h - 10)];
    if (id === "missing") {
      var t = L.el.timers;
      if (S.ui.timers && t && t.dhXY && t.dhWH) return [t.dhXY[0], t.dhXY[1] + t.dhWH[1] + 10];
      return [16, Math.round(rh * 0.27)];
    }
    if (id === "toasts") return [rw - w - 24, Math.round(rh * 0.15)];
    if (id === "watermark") return [rw - w - 16, 60];
    return [(rw - w) / 2, Math.round(rh * 0.2)];
  }

  function fitXY(x, y, sz, rs) {
    return [clamp(x, 0, Math.max(0, rs[0] - sz[0])), clamp(y, 0, Math.max(0, rs[1] - sz[1]))];
  }
  function placeEl(id) {
    var p = L.el[id];
    if (!p) return null;
    var rs = rootSize(), sz = elSize(id), sp = S.ui.pos[id];
    var xy = sp && sp.length === 2 ? [sp[0] * rs[0], sp[1] * rs[1]] : defPos(id, rs[0], rs[1], sz[0], sz[1]);
    xy = fitXY(xy[0], xy[1], sz, rs);
    ss(p, "position", xy[0].toFixed(1) + "px " + xy[1].toFixed(1) + "px 0px");
    p.dhXY = xy;
    p.dhWH = sz;
    return xy;
  }
  function placeAll() { if (root) ELEMENTS.forEach(function (d) { placeEl(d.id); }); }

  // ---------------- построение ----------------
  function build() {
    hud = findHud();
    var old = hud.FindChildTraverse("DotaHelperRoot");
    if (old) old.DeleteAsync(0);
    paint = [];
    sink = paint;
    L.el = {};

    root = mk("Panel", hud, "DotaHelperRoot", { width: "100%", height: "100%", zIndex: "50" });
    root.hittestchildren = true;

    // края экрана: вспышки и красная пульсация при малом HP
    var defs = [
      { verticalAlign: "top", width: "100%", height: "120px", dir: "0% 0%, 0% 100%" },
      { verticalAlign: "bottom", width: "100%", height: "120px", dir: "0% 100%, 0% 0%" },
      { horizontalAlign: "left", width: "120px", height: "100%", dir: "0% 0%, 100% 0%" },
      { horizontalAlign: "right", width: "120px", height: "100%", dir: "100% 0%, 0% 0%" }
    ];
    L.edges = defs.map(function (d) {
      var e = mk("Panel", root, "", { width: d.width, height: d.height, opacity: "0" });
      if (d.verticalAlign) e.style.verticalAlign = d.verticalAlign;
      if (d.horizontalAlign) e.style.horizontalAlign = d.horizontalAlign;
      e.dhDir = d.dir;
      return e;
    });

    L.mm = mk("Panel", root, "DotaHelperMinimap", { width: "10px", height: "10px" });
    L.mm.hittestchildren = false;

    // затемнение в режиме расположения: под окнами, ловит клики мимо окон
    L.editDim = btn(root, "DotaHelperEditDim", { width: "100%", height: "100%", backgroundColor: "#04060a99", visibility: "collapse" },
      function () { if (drag && drag.kind === "el") endDrag(); }, { nohover: true, silent: true, hint: "" });

    buildCenter();
    buildTimersWin();
    buildMissingWin();
    buildWatermark();
    buildToasts();
    buildGear();
    buildEdit();
    buildMenu();

    L.pop = mk("Panel", root, "DotaHelperPopup", { width: "100%", height: "100%", visibility: "collapse" });
    L.fx = mk("Panel", root, "DotaHelperFx", { width: "100%", height: "100%" });
    L.fx.hittestchildren = false;

    updateGeometry();
    applyLayout();
  }

  // рамка окна: заголовок с точкой акцента, справа короткое значение
  function frame(parent, id, width, title, headId, headFn) {
    var f = mk("Panel", parent, id, { width: width + "px", flowChildren: "down", borderRadius: "10px",
      border: "1px solid " + T.line2, boxShadow: "#000000a8 0px 8px 24px 0px" });
    var hs = { width: "100%", height: "32px", flowChildren: "right", padding: "0px 12px", borderBottom: "1px solid " + T.line,
      backgroundColor: "#ffffff06" };
    var head = headFn ? btn(f, headId, hs, headFn, { hint: "" }) : mk("Panel", f, headId || "", hs);
    var d = mk("Panel", head, "", { width: "6px", height: "6px", borderRadius: "3px", verticalAlign: "center" });
    var t = lbl(head, title, { fontSize: "11px", fontWeight: "bold", color: T.sub, letterSpacing: "1.5px", verticalAlign: "center", marginLeft: "9px" });
    spacer(head);
    var r = lbl(head, "", { fontSize: "12px", fontWeight: "bold", color: T.text, verticalAlign: "center" });
    paint.push(function () {
      ss(d, "backgroundColor", acc());
      ss(d, "boxShadow", acc() + " 0px 0px 7px 1px");
      ss(f, "backgroundColor", al(T.bg, S.ui.winOpacity / 100));
    });
    return { f: f, head: head, title: t, right: r };
  }

  function buildTimersWin() {
    var w = frame(elOuter("timers"), "DotaHelperPanel", 270, "ТАЙМЕРЫ", "DotaHelperPanelHead", toggleMenu);
    L.tw = w;
    var list = mk("Panel", w.f, "", { width: "100%", flowChildren: "down", padding: "4px 0px 2px 0px" });
    L.rows = [];
    for (var i = 0; i < 10; i++) {
      var row = mk("Panel", list, "", { width: "100%", height: "31px", padding: "0px 12px" });
      var dot = mk("Panel", row, "", { width: "7px", height: "7px", borderRadius: "4px", verticalAlign: "center", marginTop: "-3px" });
      var name = lbl(row, "", { fontSize: "13px", color: T.text, marginLeft: "17px", verticalAlign: "center", marginTop: "-3px" });
      var time = lbl(row, "", { fontSize: "14px", fontWeight: "bold", horizontalAlign: "right", verticalAlign: "center", marginTop: "-3px" });
      var track = mk("Panel", row, "", { width: "100%", height: "2px", verticalAlign: "bottom", marginBottom: "3px", backgroundColor: T.off, borderRadius: "1px" });
      var fill = mk("Panel", row, "", { width: "0%", height: "2px", verticalAlign: "bottom", marginBottom: "3px", borderRadius: "1px" });
      L.rows.push({ row: row, dot: dot, name: name, time: time, track: track, fill: fill });
    }
    L.empty = lbl(list, "", { fontSize: "12px", color: T.dim, margin: "6px 12px 8px 12px" });
    var foot = mk("Panel", w.f, "", { width: "100%", flowChildren: "down", padding: "7px 12px 10px 12px", borderTop: "1px solid " + T.line });
    L.lh = lbl(foot, "", { fontSize: "12px", color: T.text });
    L.info = lbl(foot, "", { fontSize: "11px", color: T.dim, marginTop: "2px" });
    L.roshanBtn = btn(foot, "DotaHelperRoshanBtn", { marginTop: "8px", height: "26px", padding: "0px 10px", borderRadius: "7px",
      flowChildren: "right", backgroundColor: al(T.red, 0.1), border: "1px solid " + al(T.red, 0.35) },
      function () { roshanKilled(M.clock, true); }, { hint: "" });
    mk("Panel", L.roshanBtn, "", { width: "6px", height: "6px", borderRadius: "3px", backgroundColor: T.red, verticalAlign: "center",
      boxShadow: T.red + " 0px 0px 6px 0px" });
    lbl(L.roshanBtn, "Рошан убит", { fontSize: "12px", color: "#ff8b98", verticalAlign: "center", marginLeft: "8px" });
  }

  function buildMissingWin() {
    var w = frame(elOuter("missing"), "DotaHelperMissing", 250, "ПРОПАЛИ ИЗ ВИДА");
    L.mw = w;
    var list = mk("Panel", w.f, "", { width: "100%", flowChildren: "down", padding: "4px 0px 6px 0px" });
    L.miss = [];
    for (var j = 0; j < 5; j++) {
      var r = mk("Panel", list, "", { width: "100%", height: "38px", padding: "0px 12px" });
      var img = mk("Image", r, "", { width: "28px", height: "28px", verticalAlign: "center", borderRadius: "7px",
        saturation: "0.15", brightness: "0.8", border: "1px solid " + T.line2, backgroundColor: T.card2 });
      scaleImg(img);
      var n = lbl(r, "", { fontSize: "13px", fontWeight: "bold", color: T.text, marginLeft: "38px", marginTop: "3px" });
      var z = lbl(r, "", { fontSize: "11px", color: T.sub, marginLeft: "38px", marginTop: "19px" });
      var t = lbl(r, "", { fontSize: "14px", fontWeight: "bold", horizontalAlign: "right", verticalAlign: "center" });
      L.miss.push({ row: r, img: img, name: n, zone: z, time: t });
    }
  }
  function scaleImg(img) { safe(function () { img.SetScaling("stretch-to-fit-preserve-aspect"); }); }

  function buildWatermark() {
    var w = mk("Panel", elOuter("watermark"), "DotaHelperWatermark", { height: "32px", flowChildren: "right", padding: "0px 12px",
      borderRadius: "9px", border: "1px solid " + T.line2, boxShadow: "#000000a0 0px 6px 18px 0px" });
    var mark = mk("Panel", w, "", { width: "14px", height: "14px", borderRadius: "4px", verticalAlign: "center" });
    lbl(w, "DOTA", { fontSize: "13px", fontWeight: "bold", color: T.text, letterSpacing: "1px", verticalAlign: "center", marginLeft: "9px" });
    var h = lbl(w, "HELPER", { fontSize: "13px", fontWeight: "bold", letterSpacing: "1px", verticalAlign: "center", marginLeft: "4px" });
    function sep() { mk("Panel", w, "", { width: "1px", height: "14px", backgroundColor: T.line2, verticalAlign: "center", marginLeft: "11px", marginRight: "11px" }); }
    sep();
    L.wmClock = lbl(w, "", { fontSize: "13px", fontWeight: "bold", color: T.text, verticalAlign: "center" });
    sep();
    L.wmDay = mk("Panel", w, "", { width: "8px", height: "8px", borderRadius: "4px", verticalAlign: "center" });
    L.wmDayT = lbl(w, "", { fontSize: "12px", color: T.sub, verticalAlign: "center", marginLeft: "6px" });
    L.wmSep = mk("Panel", w, "", { width: "1px", height: "14px", backgroundColor: T.line2, verticalAlign: "center", marginLeft: "11px", marginRight: "11px" });
    L.wmKda = lbl(w, "", { fontSize: "12px", color: T.sub, verticalAlign: "center" });
    L.wmPause = lbl(w, "ПАУЗА", { fontSize: "11px", fontWeight: "bold", color: T.red, verticalAlign: "center", marginLeft: "10px", visibility: "collapse" });
    paint.push(function () {
      ss(mark, "backgroundColor", acc());
      ss(mark, "boxShadow", acc() + " 0px 0px 9px 1px");
      ss(h, "color", acc());
      ss(w, "backgroundColor", al(T.bg, S.ui.winOpacity / 100));
    });
  }

  function buildToasts() {
    L.cards = mk("Panel", elOuter("toasts"), "DotaHelperCards", { width: "340px", flowChildren: "down" });
    L.cards.hittestchildren = false;
    var demo = makeToast(L.cards, { title: "Пример оповещения", sub: "руна появится через 10 секунд", color: "#f5c542", deadline: 1 });
    demo.count.text = "10 с";
    demo.bar.style.width = "60%";
    L.toastDemo = demo.panel;
    L.toastDemo.style.visibility = "collapse";
  }

  function buildCenter() {
    var c = mk("Panel", elOuter("center"), "", { width: "600px", flowChildren: "down" });
    L.center = mk("Label", c, "DotaHelperCenter", { width: "100%", textAlign: "center", fontSize: "110px", fontWeight: "black",
      color: "#ffffff", opacity: "0" });
    L.centerCap = lbl(c, "", { width: "100%", textAlign: "center", fontSize: "15px", fontWeight: "bold", letterSpacing: "4px",
      color: "#ffffffdd", opacity: "0", marginTop: "-6px", textShadow: "0px 0px 6px 2.0 #000000" });
  }

  // Кнопка «Меню»: всегда на экране (если не выключена), открывает и закрывает меню.
  function buildGear() {
    L.gear = btn(elOuter("gear"), "DotaHelperGear", { height: "34px", flowChildren: "right", borderRadius: "10px",
      padding: "0px 7px 0px 6px", boxShadow: "#000000a0 0px 6px 18px 0px" }, toggleMenu, { hint: "" });
    var m = mk("Panel", L.gear, "", { width: "22px", height: "22px", borderRadius: "6px", verticalAlign: "center", marginRight: "8px" });
    lbl(m, "DH", { fontSize: "10px", fontWeight: "black", color: T.ink, horizontalAlign: "center", verticalAlign: "center" });
    lbl(L.gear, "МЕНЮ", { fontSize: "13px", fontWeight: "bold", letterSpacing: "1px", color: T.text, verticalAlign: "center",
      marginRight: "8px" });
    L.gearKey = lbl(L.gear, "", { fontSize: "11px", fontWeight: "bold", color: T.sub, verticalAlign: "center",
      padding: "2px 6px 2px 6px", borderRadius: "5px", border: "1px solid " + T.line2, backgroundColor: T.card2 });
    paint.push(function () {
      ss(L.gear, "backgroundColor", al(T.bg, S.ui.winOpacity / 100));
      ss(L.gear, "border", "1px solid " + al(acc(), 0.55));
      ss(m, "backgroundColor", acc());
      ss(m, "boxShadow", acc() + " 0px 0px 8px 0px");
      txt(L.gearKey, keyName(S.menuKey));
    });
  }

  function applyLayout() {
    if (!root) return;
    repaint();
    ELEMENTS.forEach(function (d) { ss(L.el[d.id].dhIn, "uiScale", (S.ui.size[d.id] || 100) + "%"); });
    placeAll();
    if (menu.win) { ss(menu.inner, "uiScale", S.ui.menuScale + "%"); paintMenu(); placeMenu(); }
    if (menu.foot) txt(menu.foot, footText());
    paintEdit();
  }

  function keyName(k) { for (var i = 0; i < KEYS.length; i++) if (KEYS[i][0] === k) return KEYS[i][1]; return k; }

  // ---------------- оповещения (карточки) ----------------
  function makeToast(parent, o) {
    var c = mk("Panel", parent, "", { width: "100%", marginBottom: "8px", backgroundColor: al(T.bg, 0.95),
      border: "1px solid " + al(o.color, 0.25), borderRadius: "10px", boxShadow: "#000000b0 0px 6px 20px 0px" });
    var body = mk("Panel", c, "", { width: "100%", flowChildren: "right", padding: "10px 12px 12px 12px" });
    var ic = mk("Panel", body, "", { width: "34px", height: "34px", borderRadius: "10px", verticalAlign: "center",
      backgroundColor: al(o.color, 0.13), border: "1px solid " + al(o.color, 0.35) });
    mk("Panel", ic, "", { width: "10px", height: "10px", borderRadius: "5px", backgroundColor: o.color,
      horizontalAlign: "center", verticalAlign: "center", boxShadow: o.color + " 0px 0px 10px 2px" });
    var tx = mk("Panel", body, "", { width: "fill-parent-flow(1.0)", flowChildren: "down", marginLeft: "12px", verticalAlign: "center" });
    lbl(tx, o.title, { fontSize: "15px", fontWeight: "bold", color: T.text, width: "100%", textOverflow: "ellipsis", whiteSpace: "nowrap" });
    if (o.sub) lbl(tx, o.sub, { fontSize: "12px", color: T.sub, marginTop: "1px", width: "100%" });
    var count = mk("Label", body, "", { fontSize: "14px", fontWeight: "bold", color: o.color, verticalAlign: "center",
      marginLeft: "8px", padding: "3px 9px", borderRadius: "8px", backgroundColor: al(o.color, 0.14),
      visibility: o.deadline !== null && o.deadline !== undefined ? "visible" : "collapse" });
    mk("Panel", c, "", { width: "100%", height: "2px", verticalAlign: "bottom", backgroundColor: "#ffffff0a" });
    var bar = mk("Panel", c, "", { width: "100%", height: "2px", verticalAlign: "bottom", backgroundColor: o.color,
      boxShadow: o.color + " 0px 0px 6px 0px" });
    return { panel: c, count: count, bar: bar };
  }

  function toastsOnRight() {
    var o = L.el.toasts;
    if (!o || !o.dhXY) return true;
    return o.dhXY[0] + (o.dhWH ? o.dhWH[0] / 2 : 170) > rootSize()[0] / 2;
  }

  function addCard(o) {
    // o: {key,title,sub,color,deadline|null,lead,hold,sound,flash,big,bigText}
    for (var i = 0; i < cards.length; i++) if (cards[i].key === o.key) return;
    var off = toastsOnRight() ? "translateX(380px)" : "translateX(-380px)";
    var t = makeToast(L.cards, o);
    var c = t.panel;
    apply(c, { transform: off, opacity: "0", transitionProperty: "transform, opacity", transitionDuration: "0.28s",
      transitionTimingFunction: "ease-out" });
    o.panel = c; o.count = t.count; o.bar = t.bar; o.created = wall(); o.leaving = false; o.off = off;
    if (o.lead === undefined) o.lead = 0;
    if (o.hold === undefined) o.hold = 3;
    cards.push(o);
    trimCards();
    $.Schedule(0.02, function () { if (c.IsValid() && !o.leaving) { c.style.transform = "translateX(0px)"; c.style.opacity = "1"; } });
    if (o.sound) sound(o.sound);
  }

  function leave(c) {
    if (c.leaving) return;
    c.leaving = true;
    if (!c.panel.IsValid()) return;
    c.panel.style.transform = c.off;
    c.panel.style.opacity = "0";
    c.panel.DeleteAsync(0.3);
  }

  // не больше S.ui.toastMax карточек: первыми уходят простые сообщения без отсчёта
  function trimCards() {
    var live = cards.filter(function (c) { return !c.leaving; });
    var extra = live.length - S.ui.toastMax;
    for (var i = 0; i < live.length && extra > 0; i++) if (live[i].deadline === null) { leave(live[i]); extra--; }
    for (i = 0; i < live.length && extra > 0; i++) if (!live[i].leaving) { leave(live[i]); extra--; }
  }

  function note(key, title, sub, color, hold, snd) {
    addCard({ key: key, title: title, sub: sub, color: color, deadline: null, lead: 0, hold: hold || 3, sound: snd === undefined ? "soft" : snd });
  }

  function updateCards(clock) {
    var now = wall();
    var blink = 0.5 + 0.5 * Math.sin(now * 10);
    for (var i = cards.length - 1; i >= 0; i--) {
      var c = cards[i];
      if (c.leaving || !c.panel.IsValid()) { cards.splice(i, 1); continue; }
      var frac, done;
      if (c.deadline !== null && clock !== null) {
        var rem = c.deadline - clock;
        if (rem <= 0) {
          if (!c.now) {
            c.now = true;
            c.count.text = "СЕЙЧАС";
            ss(c.count, "backgroundColor", c.color);
            ss(c.count, "color", T.ink);
            if (c.flash && S.fx.edgeFlash) flash(c.color, 0.9, 1);
            if (c.big && S.fx.bigCountdown) centerFx(c.bigText || "СЕЙЧАС", c.color, 1.2, 96, c.title);
            if (c.sound) sound("now");
          }
          ss(c.panel, "border", "1px solid " + al(c.color, 0.35 + 0.55 * blink));
          ss(c.panel, "boxShadow", al(c.color, 0.2 + 0.35 * blink) + " 0px 0px 18px 0px");
          frac = 0;
        } else {
          txt(c.count, rem < 60 ? Math.ceil(rem) + " с" : fmt(rem));
          ss(c.count, "color", rem <= 5 ? mixHex(c.color, "#ffffff", blink) : c.color);
          frac = c.lead > 0 ? Math.min(1, rem / c.lead) : 0;
        }
        done = clock > c.deadline + c.hold;
      } else {
        frac = Math.max(0, 1 - (now - c.created) / c.hold);
        done = now - c.created > c.hold;
      }
      ss(c.bar, "width", (frac * 100).toFixed(1) + "%");
      if (done) { leave(c); cards.splice(i, 1); }
    }
  }

  // ---------------- Рошан, Торментор ----------------
  function roshanKilled(t, manual) {
    if (t === null || t === undefined || !S.roshan.on) return;
    // Рошан ещё точно мёртв: повторная отметка не нужна. Исключение: событие от игры
    // заменяет ручную отметку (она могла быть неточной).
    if (roshanKilledAt !== null && t - roshanKilledAt < S.roshan.min && (manual || !roshanManual)) {
      if (manual) note("roshan_dup@" + Math.round(t), "Рошан уже отмечен", "убит в " + fmt(roshanKilledAt), "#9e9e9e", 2, "");
      return;
    }
    roshanKilledAt = t;
    roshanManual = !!manual;
    var lo = t + S.roshan.min, hi = t + S.roshan.max;
    oneshots.roshan_min = { id: "roshan_min", label: "Рошан может ожить", at: [lo], lead: 60, period: S.roshan.min, color: "#ef5350", sound: "roshan", flash: true, sub: "окно " + fmt(lo) + " – " + fmt(hi) };
    oneshots.roshan_max = { id: "roshan_max", label: "Рошан точно жив", at: [hi], lead: 0.01, color: "#ef5350", sound: "roshan", panel: false };
    oneshots.aegis = { id: "aegis", label: "Аегис исчезнет", at: [t + S.roshan.aegis], lead: 30, period: S.roshan.aegis, color: "#ffd54f", sound: "soft" };
    note("roshan@" + Math.round(t), "Рошан убит" + (manual ? " (вручную)" : ""), "возрождение " + fmt(lo) + " – " + fmt(hi), "#ef5350", 6, "roshan");
  }

  function roshanReset() {
    roshanKilledAt = null;
    delete oneshots.roshan_min; delete oneshots.roshan_max; delete oneshots.aegis;
  }

  function tormentorKilled(t) {
    if (t === null || t === undefined) return;
    var back = t + S.roshan.tormentor;
    var key = "tormentor_back_" + Math.round(t);
    oneshots[key] = { id: key, label: "Торментор возродится", at: [back], lead: 30, period: S.roshan.tormentor, color: "#7986cb", sound: "soft" };
    note("tormentor@" + Math.round(t), "Торментор убит", "вернётся в " + fmt(back), "#7986cb", 5);
  }

  // ---------------- таймеры ----------------
  function timerRules() {
    var out = [];
    if (timersActive()) {
      DH_TIMER_DEFS.forEach(function (d) {
        var t = S.timers[d.id];
        if (!t || !t.on) return;
        var r = { id: d.id, label: d.label, color: d.color, kind: d.kind, zone: d.zone, panel: d.panel,
          lead: t.lead, sound: t.sound ? d.kind : "", flash: d.kind === "rune", big: d.kind === "rune" };
        if (t.interval > 0) { r.start = t.start; r.interval = t.interval; if (t.until) r.until = t.until; }
        else r.at = [t.start];
        if (d.id === "daynight") r.subFn = function (at) { return Math.round(at / 300) % 2 === 1 ? "наступает ночь" : "наступает день"; };
        out.push(r);
      });
    }
    for (var k in oneshots) out.push(oneshots[k]);
    return out;
  }

  function tickTimers(clock) {
    var prev = prevClock;
    prevClock = clock;
    if (prev === null || clock < prev || clock - prev > MAX_STEP) return;
    timerRules().forEach(function (r) {
      if (r.zone && !zoneOk(r.zone)) return;
      var lead = r.lead || 0;
      occurrencesBetween(r, prev + lead, clock + lead).forEach(function (t) {
        addCard({ key: r.id + "@" + t, title: r.label, sub: r.subFn ? r.subFn(t) : (r.sub || ("в " + fmt(t))),
          color: r.color, deadline: t, lead: lead, hold: 3, sound: r.sound, flash: !!r.flash, big: !!r.big,
          bigText: r.kind === "rune" ? "РУНА!" : "" });
      });
      if (r.big && S.fx.bigCountdown) {
        occurrencesBetween(r, clock, clock + 3).forEach(function (t) {
          var n = Math.ceil(t - clock), key = r.id + "@" + t;
          if (n >= 1 && n <= 3 && bigShown[key] !== n) { bigShown[key] = n; centerFx(String(n), r.color, 0.9, 120, r.label); }
        });
      }
    });
  }

  // ---------------- свой герой ----------------
  function checkHero(clock) {
    var lp = localPlayer();
    var k = safe(function () { return Players.GetKills(lp); }, null);
    var d = safe(function () { return Players.GetDeaths(lp); }, null);
    var lv = safe(function () { return Players.GetLevel(lp); }, null);
    if (H.kills !== null && k !== null && k > H.kills) onKill(k - H.kills);
    if (H.deaths !== null && d !== null && d > H.deaths) onDeath(clock, lp);
    if (H.level !== null && lv !== null && lv > H.level) onLevel(lv);
    H.kills = k; H.deaths = d; H.level = lv;

    var hero = myHero();
    H.lowHp = 0;
    if (hero < 0 || !Entities.IsAlive(hero)) return;
    var hp = safe(function () { return Entities.GetHealthPercent(hero); }, 100);
    if (S.hero.lowHp > 0 && hp > 0 && hp <= S.hero.lowHp) H.lowHp = hp;
    checkUlt(hero, clock);
    checkItems(hero, clock);
    checkTp(hero, clock);
    checkSkillPoints(hero, clock);
  }

  function onKill(n) {
    var now = wall();
    H.multi = (now - H.lastKillW < 18) ? H.multi + n : n;
    H.lastKillW = now;
    if (!S.fx.killFx) return;
    flash("#ffca28", 1.1, 1);
    centerFx(MULTI[clamp(H.multi, 1, MULTI.length) - 1], "#ffca28", 1.4, 72, H.multi > 1 ? "серия убийств" : "");
  }

  function onDeath(clock, lp) {
    if (S.fx.deathFx) flash("#607d8b", 1.4, 0.9);
    if (!S.hero.death) return;
    var bb = safe(function () { return Players.CanPlayerBuyback(lp); }, null);
    var resp = safe(function () { return Players.GetRespawnSeconds(lp); }, 0);
    var sub = (resp > 0 ? "возрождение через " + Math.ceil(resp) + " с · " : "") +
      (bb === null ? "" : (bb ? "байбек доступен" : "байбека нет"));
    note("death@" + Math.round(clock), "Ты погиб", sub, bb ? "#ffd54f" : "#90a4ae", 5, "soft");
  }

  function onLevel(lv) {
    if (!S.fx.levelFx) return;
    flash("#40c4ff", 0.8, 0.7);
    centerFx("УРОВЕНЬ " + lv, "#40c4ff", 1.2, 64);
  }

  function checkUlt(hero, clock) {
    if (!S.hero.ult) return;
    for (var i = 0; i < 8; i++) {
      var ab = Entities.GetAbility(hero, i);
      if (ab < 0 || Abilities.GetAbilityType(ab) !== ULTIMATE || Abilities.GetLevel(ab) <= 0) continue;
      var onCd = !Abilities.IsCooldownReady(ab);
      if (H.ult[ab] && !onCd) note("ult@" + Math.round(clock), "Ульта готова", "", "#ffca28", 3);
      H.ult[ab] = onCd;
    }
  }

  function itemName(name) {
    var loc = safe(function () { return $.Localize("#DOTA_Tooltip_ability_" + name); }, "");
    if (!loc || loc.charAt(0) === "#") loc = String(name).replace(/^item_/, "").replace(/_/g, " ");
    return loc;
  }

  function checkItems(hero, clock) {
    if (!S.hero.items && !S.hero.midas) return;
    [0, 1, 2, 3, 4, 5, NEUTRAL_SLOT].forEach(function (slot) {
      var it = safe(function () { return Entities.GetItemInSlot(hero, slot); }, -1);
      if (it === undefined || it === null || it < 0) return;
      var name = Abilities.GetAbilityName(it);
      var rem = safe(function () { return Abilities.GetCooldownTimeRemaining(it); }, 0);
      var rec = H.items[it] || (H.items[it] = { name: name, wasCd: false, full: 0, readySince: null, warned: -999 });
      if (rem > 0) {
        rec.full = rec.wasCd ? Math.max(rec.full, rem) : rem;
        rec.wasCd = true;
        rec.readySince = null;
        return;
      }
      if (rec.wasCd && S.hero.items && rec.full >= S.hero.itemMinCd) {
        note("item" + it + "@" + Math.round(clock), "Готов: " + itemName(name), "откат " + Math.round(rec.full) + " с", "#26c6da", 3);
      }
      rec.wasCd = false;
      rec.full = 0;
      if (rec.readySince === null) rec.readySince = clock;
      if (S.hero.midas && name === "item_hand_of_midas" && clock - rec.readySince >= 20 && clock - rec.warned >= 30) {
        rec.warned = clock;
        note("midas@" + Math.round(clock), "Мидас простаивает", "используй на крипа", "#ffd740", 4);
      }
    });
  }

  function hasTravelBoots(hero) {
    for (var s = 0; s < 6; s++) {
      var it = safe(function () { return Entities.GetItemInSlot(hero, s); }, -1);
      if (it >= 0 && String(Abilities.GetAbilityName(it)).indexOf("item_travel_boots") === 0) return true;
    }
    return false;
  }

  function checkTp(hero, clock) {
    if (!S.hero.tp || clock < 90) { H.tpMissingSince = null; return; }
    var tp = safe(function () { return Entities.GetItemInSlot(hero, TP_SLOT); }, -1);
    var ok = tp >= 0;
    if (ok && typeof Items !== "undefined" && has(Items, "GetCurrentCharges")) ok = safe(function () { return Items.GetCurrentCharges(tp); }, 1) > 0;
    if (!ok) ok = hasTravelBoots(hero);
    if (ok) { H.tpMissingSince = null; return; }
    if (H.tpMissingSince === null) H.tpMissingSince = clock;
    if (clock - H.tpMissingSince >= 5 && clock - H.tpWarnAt >= S.hero.tpEvery) {
      H.tpWarnAt = clock;
      note("tp@" + Math.round(clock), "Нет телепорта", "купи свиток ТП", "#ff7043", 4);
    }
  }

  function checkSkillPoints(hero, clock) {
    var pts = safe(function () { return Entities.GetAbilityPoints(hero); }, 0);
    if (!S.hero.skillPoints || pts <= 0) { H.spSince = null; return; }
    if (H.spSince === null) H.spSince = clock;
    if (clock - H.spSince >= 12 && clock - H.spWarnAt >= 40) {
      H.spWarnAt = clock;
      note("sp@" + Math.round(clock), "Очко навыка не вложено", "свободных очков: " + pts, "#ab47bc", 4);
    }
  }

  // ---------------- враги: последнее место ----------------
  // Только то, что ты видел. Запись обновляется, когда данные героя меняются (значит, игра
  // их прислала) и точка лежит в радиусе обзора союзников. Как только данные замирают,
  // а герой «идёт», значит, он ушёл в туман: показываем серую иконку и секундомер.
  function visionSources() {
    var now = wall();
    if (now - vis.at < 0.5) return vis.src;
    var src = [];
    function add(e) {
      if (!Entities.IsValidEntity(e) || Entities.IsEnemy(e) || !Entities.IsAlive(e)) return;
      var p = Entities.GetAbsOrigin(e);
      var r = safe(function () { return Entities.GetCurrentVisionRange(e); }, 0);
      if (p && r > 0) src.push([p[0], p[1], r]);
    }
    [safe(function () { return Entities.GetAllHeroEntities(); }, []),
     safe(function () { return Entities.GetAllBuildingEntities(); }, []),
     safe(function () { return Entities.GetAllCreatureEntities(); }, [])].forEach(function (list) {
      (list || []).forEach(function (e) { try { add(e); } catch (err) { /* юнит исчез */ } });
    });
    vis = { at: now, src: src };
    return src;
  }

  function inAllyVision(p, factor) {
    var src = visionSources();
    for (var i = 0; i < src.length; i++) {
      var dx = p[0] - src[i][0], dy = p[1] - src[i][1], r = src[i][2] * factor + 100;
      if (dx * dx + dy * dy <= r * r) return true;
    }
    return false;
  }

  function heroDisplayName(unit) {
    var loc = safe(function () { return $.Localize("#" + unit); }, "");
    if (!loc || loc.charAt(0) === "#") loc = String(unit).replace("npc_dota_hero_", "").replace(/_/g, " ");
    return loc;
  }

  function heroIcon(unit) {
    var icon = "file://{images}/heroes/icons/" + unit + ".png";
    var ok = safe(function () { return $.BImageFileExists(icon); }, true);
    return ok ? icon : "file://{images}/heroes/" + unit + ".png";
  }

  function trackEnemies(clock) {
    var now = wall();
    var list = safe(function () { return Entities.GetAllHeroEntities(); }, []) || [];
    var present = {};
    list.forEach(function (e) {
      try {
        if (!Entities.IsValidEntity(e) || !Entities.IsEnemy(e) || !Entities.IsRealHero(e) || Entities.IsIllusion(e)) return;
        present[e] = true;
        var r = E[e];
        if (!r) {
          var unit = Entities.GetUnitName(e);
          r = E[e] = { ent: e, unit: unit, name: heroDisplayName(unit), icon: heroIcon(unit), pos: null, hp: null, mp: null,
            changedW: now, seen: false, dead: false, lastSeenClock: null, lastSeenPos: null, zone: "", mia: false, why: "" };
        }
        sampleEnemy(r, e, now, clock);
      } catch (err) { logErr("враг", err); }
    });
    for (var k in E) {
      if (!present[k]) { E[k].seen = false; E[k].why = "нет в списке"; }
      checkMia(E[k], clock);
    }
  }

  function sampleEnemy(r, e, now, clock) {
    var pid = safe(function () { return Entities.GetPlayerOwnerID(e); }, -1);
    var respawn = pid >= 0 ? safe(function () { return Players.GetRespawnSeconds(pid); }, 0) : 0;
    if (!Entities.IsAlive(e) || respawn > 0) {
      r.dead = true; r.seen = false; r.lastSeenClock = null; r.why = "мёртв";
      return;
    }
    if (r.dead) { r.dead = false; r.lastSeenClock = null; r.pos = null; }
    var p = Entities.GetAbsOrigin(e);
    if (!p) { r.seen = false; r.why = "нет координат"; return; }
    var hp = Entities.GetHealth(e), mp = Entities.GetMana(e);
    var first = r.pos === null;
    // сравниваем с точкой последнего изменения: так заметно и медленное смещение
    var moved = !first && (Math.abs(p[0] - r.pos[0]) + Math.abs(p[1] - r.pos[1]) > 2);
    var changed = moved || (!first && (hp !== r.hp || mp !== r.mp));
    if (first || changed) {
      r.changedW = now;
      r.pos = [p[0], p[1], p[2]]; r.hp = hp; r.mp = mp;
    }
    var frozen = now - r.changedW;
    var seen;
    if (first) { seen = false; r.why = "первая запись"; }
    else if (changed) { seen = inAllyVision(p, 1.2); r.why = seen ? "данные обновляются" : "вне обзора союзников"; }
    else if (frozen < 0.35) { seen = r.seen; }
    else if (safe(function () { return Entities.IsMoving(e); }, false)) { seen = false; r.why = "данные замерли"; }
    else { seen = inAllyVision(p, 0.9); r.why = seen ? "стоит в обзоре" : "стоит вне обзора"; }
    r.seen = seen;
    if (seen) {
      r.lastSeenClock = clock;
      r.lastSeenPos = [p[0], p[1]];
      r.zone = zoneOf(p[0], p[1]);
      r.mia = false;
    }
  }

  function checkMia(r, clock) {
    if (!S.enemies.mia || r.seen || r.dead || r.lastSeenClock === null || r.mia) return;
    var ago = clock - r.lastSeenClock;
    if (ago >= S.enemies.miaSec && isLane(r.zone)) {
      r.mia = true;
      note("mia_" + r.ent + "@" + Math.round(r.lastSeenClock), "Нет на карте: " + r.name,
        "последний раз: " + (ZONE_RU[r.zone] || r.zone) + ", " + fmtAgo(ago) + " назад", "#ff8a65", 4, "soft");
    }
  }

  // ---------------- миникарта ----------------
  function updateGeometry() {
    var pos = safe(function () { return root.GetPositionWithinWindow(); }, null);
    G.ox = pos && isFinite(pos.x) ? pos.x : 0;
    G.oy = pos && isFinite(pos.y) ? pos.y : 0;
    var h = safe(function () { return Game.GetScreenHeight(); }, 1080) || 1080;
    G.sx = root.actualuiscale_x > 0 ? root.actualuiscale_x : h / 1080;
    G.sy = root.actualuiscale_y > 0 ? root.actualuiscale_y : h / 1080;
  }

  function toLocal(x, y) { return [(x - G.ox) / G.sx, (y - G.oy) / G.sy]; }

  function placeMinimap() {
    var mp = safe(function () { return hud.FindChildTraverse("minimap"); }, null);
    if (!mp || !mp.IsValid()) { mm = null; return; }
    var pos = safe(function () { return mp.GetPositionWithinWindow(); }, null);
    var w = mp.actuallayoutwidth, h = mp.actuallayoutheight;
    if (!pos || !isFinite(pos.x) || !(w > 0) || !(h > 0)) { mm = null; return; }
    var a = toLocal(pos.x, pos.y);
    mm = { w: w / G.sx, h: h / G.sy };
    ss(L.mm, "position", a[0].toFixed(1) + "px " + a[1].toFixed(1) + "px 0px");
    ss(L.mm, "width", mm.w.toFixed(1) + "px");
    ss(L.mm, "height", mm.h.toFixed(1) + "px");
  }

  function detectBounds() {
    var now = wall();
    if (MAPB.src !== "по умолчанию" || boundsTries >= 6 || now - boundsAt < 10) return;
    boundsTries++;
    boundsAt = now;
    var ents = safe(function () { return Entities.GetAllEntitiesByClassname("dota_minimap_boundary"); }, []) || [];
    var xs = [], ys = [];
    ents.forEach(function (e) { var p = safe(function () { return Entities.GetAbsOrigin(e); }, null); if (p) { xs.push(p[0]); ys.push(p[1]); } });
    if (xs.length >= 2) {
      var b = { minX: Math.min.apply(null, xs), maxX: Math.max.apply(null, xs), minY: Math.min.apply(null, ys), maxY: Math.max.apply(null, ys) };
      if (b.maxX - b.minX > 4000 && b.maxY - b.minY > 4000) {
        b.src = "из карты";
        MAPB = b;
        $.Msg("[DotaHelper] границы миникарты из карты: x " + b.minX + ".." + b.maxX + ", y " + b.minY + ".." + b.maxY);
      }
    }
  }

  function worldToMinimap(x, y) {
    var u = (x - MAPB.minX) / (MAPB.maxX - MAPB.minX);
    var v = 1 - (y - MAPB.minY) / (MAPB.maxY - MAPB.minY);
    u = 0.5 + (u - 0.5) * S.map.scaleX / 100 + S.map.offX / 100;
    v = 0.5 + (v - 0.5) * S.map.scaleY / 100 + S.map.offY / 100;
    return [u * mm.w, v * mm.h];
  }

  function ensureMarker(r) {
    if (r.mk && r.mk.box.IsValid()) return r.mk;
    var box = mk("Panel", L.mm, "", { width: "40px", height: "fit-children", flowChildren: "down" });
    var ring = mk("Panel", box, "", { horizontalAlign: "center", borderRadius: "50%", border: "2px solid #ff5252", backgroundColor: "#000000aa" });
    var img = mk("Image", ring, "", { width: "100%", height: "100%", borderRadius: "50%", saturation: "0.15", washColor: "#9e9e9e40" });
    safe(function () { img.SetScaling("stretch-to-fit-preserve-aspect"); });
    safe(function () { img.SetImage(r.icon); });
    var t = mk("Label", box, "", { horizontalAlign: "center", fontSize: "12px", fontWeight: "bold", color: "#ffffff",
      textShadow: "0px 0px 3px 3.0 #000000", marginTop: "-1px" });
    r.mk = { box: box, ring: ring, img: img, label: t };
    return r.mk;
  }

  function updateMarkers(clock) {
    var show = S.enemies.lastSeen && mm && clock !== null && !M.spectator;
    ss(L.mm, "visibility", mm ? "visible" : "collapse");
    var size = S.enemies.iconSize;
    for (var k in E) {
      var r = E[k];
      var on = show && !r.seen && !r.dead && r.lastSeenClock !== null;
      var ago = on ? clock - r.lastSeenClock : 0;
      if (on && (ago < 1 || ago > S.enemies.forget)) on = false;
      if (!on) { if (r.mk && r.mk.box.IsValid()) ss(r.mk.box, "visibility", "collapse"); continue; }
      var m = ensureMarker(r);
      var pt = worldToMinimap(r.lastSeenPos[0], r.lastSeenPos[1]);
      var col = ago < 15 ? "#ffffff" : (ago < 45 ? "#ffd54f" : "#ff8a65");
      var fade = clamp((S.enemies.forget - ago) / Math.max(1, S.enemies.forget * 0.25), 0, 1);
      ss(m.box, "visibility", "visible");
      ss(m.box, "width", (size + 14) + "px");
      ss(m.ring, "width", size + "px");
      ss(m.ring, "height", size + "px");
      ss(m.ring, "border", "2px solid " + (ago < 15 ? "#ff5252" : "#ff525288"));
      ss(m.box, "position", (pt[0] - (size + 14) / 2).toFixed(1) + "px " + (pt[1] - size / 2).toFixed(1) + "px 0px");
      ss(m.box, "opacity", (S.enemies.opacity / 100 * fade).toFixed(2));
      ss(m.label, "visibility", S.enemies.counter || S.enemies.debug ? "visible" : "collapse");
      ss(m.label, "color", col);
      m.label.text = fmtAgo(ago) + (S.enemies.debug ? " " + r.why : "");
    }
    updateCalibration();
  }

  function updateCalibration() {
    var pts = [];
    if (S.map.calibrate && mm) {
      (safe(function () { return Entities.GetAllBuildingEntities(); }, []) || []).forEach(function (e) {
        if (safe(function () { return Entities.IsTower(e) || Entities.IsFort(e); }, false)) {
          var p = Entities.GetAbsOrigin(e);
          if (p) pts.push({ p: p, c: "#00e5ff", s: 8 });
        }
      });
      var hero = myHero();
      if (hero > 0) { var hp = Entities.GetAbsOrigin(hero); if (hp) pts.push({ p: hp, c: "#76ff03", s: 14 }); }
    }
    while (calib.length < pts.length) calib.push(mk("Panel", L.mm, "", { border: "2px solid #00e5ff", borderRadius: "2px" }));
    for (var i = 0; i < calib.length; i++) {
      var c = calib[i], q = pts[i];
      if (!q) { ss(c, "visibility", "collapse"); continue; }
      var pt = worldToMinimap(q.p[0], q.p[1]);
      ss(c, "visibility", "visible");
      ss(c, "width", q.s + "px");
      ss(c, "height", q.s + "px");
      ss(c, "border", "2px solid " + q.c);
      ss(c, "position", (pt[0] - q.s / 2).toFixed(1) + "px " + (pt[1] - q.s / 2).toFixed(1) + "px 0px");
    }
  }

  // ---------------- окна на экране: обновление ----------------
  var SAMPLE_TIMERS = [["Руны богатства", "#f5c542", 42, 0.8], ["Отвод", "#81c784", 12, 0.6],
    ["Силовая руна", "#b388ff", 95, 0.2], ["Аегис исчезнет", "#ffd54f", 170, 0.4]];
  var SAMPLE_MISS = [["Враг 1", "river_top", 7], ["Враг 2", "jungle_dire_bot", 31], ["Враг 3", "mid", 64]];
  function agoColor(ago) { return ago < 15 ? "#ffffff" : (ago < 45 ? "#ffd54f" : "#ff8a65"); }

  function updateWindows(clock) {
    updateTimersWin(clock);
    updateMissingWin(clock);
    updateWatermark(clock);
    elVis("toasts", S.ui.toasts && (clock !== null || edit.on));
    ss(L.toastDemo, "visibility", edit.on && !cards.length ? "visible" : "collapse");
    elVis("gear", elShown("gear"));
    elVis("center", true);
  }

  function updateTimersWin(clock) {
    var show = S.ui.timers && (clock !== null || edit.on);
    elVis("timers", show);
    if (!show) return;
    var now = wall(), items = [];
    if (clock === null) {
      SAMPLE_TIMERS.forEach(function (s) { items.push({ r: { label: s[0], color: s[1], lead: 10 }, rem: s[2], frac: s[3] }); });
    } else {
      timerRules().forEach(function (r) {
        if (r.panel === false) return;
        var t = nextOccurrence(r, clock);
        if (t === null) return;
        var period = r.period || r.interval || Math.max(60, r.lead || 0);
        items.push({ r: r, rem: t - clock, frac: clamp(1 - (t - clock) / period, 0, 1) });
      });
      items.sort(function (a, b) { return a.rem - b.rem; });
    }
    var n = Math.min(items.length, S.ui.timersRows);
    for (var i = 0; i < L.rows.length; i++) {
      var row = L.rows[i], it = i < n ? items[i] : null;
      ss(row.row, "visibility", it ? "visible" : "collapse");
      if (!it) continue;
      var soon = it.rem <= (it.r.lead || 10);
      ss(row.dot, "backgroundColor", it.r.color);
      ss(row.dot, "boxShadow", soon ? it.r.color + " 0px 0px 8px 1px" : NOSHADOW);
      txt(row.name, it.r.label);
      txt(row.time, fmt(Math.ceil(it.rem)));
      ss(row.time, "color", soon ? mixHex(it.r.color, "#ffffff", 0.5 + 0.5 * Math.sin(now * 8)) : it.r.color);
      ss(row.track, "visibility", S.ui.timerBars ? "visible" : "collapse");
      ss(row.fill, "visibility", S.ui.timerBars ? "visible" : "collapse");
      ss(row.fill, "width", (it.frac * 100).toFixed(1) + "%");
      ss(row.fill, "backgroundColor", it.r.color);
    }
    ss(L.empty, "visibility", n ? "collapse" : "visible");
    txt(L.empty, timersActive() ? "Сейчас таймеров нет" : "На этой карте таймеры выключены");
    txt(L.tw.right, clock === null ? "пример" : fmt(clock));

    // ластхиты
    var lp = localPlayer();
    if (S.hero.lhGoal > 0 && !M.spectator && clock !== null && clock > 0) {
      var lh = safe(function () { return Players.GetLastHits(lp); }, 0);
      if (clock <= 600) {
        var plan = Math.round(S.hero.lhGoal * clock / 600), diff = lh - plan;
        txt(L.lh, "Ластхиты " + lh + " · план " + plan + " (" + (diff >= 0 ? "+" : "") + diff + ")");
        ss(L.lh, "color", diff >= 0 ? T.green : "#ff8b98");
      } else {
        txt(L.lh, "Ластхиты " + lh + " · " + (lh / (clock / 60)).toFixed(1) + " в минуту");
        ss(L.lh, "color", T.text);
      }
      ss(L.lh, "visibility", "visible");
    } else ss(L.lh, "visibility", "collapse");

    var day = safe(function () { return Game.IsDayTime(); }, true);
    txt(L.info, clock === null ? "Так окно будет выглядеть в игре" :
      (M.paused ? "ПАУЗА · " : "") + (day ? "день" : "ночь") + " · " + modeText());
    ss(L.roshanBtn, "visibility", S.roshan.on && clock !== null ? "visible" : "collapse");
  }

  function updateMissingWin(clock) {
    var miss = [];
    if (S.enemies.list && !M.spectator && clock !== null) {
      for (var k in E) {
        var r = E[k];
        if (r.seen || r.dead || r.lastSeenClock === null) continue;
        var ago = clock - r.lastSeenClock;
        if (ago >= 1 && ago <= S.enemies.forget) miss.push({ r: r, ago: ago });
      }
      miss.sort(function (a, b) { return a.ago - b.ago; });
    }
    var demo = edit.on && !miss.length;
    var show = elShown("missing") && (miss.length > 0 || edit.on);
    elVis("missing", show);
    if (!show) return;
    if (demo) miss = SAMPLE_MISS.map(function (s) { return { r: { name: s[0], zone: s[1], icon: "" }, ago: s[2] }; });
    txt(L.mw.right, String(miss.length));
    ss(L.mw.right, "color", acc());
    for (var j = 0; j < L.miss.length; j++) {
      var row = L.miss[j], ms = miss[j];
      ss(row.row, "visibility", ms ? "visible" : "collapse");
      if (!ms) continue;
      if (row.icon !== ms.r.icon) { row.icon = ms.r.icon; if (ms.r.icon) safe(function () { row.img.SetImage(ms.r.icon); }); }
      txt(row.name, ms.r.name);
      txt(row.zone, ZONE_RU[ms.r.zone] || "");
      txt(row.time, fmtAgo(ms.ago));
      ss(row.time, "color", agoColor(ms.ago));
    }
  }

  function updateWatermark(clock) {
    elVis("watermark", S.ui.watermark);
    if (!S.ui.watermark) return;
    txt(L.wmClock, clock === null ? (STAGES[M.state] || "Dota 2") : fmt(clock));
    var day = safe(function () { return Game.IsDayTime(); }, true);
    ss(L.wmDay, "backgroundColor", day ? "#ffd54f" : "#8c9eff");
    ss(L.wmDay, "boxShadow", (day ? "#ffd54f" : "#8c9eff") + " 0px 0px 6px 0px");
    txt(L.wmDayT, day ? "день" : "ночь");
    var lp = localPlayer();
    var kda = M.spectator ? "зритель" : safe(function () { return Players.GetKills(lp) + " / " + Players.GetDeaths(lp) + " / " + Players.GetAssists(lp); }, "");
    txt(L.wmKda, kda);
    ss(L.wmSep, "visibility", kda ? "visible" : "collapse");
    ss(L.wmPause, "visibility", M.paused ? "visible" : "collapse");
  }

  // ---------------- эффекты (каждый кадр) ----------------
  function flash(color, dur, peak) { FX.flashes.push({ c: color, t0: wall(), d: dur, p: peak }); }
  function centerFx(text, color, dur, size, cap) { FX.center = { text: text, c: color, t0: wall(), d: dur, size: size, cap: cap || "" }; }

  function setEdges(color, opacity) {
    L.edges.forEach(function (e) {
      ss(e, "backgroundColor", "gradient( linear, " + e.dhDir + ", from( " + color + "cc ), to( " + color + "00 ) )");
      ss(e, "opacity", opacity.toFixed(2));
    });
  }

  function edgeStep(now) {
    var best = null, a = 0;
    for (var i = FX.flashes.length - 1; i >= 0; i--) {
      var f = FX.flashes[i], k = (now - f.t0) / f.d;
      if (k >= 1) { FX.flashes.splice(i, 1); continue; }
      var v = f.p * (1 - k);
      if (v > a) { a = v; best = f; }
    }
    if (best) { setEdges(best.c, a); return; }
    if (H.lowHp > 0) { setEdges("#ff1744", 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(now * 6))); return; }
    setEdges("#000000", 0);
  }

  function centerStep(now) {
    var c = FX.center;
    if (c && now - c.t0 > c.d) c = FX.center = null;
    if (!c && edit.on) c = { text: "3", c: acc(), t0: now - 1, d: 1e9, size: 110, cap: "отсчёт до руны", demo: true };
    if (!c) { ss(L.center, "opacity", "0"); ss(L.centerCap, "opacity", "0"); return; }
    var age = now - c.t0;
    txt(L.center, c.text);
    txt(L.centerCap, String(c.cap).toUpperCase());
    ss(L.center, "color", c.c);
    ss(L.center, "textShadow", "0px 0px 26px 2.5 " + al(c.c, 0.7));
    ss(L.center, "fontSize", c.size + "px");
    ss(L.center, "preTransformScale2d", (1 + 0.5 * Math.max(0, 1 - age / 0.16)).toFixed(2));
    var op = c.demo ? 1 : clamp((c.d - age) / 0.3, 0, 1);
    ss(L.center, "opacity", op.toFixed(2));
    ss(L.centerCap, "opacity", (c.cap ? op * 0.9 : 0).toFixed(2));
  }

  function cursor() {
    var c = safe(function () { return GameUI.GetCursorPosition(); }, null);
    if (!c || !isFinite(c[0]) || c[0] < 0 || c[1] < 0) return null;
    return toLocal(c[0], c[1]);
  }

  // ---------------- трейлы курсора ----------------
  // «Лента», «Радужная лента», «Пружинка», «Кольцо», «Пыльца фей», «Пузыри» и «Снег» —
  // переложение эффектов из библиотеки cursor-effects Тима Холмана (github.com/tholman/cursor-effects,
  // лицензия MIT) с canvas на панели Panorama.
  var RB = ["#fe0000", "#fd8c00", "#ffe500", "#119f0b", "#0644b3", "#c22edc"];
  var RAINBOW_BANDS = (function () {
    var s = "gradient( linear, 0% 0%, 0% 100%, from( " + RB[0] + " )";
    for (var i = 1; i < RB.length; i++) {
      var p = (i / RB.length).toFixed(3);
      s += ", color-stop( " + p + ", " + RB[i - 1] + " ), color-stop( " + p + ", " + RB[i] + " )";
    }
    return s + ", to( " + RB[RB.length - 1] + " ) )";
  })();
  var FAIRY = ["#ff6fa8", "#ffe14d", "#3fd0e0", "#b89cff", "#7dffb0"];
  var PART_MAX = 110;

  function tcol(i, n, now) {
    if (S.fx.trailRainbow) return hsl(now * 140 + i * (300 / Math.max(1, n)), 1, 0.62);
    return S.fx.trailColor;
  }
  function pool(arr, i) {
    while (arr.length <= i) arr.push(mk("Panel", L.fx, "", { opacity: "0" }));
    return arr[i];
  }
  function hideFrom(arr, i) { for (; i < arr.length; i++) ss(arr[i], "opacity", "0"); }

  function dot(d, x, y, size, col, a, g) {
    var sz = size.toFixed(1) + "px";
    ss(d, "width", sz);
    ss(d, "height", sz);
    ss(d, "borderRadius", (size / 2).toFixed(1) + "px");
    ss(d, "position", (x - size / 2).toFixed(1) + "px " + (y - size / 2).toFixed(1) + "px 0px");
    ss(d, "backgroundColor", col);
    ss(d, "opacity", a.toFixed(2));
    ss(d, "boxShadow", g > 0 ? col + " 0px 0px " + Math.round(size * g) + "px " + Math.round(size * 0.2 * g) + "px" : NOSHADOW);
  }

  // отрезок от (x1,y1) к (x2,y2): прямоугольник, повёрнутый вокруг левого края
  function seg(s, x1, y1, x2, y2, th, bg, a, glowCol) {
    var dx = x2 - x1, dy = y2 - y1, len = Math.sqrt(dx * dx + dy * dy);
    if (len < 0.8) { ss(s, "opacity", "0"); return; }
    ss(s, "transformOrigin", "0% 50%");
    ss(s, "width", (len + th * 0.5).toFixed(1) + "px");
    ss(s, "height", th.toFixed(1) + "px");
    ss(s, "borderRadius", (th / 2).toFixed(1) + "px");
    ss(s, "position", x1.toFixed(1) + "px " + (y1 - th / 2).toFixed(1) + "px 0px");
    ss(s, "transform", "rotateZ(" + (Math.atan2(dy, dx) * 180 / Math.PI).toFixed(1) + "deg)");
    ss(s, "backgroundColor", bg);
    ss(s, "opacity", a.toFixed(2));
    ss(s, "boxShadow", glowCol ? glowCol + " 0px 0px " + Math.round(th * 1.3) + "px 0px" : NOSHADOW);
  }

  function resetTrail() {
    FX.pts = []; FX.chain = []; FX.spring = null;
    hideFrom(FX.dots, 0);
    hideFrom(FX.segs, 0);
    if (FX.ring) { ss(FX.ring.o, "opacity", "0"); ss(FX.ring.i, "opacity", "0"); FX.ring.init = false; }
  }

  function trailStep(now, dt, cur) {
    var mode = S.fx.trail;
    if (mode !== FX.mode) { resetTrail(); FX.mode = mode; }
    var f = clamp(dt * 60, 0.2, 3);
    if (mode === "comet" || mode === "neon") dotsStep(now, cur, mode);
    else if (mode === "ribbon" || mode === "rainbow") ribbonStep(now, f, cur, mode === "rainbow");
    else if (mode === "spring") springStep(now, f, cur);
    else if (mode === "ring") followStep(now, f, cur);
    else if (mode === "fairy" || mode === "bubbles" || mode === "snow" || mode === "sparks") emit(mode, cur);
    FX.lastCur = cur;
  }

  // Комета и Неон: точки по следу мыши, хвост тает
  function dotsStep(now, cur, mode) {
    var n = clamp(Math.round(S.fx.trailLen), 4, 40);
    if (cur) {
      var h = FX.pts[0];
      if (!h || Math.abs(h.x - cur[0]) + Math.abs(h.y - cur[1]) > 0.6) FX.pts.unshift({ x: cur[0], y: cur[1], t: now });
    }
    var life = 0.12 + n * 0.018;
    while (FX.pts.length > n) FX.pts.pop();
    while (FX.pts.length && now - FX.pts[FX.pts.length - 1].t > life) FX.pts.pop();
    var neon = mode === "neon";
    for (var i = 0; i < FX.pts.length; i++) {
      var d = pool(FX.dots, i), p = FX.pts[i];
      var k = n > 1 ? i / (n - 1) : 0;
      var a = (1 - k) * Math.max(0, 1 - (now - p.t) / life);
      if (a < 0.02) { ss(d, "opacity", "0"); continue; }
      var size = Math.max(2, S.fx.trailSize * (1 - 0.7 * k));
      var col = tcol(i, n, now);
      if (mode === "comet" && !S.fx.trailRainbow) col = mixHex("#ffffff", col, Math.min(1, k * 2.5));
      dot(d, p.x, p.y, size, col, a, neon ? 1 : (S.fx.trailGlow ? 0.5 : 0));
    }
    hideFrom(FX.dots, FX.pts.length);
  }

  // Лента: цепочка точек, каждая догоняет предыдущую (rainbowCursor, шаг 0.4)
  function ribbonStep(now, f, cur, bands) {
    var n = clamp(Math.round(S.fx.trailLen), 6, 40), P = FX.chain;
    if (!P.length) { if (!cur) return; for (var i = 0; i < n; i++) P.push({ x: cur[0], y: cur[1] }); }
    while (P.length > n) P.pop();
    while (P.length < n) P.push({ x: P[P.length - 1].x, y: P[P.length - 1].y });
    if (cur) { P[0].x = cur[0]; P[0].y = cur[1]; }
    var k = 1 - Math.pow(1 - 0.42, f);
    for (var j = 1; j < n; j++) { P[j].x += (P[j - 1].x - P[j].x) * k; P[j].y += (P[j - 1].y - P[j].y) * k; }
    var base = S.fx.trailSize, total = 0;
    for (j = 1; j < n; j++) total += Math.abs(P[j].x - P[j - 1].x) + Math.abs(P[j].y - P[j - 1].y);
    var fade = clamp(total / 40, 0, 1);      // мышь стоит: лента стягивается и гаснет
    for (j = 0; j < n - 1; j++) {
      var t = j / (n - 1), s = pool(FX.segs, j);
      if (fade < 0.03) { ss(s, "opacity", "0"); continue; }
      if (bands) {
        seg(s, P[j].x, P[j].y, P[j + 1].x, P[j + 1].y, Math.max(6, base * 1.1 + 3) * (1 - t * 0.5), RAINBOW_BANDS, fade * 0.95 * (1 - t * 0.8), null);
        ss(s, "borderRadius", "2px");
      } else {
        var col = tcol(j, n, now);
        if (!S.fx.trailRainbow) col = mixHex("#ffffff", col, Math.min(1, t * 3 + 0.35));
        seg(s, P[j].x, P[j].y, P[j + 1].x, P[j + 1].y, Math.max(1.5, base * (1 - t) * 0.85 + 1), col, fade * 0.95 * (1 - t * 0.85),
          S.fx.trailGlow ? col : null);
      }
    }
    hideFrom(FX.segs, n - 1);
  }

  // Пружинка: точки на пружинах свисают за курсором (springyEmojiCursor)
  function springStep(now, f, cur) {
    var n = clamp(Math.round(S.fx.trailLen / 2.5), 4, 14), Sp = FX.spring, i;
    if (!Sp || Sp.length !== n) {
      if (!cur) return;
      Sp = FX.spring = [];
      for (i = 0; i < n; i++) Sp.push({ x: cur[0], y: cur[1], vx: 0, vy: 0 });
    }
    if (cur) { Sp[0].x = cur[0]; Sp[0].y = cur[1]; }
    var SEG = Math.max(8, S.fx.trailSize * 0.9), K = 10, MASS = 1, GRAV = 50, RES = 10, DT = 0.01, STOP = 0.1, BOUNCE = 0.7;
    var rs = rootSize(), size = Math.max(4, S.fx.trailSize * 0.8);
    function force(a, b, out) {
      var dx = Sp[a].x - Sp[b].x, dy = Sp[a].y - Sp[b].y, len = Math.sqrt(dx * dx + dy * dy);
      if (len > SEG) { var F = K * (len - SEG); out[0] += dx / len * F; out[1] += dy / len * F; }
    }
    var steps = Math.max(1, Math.round(f));
    for (var st = 0; st < steps; st++) {
      for (i = 1; i < n; i++) {
        var fo = [0, 0], q = Sp[i];
        force(i - 1, i, fo);
        if (i < n - 1) force(i + 1, i, fo);
        var ax = (fo[0] - q.vx * RES) / MASS, ay = (fo[1] - q.vy * RES) / MASS + GRAV;
        q.vx += DT * ax; q.vy += DT * ay;
        if (Math.abs(q.vx) < STOP && Math.abs(q.vy) < STOP && Math.abs(ax) < STOP && Math.abs(ay) < STOP) { q.vx = 0; q.vy = 0; }
        q.x += q.vx; q.y += q.vy;
        if (q.y >= rs[1] - size - 1) { if (q.vy > 0) q.vy = -BOUNCE * q.vy; q.y = rs[1] - size - 1; }
        if (q.x >= rs[0] - size) { if (q.vx > 0) q.vx = -BOUNCE * q.vx; q.x = rs[0] - size - 1; }
        if (q.x < 0) { if (q.vx < 0) q.vx = -BOUNCE * q.vx; q.x = 0; }
      }
    }
    for (i = 0; i < n; i++) {
      var col = tcol(i, n, now);
      dot(pool(FX.dots, i), Sp[i].x, Sp[i].y, i === 0 ? size * 0.6 : size, col, i === 0 ? 0.9 : 1, S.fx.trailGlow ? 0.8 : 0);
      if (i < n - 1) seg(pool(FX.segs, i), Sp[i].x, Sp[i].y, Sp[i + 1].x, Sp[i + 1].y, 2, al(col, 0.55), 1, null);
    }
    hideFrom(FX.dots, n);
    hideFrom(FX.segs, n - 1);
  }

  // Кольцо: догоняет курсор с задержкой, точка ровно под курсором (followingDotCursor)
  function followStep(now, f, cur) {
    var R = FX.ring;
    if (!R) R = FX.ring = { o: mk("Panel", L.fx, "", { opacity: "0" }), i: mk("Panel", L.fx, "", { opacity: "0" }), init: false, press: 0 };
    if (!cur) { ss(R.o, "opacity", "0"); ss(R.i, "opacity", "0"); return; }
    if (!R.init) { R.x = cur[0]; R.y = cur[1]; R.init = true; }
    var k = 1 - Math.pow(1 - 1 / 6, f);
    R.x += (cur[0] - R.x) * k;
    R.y += (cur[1] - R.y) * k;
    R.press += ((FX.down0 ? 1 : 0) - R.press) * Math.min(1, 0.35 * f);
    var size = (S.fx.trailSize * 2 + 10) * (1 - 0.3 * R.press), col = tcol(0, 1, now);
    ss(R.o, "width", size.toFixed(1) + "px");
    ss(R.o, "height", size.toFixed(1) + "px");
    ss(R.o, "borderRadius", "50%");
    ss(R.o, "border", "2px solid " + col);
    ss(R.o, "backgroundColor", al(col, 0.06 + 0.18 * R.press));
    ss(R.o, "boxShadow", S.fx.trailGlow ? al(col, 0.6) + " 0px 0px 12px 0px" : NOSHADOW);
    ss(R.o, "position", (R.x - size / 2).toFixed(1) + "px " + (R.y - size / 2).toFixed(1) + "px 0px");
    ss(R.o, "opacity", "1");
    dot(R.i, cur[0], cur[1], 5, col, 1, S.fx.trailGlow ? 1 : 0);
  }

  // Частицы: пыльца фей, пузыри, снег, искры
  function emit(mode, cur) {
    if (!cur || !FX.lastCur) return;
    var dx = cur[0] - FX.lastCur[0], dy = cur[1] - FX.lastCur[1], d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1.5) return;
    var cnt = mode === "sparks" ? Math.min(4, Math.floor(d / 6)) : (d > 40 ? 2 : 1);
    for (var i = 0; i < cnt; i++) {
      var t = cnt > 1 ? i / cnt : 0;
      spawnPart(mode, cur[0] - dx * t, cur[1] - dy * t);
    }
  }

  function spawnPart(kind, x, y) {
    var p = null, i, r = Math.random;
    for (i = 0; i < FX.parts.length; i++) if (!FX.parts[i].on) { p = FX.parts[i]; break; }
    if (!p) {
      if (FX.parts.length >= PART_MAX) return;
      p = { p: mk("Panel", L.fx, "", { opacity: "0" }) };
      FX.parts.push(p);
    }
    var sgn = r() < 0.5 ? -1 : 1, size = S.fx.trailSize, col, now = wall();
    p.on = true; p.kind = kind; p.x = x; p.y = y; p.age = 0;
    if (kind === "fairy") {
      p.life = 60 + r() * 30; p.vx = sgn * r() / 2; p.vy = r() * 0.7 + 0.9; p.size = size * 0.8;
      col = S.fx.trailRainbow || r() < 0.6 ? FAIRY[Math.floor(r() * FAIRY.length)] : mixHex(S.fx.trailColor, "#ffffff", r() * 0.5);
    } else if (kind === "bubbles") {
      p.life = 60 + r() * 60; p.vx = sgn * r() / 10; p.vy = -0.4 - r(); p.size = size * 1.6;
      col = S.fx.trailRainbow ? hsl(now * 90 + r() * 120, 0.9, 0.7) : mixHex(S.fx.trailColor, "#ffffff", 0.35);
    } else if (kind === "snow") {
      p.life = 80 + r() * 60; p.vx = sgn * r() / 2; p.vy = 1 + r(); p.size = Math.max(3, size * (0.3 + r() * 0.35));
      col = S.fx.trailRainbow ? hsl(r() * 360, 0.8, 0.8) : mixHex("#eef6ff", S.fx.trailColor, 0.15);
    } else {
      var ang = r() * Math.PI * 2, spd = (40 + r() * 140) / 60;
      p.life = (0.35 + r() * 0.4) * 60; p.vx = Math.cos(ang) * spd; p.vy = Math.sin(ang) * spd - 1; p.size = size * (0.4 + r() * 0.5);
      col = S.fx.trailRainbow || r() < 0.5 ? hsl(r() * 360, 1, 0.65) : S.fx.trailColor;
    }
    var q = p.p;
    ss(q, "transform", kind === "fairy" ? "rotateZ(45deg)" : "rotateZ(0deg)");
    ss(q, "borderRadius", kind === "fairy" ? "2px" : "50%");
    ss(q, "backgroundColor", kind === "bubbles" ? al(col, 0.1) : col);
    ss(q, "border", kind === "bubbles" ? "1px solid " + al(col, 0.85) : "0px solid #00000000");
    ss(q, "boxShadow", S.fx.trailGlow && kind !== "bubbles" ? col + " 0px 0px 7px 0px" : NOSHADOW);
  }

  function partStep(dt) {
    var f = clamp(dt * 60, 0.2, 3);
    for (var i = 0; i < FX.parts.length; i++) {
      var p = FX.parts[i];
      if (!p.on) continue;
      p.age += f;
      if (p.age >= p.life) { p.on = false; ss(p.p, "opacity", "0"); continue; }
      var k = p.age / p.life, sz, op;
      p.x += p.vx * f;
      p.y += p.vy * f;
      if (p.kind === "fairy") { p.vy += 0.02 * f; sz = p.size * (1 - k); op = 1; }
      else if (p.kind === "bubbles") {
        p.vx += (Math.random() < 0.5 ? -1 : 1) * 2 / 75 * f; p.vy -= Math.random() / 600 * f;
        sz = p.size * (0.2 + k); op = k > 0.8 ? (1 - k) / 0.2 : 1;
      } else if (p.kind === "snow") { sz = p.size; op = 1 - k; }
      else { p.vy += 0.117 * f; sz = p.size * (1 - k); op = 1 - k; }
      sz = Math.max(1, sz);
      ss(p.p, "width", sz.toFixed(1) + "px");
      ss(p.p, "height", sz.toFixed(1) + "px");
      ss(p.p, "position", (p.x - sz / 2).toFixed(1) + "px " + (p.y - sz / 2).toFixed(1) + "px 0px");
      ss(p.p, "opacity", op.toFixed(2));
    }
  }

  // круги при клике
  function ripplesStep(now, cur) {
    if (S.fx.ripples && cur) {
      for (var b = 0; b < 2; b++) {
        var down = !!safe(function () { return GameUI.IsMouseDown(b); }, false);
        if (down && !FX.mouse[b]) spawnRipple(cur, b === 0 ? tcol(0, 1, now) : T.green, now);
        FX.mouse[b] = down;
      }
    }
    for (var i = 0; i < FX.rings.length; i++) {
      var r = FX.rings[i];
      if (!r.on) continue;
      var k = (now - r.t0) / 0.45;
      if (k >= 1) { r.on = false; ss(r.p, "opacity", "0"); continue; }
      var e = 1 - Math.pow(1 - k, 3), size = 6 + 50 * e;
      ss(r.p, "width", size.toFixed(1) + "px");
      ss(r.p, "height", size.toFixed(1) + "px");
      ss(r.p, "position", (r.x - size / 2).toFixed(1) + "px " + (r.y - size / 2).toFixed(1) + "px 0px");
      ss(r.p, "opacity", (0.9 * (1 - k)).toFixed(2));
    }
  }

  function spawnRipple(cur, color, now) {
    var r = null;
    for (var i = 0; i < FX.rings.length; i++) if (!FX.rings[i].on) { r = FX.rings[i]; break; }
    if (!r) {
      if (FX.rings.length >= 8) return;
      r = { p: mk("Panel", L.fx, "", { opacity: "0", borderRadius: "50%" }) };
      FX.rings.push(r);
    }
    r.on = true; r.t0 = now; r.x = cur[0]; r.y = cur[1];
    ss(r.p, "border", "2px solid " + color);
    ss(r.p, "boxShadow", al(color, 0.5) + " 0px 0px 10px 0px");
  }

  function fxStep() {
    var now = wall();
    var dt = FX.last ? Math.min(0.1, now - FX.last) : 0.016;
    FX.last = now;
    var cur = cursor();
    chordStep(now);
    inputStep(now, cur);
    if (edit.on) editStep();
    trailStep(now, dt, cur);
    partStep(dt);
    ripplesStep(now, cur);
    centerStep(now);
    edgeStep(now);
  }

  // ---------------- мышь: перетаскивание ----------------
  // Два способа, оба работают одновременно:
  //  1) зажать кнопку на окне и тянуть (опрос GameUI.IsMouseDown, что под курсором —
  //     считаем по координатам окон);
  //  2) кликнуть по окну, вести мышь, кликнуть ещё раз (на случай, если опрос мыши
  //     над интерфейсом не срабатывает).
  var drag = null, justDropped = null;
  var EL_Z = ["gear", "toasts", "watermark", "missing", "timers", "center"];   // сверху вниз

  function inRect(c, x, y, w, h, pad) {
    pad = pad || 0;
    return c[0] >= x - pad && c[0] <= x + w + pad && c[1] >= y - pad && c[1] <= y + h + pad;
  }
  // прямоугольник панели в единицах корня
  function rectOf(p) {
    if (!p || !p.IsValid()) return null;
    var pos = safe(function () { return p.GetPositionWithinWindow(); }, null);
    var w = p.actuallayoutwidth, h = p.actuallayoutheight;
    if (!pos || !isFinite(pos.x) || !(w > 0) || !(h > 0)) return null;
    var a = toLocal(pos.x, pos.y);
    return [a[0], a[1], w / G.sx, h / G.sy];
  }

  // что под курсором в момент нажатия
  function hitTest(cur) {
    if (!cur) return null;
    var i, r;
    if (edit.on) {
      r = rectOf(L.editBar);
      if (r && inRect(cur, r[0], r[1], r[2], r[3])) return null;
      for (i = 0; i < EL_Z.length; i++) {
        var id = EL_Z[i], o = L.el[id];
        if (!o.dhVis || !o.dhXY) continue;
        var sz = elSize(id);
        if (inRect(cur, o.dhXY[0], o.dhXY[1], sz[0], sz[1], 5)) return { kind: "el", id: id };
      }
      return null;
    }
    if (!menu.open || (L.pop.dhs && L.pop.dhs.visibility === "visible")) return null;
    var cr = rectOf(menu.content);
    if (!cr || inRect(cur, cr[0], cr[1], cr[2], cr[3])) {
      for (i = 0; i < menu.sliders.length; i++) {
        var s = menu.sliders[i];
        r = rectOf(s.track);
        if (r && inRect(cur, r[0], r[1], r[2], r[3], 2)) return { kind: "slider", sl: s };
      }
    }
    var k = S.ui.menuScale / 100, m = menu.xy;
    if (m && inRect(cur, m[0] + 214 * k, m[1], (MENU_W - 214 - 190) * k, 64 * k)) return { kind: "menu" };
    return null;
  }

  function startDrag(kind, id, sticky) {
    var cur = cursor();
    if (!cur) return;
    var xy = kind === "menu" ? (menu.xy || [0, 0]) : (L.el[id].dhXY || placeEl(id) || [0, 0]);
    drag = { kind: kind, id: id, sticky: sticky, moved: false, ox: cur[0] - xy[0], oy: cur[1] - xy[1],
      sx: cur[0], sy: cur[1], pickedAt: wall(), dropOnRelease: false };
  }

  function moveDrag(cur) {
    if (!cur || !drag) return;
    if (drag.kind === "slider") { drag.sl.setFromCursor(); return; }
    if (Math.abs(cur[0] - drag.sx) + Math.abs(cur[1] - drag.sy) > 3) drag.moved = true;
    if (!drag.moved && !drag.sticky) return;
    var rs = rootSize(), id = drag.id, sz = id === "menu" ? menuSize() : elSize(id);
    var x = cur[0] - drag.ox, y = cur[1] - drag.oy;
    if (S.ui.snap && id !== "menu") {
      var m = 16, d = 12;
      [m, rs[0] - sz[0] - m, (rs[0] - sz[0]) / 2].forEach(function (t) { if (Math.abs(x - t) < d) x = t; });
      [m, rs[1] - sz[1] - m, (rs[1] - sz[1]) / 2].forEach(function (t) { if (Math.abs(y - t) < d) y = t; });
    }
    var xy = fitXY(x, y, sz, rs);
    S.ui.pos[id] = [Math.round(xy[0] / rs[0] * 10000) / 10000, Math.round(xy[1] / rs[1] * 10000) / 10000];
    if (id === "menu") placeMenu(); else placeEl(id);
  }

  function endDrag() {
    if (!drag) return;
    justDropped = { id: drag.id, t: wall() };
    var kind = drag.kind;
    drag = null;
    if (kind === "slider") changed(); else save();
  }

  function inputStep(now, cur) {
    var down = !!safe(function () { return GameUI.IsMouseDown(0); }, false);
    var pressed = down && !FX.down0, released = !down && FX.down0;
    FX.down0 = down;
    if (pressed) {
      if (drag && drag.sticky) drag.dropOnRelease = true;
      else if (!drag) {
        var h = hitTest(cur);
        if (h && h.kind === "slider") { drag = { kind: "slider", id: "slider", sl: h.sl }; h.sl.setFromCursor(); }
        else if (h && h.kind === "el") startDrag("el", h.id, false);
        else if (h && h.kind === "menu") startDrag("menu", "menu", false);
      }
    }
    if (!drag) return;
    moveDrag(cur);
    if (released) {
      if (drag.kind !== "el" || drag.moved || drag.dropOnRelease) endDrag();
      else { drag.sticky = true; drag.pickedAt = now; }
    }
  }

  // клик по рамке окна в режиме расположения
  function handleClick(id) {
    var now = wall();
    if (justDropped && justDropped.id === id && now - justDropped.t < 0.4) return;
    if (!drag) { startDrag("el", id, true); return; }
    if (drag.kind !== "el") return;
    if (drag.id !== id) { endDrag(); return; }
    if (!drag.sticky) {
      if (drag.moved) endDrag();
      else { drag.sticky = true; drag.pickedAt = now; }
      return;
    }
    if (now - drag.pickedAt < 0.4) return;
    endDrag();
  }

  // ---------------- режим расположения ----------------
  var edit = { on: false, fromMenu: false };

  function buildEdit() {
    L.edit = mk("Panel", root, "DotaHelperEdit", { width: "100%", height: "100%", visibility: "collapse" });
    L.guideV = mk("Panel", L.edit, "", { width: "1px", height: "100%", horizontalAlign: "center" });
    L.guideH = mk("Panel", L.edit, "", { width: "100%", height: "1px", verticalAlign: "center" });
    L.handles = {};
    ELEMENTS.forEach(function (d) {
      var h = btn(L.edit, "DHh_" + d.id, { borderRadius: "10px", visibility: "collapse" }, function () { handleClick(d.id); },
        { nohover: true, silent: true, hint: "", hover: function (b, over) { b.dhOver = over; } });
      var tag = mk("Panel", h, "", { marginLeft: "6px", marginTop: "6px", padding: "2px 7px", borderRadius: "5px" });
      lbl(tag, d.name, { fontSize: "11px", fontWeight: "bold", color: T.ink });
      h.dhTag = tag;
      L.handles[d.id] = h;
    });
    var bar = L.editBar = mk("Panel", L.edit, "DotaHelperEditBar", { horizontalAlign: "center", marginTop: "110px", flowChildren: "right",
      padding: "12px 14px 12px 18px", borderRadius: "12px", backgroundColor: al(T.bg, 0.97), border: "1px solid " + T.line2,
      boxShadow: "#000000d0 0px 10px 36px 0px" });
    bar.hittest = true;
    var tl = mk("Panel", bar, "", { flowChildren: "down", verticalAlign: "center", marginRight: "18px" });
    lbl(tl, "Расположение элементов", { fontSize: "16px", fontWeight: "bold", color: T.text });
    lbl(tl, "Зажми окно и тяни. Или кликни по окну, веди мышь и кликни ещё раз.", { fontSize: "12px", color: T.sub, marginTop: "2px" });
    L.snapBtn = pill(bar, "", function () { S.ui.snap = !S.ui.snap; save(); paintEdit(); }, "ghost", "DotaHelperEditSnap");
    pill(bar, "Сбросить", resetPositions, "ghost", "DotaHelperEditReset");
    pill(bar, "Готово", function () { setEdit(false); }, "accent", "DotaHelperEditDone", { marginRight: "0px" });
  }

  function paintEdit() {
    if (!L.edit) return;
    ss(L.guideV, "backgroundColor", al(acc(), 0.25));
    ss(L.guideH, "backgroundColor", al(acc(), 0.25));
    txt(L.snapBtn.dhLabel, "Привязка: " + (S.ui.snap ? "вкл" : "выкл"));
    for (var id in L.handles) ss(L.handles[id].dhTag, "backgroundColor", acc());
  }

  function editStep() {
    ELEMENTS.forEach(function (d) {
      var h = L.handles[d.id], o = L.el[d.id];
      var vis = !!(o.dhVis && o.dhXY);
      ss(h, "visibility", vis ? "visible" : "collapse");
      if (!vis) return;
      var sz = elSize(d.id), xy = o.dhXY, act = !!(drag && drag.kind === "el" && drag.id === d.id);
      ss(h, "position", (xy[0] - 5).toFixed(1) + "px " + (xy[1] - 5).toFixed(1) + "px 0px");
      ss(h, "width", (sz[0] + 10).toFixed(1) + "px");
      ss(h, "height", (sz[1] + 10).toFixed(1) + "px");
      ss(h, "border", (act ? "2px solid " : "1px dashed ") + acc());
      ss(h, "backgroundColor", al(acc(), act ? 0.16 : (h.dhOver ? 0.12 : 0.06)));
      ss(h, "boxShadow", act ? al(acc(), 0.45) + " 0px 0px 18px 0px" : NOSHADOW);
    });
  }

  function setEdit(onoff, fromMenu) {
    onoff = !!onoff;
    if (onoff === edit.on) return;
    edit.on = onoff;
    drag = null;
    if (onoff) { edit.fromMenu = !!fromMenu; if (menu.open) closeMenu(); }
    ss(L.edit, "visibility", onoff ? "visible" : "collapse");
    ss(L.editDim, "visibility", onoff ? "visible" : "collapse");
    paintEdit();
    if (!onoff) {
      for (var id in L.handles) ss(L.handles[id], "visibility", "collapse");
      save();
      if (edit.fromMenu) { edit.fromMenu = false; openMenu(); }
    }
  }

  function resetPositions() {
    for (var k in S.ui.pos) S.ui.pos[k] = null;
    changed();
  }

  // ---------------- меню ----------------
  var MENU_W = 920, MENU_H = 640;
  var NAV = [
    ["ОСНОВНОЕ", [["home", "Главная", "Статус матча, быстрые переключатели и пресеты"]]],
    ["ИГРА", [["timers", "Таймеры", "Руны, отводы, стаки и другие события по игровым часам"],
      ["roshan", "Рошан", "Рошан, Аегис и Торментор"],
      ["enemies", "Враги", "Последнее место врагов на миникарте"],
      ["hero", "Герой", "Подсказки про твоего героя"]]],
    ["ВИЗУАЛ", [["interface", "Интерфейс", "Цвет, прозрачность, размер и расположение окон"],
      ["alerts", "Оповещения", "Карточки с отсчётом и эффекты на экране"],
      ["cursor", "Курсор", "Трейл за мышью и круги при клике"]]],
    ["ПРОЧЕЕ", [["match", "Матч", "Что скрипт понимает об игре прямо сейчас"],
      ["accept", "Авто-принятие", "Автоматически принимать найденную игру"],
      ["config", "Конфиг", "Клавиша меню, пресеты, сброс, о моде"]]]
  ];

  function tabInfo(id) {
    for (var i = 0; i < NAV.length; i++)
      for (var j = 0; j < NAV[i][1].length; j++)
        if (NAV[i][1][j][0] === id) return { id: id, name: NAV[i][1][j][1], desc: NAV[i][1][j][2], sec: NAV[i][0] };
    return null;
  }

  function buildMenu() {
    menu.tabs = {};
    menu.always = [];
    menu.paint = [];
    var o = mk("Panel", root, "DotaHelperMenu", { width: "fit-children", height: "fit-children", visibility: "collapse",
      transitionProperty: "opacity, transform", transitionDuration: "0.16s", transitionTimingFunction: "ease-out" });
    var w = mk("Panel", o, "DotaHelperMenuWin", { width: MENU_W + "px", height: MENU_H + "px", flowChildren: "right",
      borderRadius: "14px", border: "1px solid " + T.line2, boxShadow: "#000000e0 0px 18px 60px 0px" });
    w.hittest = true;                // клики по пустому месту меню не уходят в игру
    menu.win = o;
    menu.inner = w;

    // боковая панель
    var side = mk("Panel", w, "", { width: "214px", height: "100%", flowChildren: "down", borderRadius: "14px 0px 0px 14px",
      borderRight: "1px solid " + T.line });
    var logo = mk("Panel", side, "", { width: "100%", height: "68px", flowChildren: "right", padding: "0px 18px" });
    var mark = mk("Panel", logo, "", { width: "30px", height: "30px", borderRadius: "9px", verticalAlign: "center" });
    lbl(mark, "D", { fontSize: "17px", fontWeight: "black", color: T.ink, horizontalAlign: "center", verticalAlign: "center" });
    var nm = mk("Panel", logo, "", { flowChildren: "down", verticalAlign: "center", marginLeft: "11px" });
    var nm1 = mk("Panel", nm, "", { flowChildren: "right" });
    lbl(nm1, "DOTA", { fontSize: "16px", fontWeight: "black", color: T.text, letterSpacing: "2px" });
    var nmH = lbl(nm1, "HELPER", { fontSize: "16px", fontWeight: "black", letterSpacing: "2px", marginLeft: "5px" });
    lbl(nm, "версия " + DH_VERSION, { fontSize: "11px", color: T.dim, marginTop: "1px" });

    NAV.forEach(function (sec) {
      lbl(side, sec[0], { fontSize: "10px", fontWeight: "bold", color: T.dim, letterSpacing: "1.5px", marginTop: "10px", marginBottom: "4px", marginLeft: "24px" });
      sec[1].forEach(function (tb) {
        var b = btn(side, "DotaHelperTab_" + tb[0], { width: "190px", height: "32px", marginLeft: "12px", marginBottom: "2px", borderRadius: "8px" },
          function () { showTab(tb[0]); }, { nohover: true, hint: tb[2], hover: function (bb, over) { bb.dhOver = over; paintNav(); } });
        b.dhBar = mk("Panel", b, "", { width: "3px", height: "16px", borderRadius: "2px", verticalAlign: "center" });
        b.dhLabel = lbl(b, tb[1], { fontSize: "14px", verticalAlign: "center", marginLeft: "16px" });
        menu.tabs[tb[0]] = b;
      });
    });
    mk("Panel", side, "", { width: "100%", height: "fill-parent-flow(1.0)" });

    // карточка игрока внизу боковой панели
    var card = mk("Panel", side, "", { width: "190px", height: "50px", marginLeft: "12px", marginBottom: "10px", borderRadius: "10px",
      backgroundColor: T.card, border: "1px solid " + T.line, flowChildren: "right", padding: "0px 10px" });
    var av = mk("Image", card, "", { width: "32px", height: "32px", borderRadius: "8px", verticalAlign: "center", backgroundColor: T.card2 });
    scaleImg(av);
    var ct = mk("Panel", card, "", { flowChildren: "down", verticalAlign: "center", marginLeft: "10px", width: "124px" });
    var cn = lbl(ct, "", { fontSize: "13px", fontWeight: "bold", color: T.text, width: "100%", textOverflow: "ellipsis", whiteSpace: "nowrap" });
    var cs = lbl(ct, "", { fontSize: "11px", color: T.sub, width: "100%" });
    menu.always.push(function () {
      var hero = myHero(), unit = hero > 0 ? Entities.GetUnitName(hero) : "";
      if (unit && av.dhUnit !== unit) { av.dhUnit = unit; safe(function () { av.SetImage(heroIcon(unit)); }); }
      txt(cn, unit ? heroDisplayName(unit) : "Герой не выбран");
      txt(cs, (M.team === 2 ? "Свет" : M.team === 3 ? "Тьма" : "Зритель") + " · " + (M.clock === null ? (STAGES[M.state] || "—") : fmt(M.clock)));
    });

    // основная часть
    var main = mk("Panel", w, "", { width: "fill-parent-flow(1.0)", height: "100%", flowChildren: "down" });
    var head = btn(main, "DotaHelperMenuHead", { width: "100%", height: "64px", flowChildren: "right", padding: "0px 16px 0px 24px",
      borderBottom: "1px solid " + T.line }, null,
      { nohover: true, hint: "Зажми заголовок и тяни, чтобы передвинуть меню" });
    var ht = mk("Panel", head, "", { flowChildren: "down", verticalAlign: "center" });
    menu.title = lbl(ht, "", { fontSize: "20px", fontWeight: "bold", color: T.text });
    menu.crumb = lbl(ht, "", { fontSize: "12px", color: T.sub, marginTop: "2px" });
    spacer(head);
    hintCur = "Перетащить окна HUD мышью";
    pill(head, "Расположение", function () { setEdit(true, true); }, "ghost", "DotaHelperMenuLayout");
    hintCur = "";
    var x = btn(head, "DotaHelperMenuClose", { width: "32px", height: "32px", borderRadius: "8px", backgroundColor: T.card2,
      border: "1px solid " + T.line2, verticalAlign: "center" }, closeMenu, { hint: "Закрыть меню" });
    cross(x, T.sub);

    var content = mk("Panel", main, "DotaHelperMenuContent", { width: "100%", height: "fill-parent-flow(1.0)", flowChildren: "down",
      overflow: "squish scroll", padding: "16px 18px 4px 18px" });
    content.hittest = true;
    menu.content = content;

    var foot = mk("Panel", main, "", { width: "100%", height: "36px", flowChildren: "right", padding: "0px 18px 0px 24px",
      borderTop: "1px solid " + T.line });
    var hd = mk("Panel", foot, "", { width: "6px", height: "6px", borderRadius: "3px", verticalAlign: "center" });
    menu.hint = lbl(foot, "", { fontSize: "12px", color: T.sub, verticalAlign: "center", marginLeft: "10px", width: "fill-parent-flow(1.0)",
      textOverflow: "ellipsis", whiteSpace: "nowrap" });
    menu.foot = lbl(foot, footText(), { fontSize: "11px", color: T.dim, verticalAlign: "center", marginLeft: "12px" });

    menu.paint.push(function () {
      ss(mark, "backgroundColor", acc());
      ss(mark, "boxShadow", al(acc(), 0.6) + " 0px 0px 14px 0px");
      ss(nmH, "color", acc());
      ss(hd, "backgroundColor", acc());
      ss(hd, "boxShadow", acc() + " 0px 0px 6px 0px");
      ss(w, "backgroundColor", al(T.bg, S.ui.menuOpacity / 100));
      ss(side, "backgroundColor", al(T.side, Math.min(1, S.ui.menuOpacity / 100 + 0.02)));
    });
  }

  function footText() { return keyName(S.menuKey) + (S.menuChord ? " или Ctrl+Alt" : "") + " — открыть и закрыть"; }
  function setHint(t) { if (menu.hint) txt(menu.hint, t || "Наведи на настройку — здесь появится подсказка"); }

  function paintNav() {
    for (var k in menu.tabs) {
      var b = menu.tabs[k], act = k === menu.tab;
      ss(b, "backgroundColor", act ? al(acc(), 0.13) : (b.dhOver ? "#ffffff0a" : "#00000000"));
      ss(b.dhBar, "backgroundColor", act ? acc() : "#00000000");
      ss(b.dhBar, "boxShadow", act ? acc() + " 0px 0px 8px 0px" : NOSHADOW);
      ss(b.dhLabel, "color", act ? "#ffffff" : (b.dhOver ? T.text : T.sub));
      ss(b.dhLabel, "fontWeight", act ? "bold" : "normal");
    }
  }
  function paintMenu() { (menu.paint || []).forEach(function (f) { f(); }); paintNav(); }

  function menuSize() {
    var k = S.ui.menuScale / 100;
    return sizeOf(menu.win, MENU_W * k, MENU_H * k, 1);
  }
  function placeMenu() {
    if (!menu.win) return;
    var rs = rootSize(), sz = menuSize(), p = S.ui.pos.menu;
    var xy = p && p.length === 2 ? [p[0] * rs[0], p[1] * rs[1]] : [(rs[0] - sz[0]) / 2, (rs[1] - sz[1]) / 2];
    xy = fitXY(xy[0], xy[1], sz, rs);
    ss(menu.win, "position", xy[0].toFixed(1) + "px " + xy[1].toFixed(1) + "px 0px");
    menu.xy = xy;
  }

  function openMenu() {
    if (!menu.win || !menu.win.IsValid()) return;
    if (edit.on) { edit.fromMenu = false; setEdit(false); }
    menu.open = true;
    menu.win.style.opacity = "0";
    menu.win.style.transform = "translateY(14px)";
    menu.win.style.visibility = "visible";
    placeMenu();
    showTab(menu.tab);
    menu.always.forEach(function (f) { try { f(); } catch (e) { logErr("меню", e); } });
    $.Schedule(0.03, function () {
      if (menu.open && menu.win.IsValid()) { menu.win.style.opacity = "1"; menu.win.style.transform = "translateY(0px)"; }
    });
  }
  function closeMenu() {
    menu.open = false;
    menu.live = [];
    closePop();
    if (drag && drag.kind !== "el") drag = null;
    if (menu.win && menu.win.IsValid()) menu.win.style.visibility = "collapse";
  }
  function toggleMenu() { if (menu.open) closeMenu(); else openMenu(); }

  function showTab(id) {
    var info = tabInfo(id);
    if (!info) { id = "home"; info = tabInfo(id); }
    menu.tab = id;
    menu.live = [];
    menu.ctl = [];
    menu.sliders = [];
    if (drag && drag.kind === "slider") drag = null;
    closePop();
    paintNav();
    txt(menu.title, info.name);
    txt(menu.crumb, info.sec.charAt(0) + info.sec.substr(1).toLowerCase() + "  ·  " + info.desc);
    clearKids(menu.content);
    var row = mk("Panel", menu.content, "", { width: "100%", flowChildren: "right" });
    var a = mk("Panel", row, "", { width: "fill-parent-flow(1.0)", flowChildren: "down" });
    mk("Panel", row, "", { width: "14px", height: "1px" });
    var b = mk("Panel", row, "", { width: "fill-parent-flow(1.0)", flowChildren: "down" });
    sink = menu.ctl;
    try { TABF[id](a, b); } catch (e) { logErr("меню " + id, e); }
    sink = paint;
    hintCur = "";
    setHint("");
  }

  function changed() {
    save();
    applyLayout();
    registerHotkey();
    (menu.ctl || []).forEach(function (f) { try { f(); } catch (e) { logErr("меню", e); } });
  }

  function getP(path) {
    var o = S, ks = path.split(".");
    for (var i = 0; i < ks.length; i++) { if (o === null || o === undefined) return undefined; o = o[ks[i]]; }
    return o;
  }
  function setP(path, v) {
    var o = S, ks = path.split(".");
    for (var i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    o[ks[ks.length - 1]] = v;
  }
  function cid(prefix, path) { return path ? prefix + path.replace(/\./g, "_") : ""; }

  // ---------------- элементы меню ----------------
  // группа: карточка с заголовком; opt.color — цветная точка, opt.path — переключатель в заголовке
  function group(col, title, opt) {
    opt = opt || {};
    var g = mk("Panel", col, "", { width: "100%", flowChildren: "down", backgroundColor: T.card, border: "1px solid " + T.line,
      borderRadius: "10px", marginBottom: "14px", padding: "0px 14px 8px 14px" });
    var h = mk("Panel", g, "", { width: "100%", height: "40px", flowChildren: "right" });
    if (opt.color) mk("Panel", h, "", { width: "8px", height: "8px", borderRadius: "4px", backgroundColor: opt.color, verticalAlign: "center",
      marginRight: "9px", boxShadow: opt.color + " 0px 0px 8px 0px" });
    lbl(h, title.toUpperCase(), { fontSize: "12px", fontWeight: "bold", color: T.sub, letterSpacing: "1px", verticalAlign: "center" });
    if (opt.path) {
      spacer(h);
      hintCur = opt.hint || ("Включить или выключить: " + title.toLowerCase());
      swc(h, function () { return getP(opt.path); }, function (v) { setP(opt.path, v); }, cid("DHc_", opt.path));
      hintCur = "";
    }
    mk("Panel", g, "", { width: "100%", height: "1px", backgroundColor: T.line, marginBottom: "4px" });
    return g;
  }

  function row(g, title, desc, stacked) {
    var r = mk("Panel", g, "", { width: "100%", flowChildren: stacked ? "down" : "right", padding: "7px 0px" });
    r.hittest = true;
    var tip = desc || title;
    on(r, "onmouseover", function () { setHint(tip); });
    var top = stacked ? mk("Panel", r, "", { width: "100%", flowChildren: "right" }) : r;
    var left = mk("Panel", top, "", { width: "fill-parent-flow(1.0)", flowChildren: "down", verticalAlign: "center" });
    var t = lbl(left, title, { fontSize: "14px", color: T.text });
    var right = mk("Panel", top, "", { flowChildren: "right", verticalAlign: "center" });
    hintCur = tip;
    return { r: r, top: top, right: right, title: t };
  }

  function para(g, text) {
    return lbl(g, text, { fontSize: "12px", color: T.sub, width: "100%", marginTop: "5px", marginBottom: "6px" });
  }

  function kv(g, key, fn) {
    var r = mk("Panel", g, "", { width: "100%", flowChildren: "right", padding: "5px 0px" });
    lbl(r, key, { fontSize: "13px", color: T.sub, width: "fill-parent-flow(1.0)", verticalAlign: "center" });
    var v = lbl(r, "", { fontSize: "13px", fontWeight: "bold", color: T.text, verticalAlign: "center", textAlign: "right" });
    var f = function () { txt(v, String(fn())); };
    f();
    menu.live.push(f);
    return v;
  }

  // переключатель-«таблетка»
  function swc(parent, get, set, id) {
    var b = btn(parent, id, { width: "38px", height: "20px", borderRadius: "10px", verticalAlign: "center",
      transitionProperty: "background-color, box-shadow", transitionDuration: "0.15s" },
      function () { set(!get()); changed(); refresh(); }, { nohover: true });
    var knob = mk("Panel", b, "", { width: "14px", height: "14px", borderRadius: "7px", verticalAlign: "center", marginLeft: "3px",
      transitionProperty: "transform, background-color", transitionDuration: "0.15s", boxShadow: "#00000080 0px 1px 3px 0px" });
    function refresh() {
      var v = !!get();
      ss(b, "backgroundColor", v ? acc() : T.off);
      ss(b, "boxShadow", v ? al(acc(), 0.45) + " 0px 0px 10px 0px" : NOSHADOW);
      ss(knob, "transform", v ? "translateX(18px)" : "translateX(0px)");
      ss(knob, "backgroundColor", v ? "#ffffff" : "#9aa3b2");
    }
    refresh();
    sink.push(refresh);
    b.dhSwitch = true;
    return b;
  }
  function sw(g, title, path, desc, after) {
    var r = row(g, title, desc);
    var b = swc(r.right, function () { return getP(path); }, function (v) { setP(path, v); if (after) after(v); }, cid("DHc_", path));
    hintCur = "";
    return b;
  }
  function swF(g, title, get, set, desc, id) {
    var r = row(g, title, desc);
    var b = swc(r.right, get, set, id);
    hintCur = "";
    return b;
  }

  // ползунок: клик или перетаскивание по дорожке, стрелки — шаг
  function sl(g, title, path, min, max, step, show, desc, get, set) {
    get = get || function () { return getP(path); };
    set = set || function (v) { setP(path, v); };
    show = show || String;
    var r = row(g, title, desc, true);
    var o = {};
    function setVal(v) {
      v = clamp(Math.round(v / step) * step, min, max);
      v = Math.round(v * 1000) / 1000;
      if (v !== get()) { set(v); save(); applyLayout(); }
      refresh();
    }
    var minus = btn(r.right, cid("DHm_", path), { width: "18px", height: "18px", borderRadius: "5px", verticalAlign: "center" },
      function () { setVal(get() - step); changed(); }, { silent: true });
    chevron(minus, "left", T.sub, 5).style.horizontalAlign = "center";
    var val = lbl(r.right, "", { fontSize: "13px", fontWeight: "bold", verticalAlign: "center", textAlign: "center", minWidth: "44px", marginLeft: "2px", marginRight: "2px" });
    var plus = btn(r.right, cid("DHp_", path), { width: "18px", height: "18px", borderRadius: "5px", verticalAlign: "center" },
      function () { setVal(get() + step); changed(); }, { silent: true });
    chevron(plus, "right", T.sub, 5).style.horizontalAlign = "center";
    var track = btn(r.r, cid("DHs_", path), { width: "100%", height: "18px", marginTop: "5px", padding: "0px 7px" },
      function () { o.setFromCursor(); changed(); },
      { nohover: true, silent: true, hover: function (b, over) { b.dhOver = over; refresh(); } });
    mk("Panel", track, "", { width: "100%", height: "4px", borderRadius: "2px", backgroundColor: T.off, verticalAlign: "center" });
    var fill = mk("Panel", track, "", { width: "0%", height: "4px", borderRadius: "2px", verticalAlign: "center" });
    var kw = mk("Panel", track, "", { width: "100%", height: "100%", flowChildren: "right" });
    var sp = mk("Panel", kw, "", { width: "0%", height: "1px" });
    var knob = mk("Panel", kw, "", { width: "14px", height: "14px", borderRadius: "7px", backgroundColor: "#ffffff", marginLeft: "-7px", verticalAlign: "center" });
    o.track = track;
    menu.sliders.push(o);
    o.setFromCursor = function () {
      var c = safe(function () { return GameUI.GetCursorPosition(); }, null);
      var pos = safe(function () { return track.GetPositionWithinWindow(); }, null);
      var w = track.actuallayoutwidth, sc = track.actualuiscale_x > 0 ? track.actualuiscale_x : G.sx;
      if (!c || !pos || !(w > 0)) return;
      var pad = 7 * sc, f = clamp((c[0] - pos.x - pad) / Math.max(1, w - 2 * pad), 0, 1);
      setVal(min + f * (max - min));
    };
    function refresh() {
      var v = get(), f = clamp((v - min) / Math.max(1e-9, max - min), 0, 1), pc = (f * 100).toFixed(1) + "%";
      txt(val, show(v));
      ss(val, "color", acc());
      ss(fill, "width", pc);
      ss(sp, "width", pc);
      ss(fill, "backgroundColor", acc());
      ss(fill, "boxShadow", al(acc(), 0.5) + " 0px 0px 6px 0px");
      ss(knob, "border", "3px solid " + acc());
      var big = track.dhOver || (drag && drag.sl === o);
      ss(knob, "boxShadow", big ? al(acc(), 0.6) + " 0px 0px 10px 1px" : "#00000080 0px 1px 3px 0px");
    }
    refresh();
    sink.push(refresh);
    hintCur = "";
    return o;
  }

  // выпадающий список
  function cbc(parent, options, get, set, id, width) {
    width = width || 160;
    var b = btn(parent, id, { width: width + "px", height: "28px", borderRadius: "7px", padding: "0px 10px", verticalAlign: "center",
      backgroundColor: T.card2, border: "1px solid " + T.line2 },
      function () { openDrop(b, options, get, function (v) { set(v); changed(); refresh(); }); });
    var l = lbl(b, "", { fontSize: "13px", color: T.text, verticalAlign: "center", width: (width - 34) + "px", textOverflow: "ellipsis", whiteSpace: "nowrap" });
    var ch = chevron(b, "down", T.sub, 6);
    ch.style.horizontalAlign = "right";
    ch.style.marginRight = "2px";
    ch.style.marginTop = "-3px";
    function refresh() {
      var v = get(), t = String(v);
      options.forEach(function (op) { if (op[0] === v) t = op[1]; });
      txt(l, t);
    }
    refresh();
    sink.push(refresh);
    b.dhLabel = l;
    return b;
  }
  function cb(g, title, path, options, desc, width) {
    var r = row(g, title, desc);
    var b = cbc(r.right, options, function () { return getP(path); }, function (v) { setP(path, v); }, cid("DHc_", path), width);
    hintCur = "";
    return b;
  }

  // цвет: квадратик, по клику палитра
  function colr(g, title, path, desc) {
    var r = row(g, title, desc);
    var b = btn(r.right, cid("DHc_", path), { width: "46px", height: "22px", borderRadius: "6px", verticalAlign: "center", border: "1px solid #ffffff30" },
      function () { openColors(b, function () { return getP(path); }, function (v) { setP(path, v); changed(); refresh(); }); });
    function refresh() {
      ss(b, "backgroundColor", getP(path));
      ss(b, "boxShadow", al(getP(path), 0.5) + " 0px 0px 9px 0px");
    }
    refresh();
    sink.push(refresh);
    hintCur = "";
    return b;
  }

  // ряд кнопок: [[текст, функция, вид, id, перестроить вкладку]]
  function bt(g, list) {
    var r = mk("Panel", g, "", { width: "100%", flowChildren: "right-wrap", paddingTop: "6px", paddingBottom: "4px" });
    list.forEach(function (x) {
      var b = pill(r, x[0], function () { x[1](); if (x[4] && menu.open) showTab(menu.tab); }, x[2], x[3]);
      b.style.marginBottom = "6px";
    });
    return r;
  }

  // фишки выбора (несколько вариантов в ряд)
  function chips(g, path, options, desc) {
    var r = mk("Panel", g, "", { width: "100%", flowChildren: "right-wrap", paddingTop: "6px", paddingBottom: "2px" });
    options.forEach(function (op) {
      hintCur = desc ? desc(op[0]) : "";
      var b = btn(r, cid("DHk_", path) + "_" + op[0], { height: "28px", padding: "0px 12px", borderRadius: "14px", marginRight: "6px", marginBottom: "6px" },
        function () { setP(path, op[0]); changed(); });
      var l = lbl(b, op[1], { fontSize: "12px", verticalAlign: "center", horizontalAlign: "center" });
      b.dhLabel = l;
      sink.push(function () {
        var act = getP(path) === op[0];
        ss(b, "backgroundColor", act ? al(acc(), 0.18) : T.card2);
        ss(b, "border", "1px solid " + (act ? acc() : T.line2));
        ss(l, "color", act ? "#ffffff" : T.sub);
        ss(l, "fontWeight", act ? "bold" : "normal");
      });
    });
    hintCur = "";
    menu.ctl.forEach(function (f) { f(); });
  }

  // ---------------- всплывающие списки ----------------
  function popAt(anchor, w, h) {
    closePop();
    var pos = safe(function () { return anchor.GetPositionWithinWindow(); }, null);
    var a = pos && isFinite(pos.x) ? toLocal(pos.x, pos.y) : [0, 0];
    var ah = anchor.actuallayoutheight > 0 ? anchor.actuallayoutheight / G.sy : 28;
    var rs = rootSize();
    var x = clamp(a[0], 0, Math.max(0, rs[0] - w)), y = a[1] + ah + 4;
    if (y + h > rs[1]) y = Math.max(0, a[1] - h - 4);
    ss(L.pop, "visibility", "visible");
    btn(L.pop, "DotaHelperPopClose", { width: "100%", height: "100%" }, closePop, { nohover: true, silent: true, hint: "" });
    var box = mk("Panel", L.pop, "DotaHelperPopBox", { width: w + "px", padding: "5px", borderRadius: "10px",
      backgroundColor: T.card2, border: "1px solid " + T.line2, boxShadow: "#000000e0 0px 12px 32px 0px",
      position: x.toFixed(1) + "px " + y.toFixed(1) + "px 0px" });
    box.hittest = true;
    return box;
  }
  function closePop() {
    if (!L.pop) return;
    clearKids(L.pop);
    ss(L.pop, "visibility", "collapse");
  }

  function openDrop(anchor, options, get, pick) {
    var w = Math.max(170, anchor.actuallayoutwidth > 0 ? anchor.actuallayoutwidth / G.sx : 170);
    var box = popAt(anchor, w, options.length * 30 + 10);
    box.style.flowChildren = "down";
    var cur = get();
    options.forEach(function (op) {
      var sel = op[0] === cur;
      var it = btn(box, "DHopt_" + op[0], { width: "100%", height: "30px", borderRadius: "6px", padding: "0px 10px", flowChildren: "right",
        backgroundColor: sel ? al(acc(), 0.15) : "#00000000" }, function () { closePop(); pick(op[0]); },
        { nohover: true, hint: "", hover: function (b, over) { if (!sel) ss(b, "backgroundColor", over ? "#ffffff0d" : "#00000000"); } });
      lbl(it, op[1], { fontSize: "13px", color: sel ? acc() : T.text, fontWeight: sel ? "bold" : "normal", verticalAlign: "center", width: "fill-parent-flow(1.0)" });
      if (sel) mk("Panel", it, "", { width: "6px", height: "6px", borderRadius: "3px", backgroundColor: acc(), verticalAlign: "center",
        boxShadow: acc() + " 0px 0px 6px 0px" });
    });
  }

  var PALETTE = ["#5b8cff", "#3ea6ff", "#00d1ff", "#00e5c0", "#3ddc97", "#a3e635",
    "#ffd54f", "#ffb74d", "#ff8a50", "#ff5468", "#ff4081", "#e040fb",
    "#b388ff", "#7c4dff", "#536dfe", "#90a4ae", "#cfd8dc", "#ffffff"];
  function openColors(anchor, get, pick) {
    var box = popAt(anchor, 6 * 30 + 10, 3 * 30 + 10);
    box.style.flowChildren = "right-wrap";
    var cur = String(get()).toLowerCase();
    PALETTE.forEach(function (c) {
      var sel = c === cur;
      btn(box, "DHcol_" + c.substr(1), { width: "24px", height: "24px", margin: "3px", borderRadius: "7px", backgroundColor: c,
        border: sel ? "2px solid #ffffff" : "1px solid #ffffff26", boxShadow: sel ? c + " 0px 0px 10px 0px" : NOSHADOW },
        function () { closePop(); pick(c); }, { hint: "" });
    });
  }

  // ---------------- пресеты ----------------
  var PRESETS = [
    ["min", "Минимум", "Только руны, Рошан и враги на миникарте. Без трейла и эффектов"],
    ["std", "Стандарт", "Всё как после установки"],
    ["all", "Всё включено", "Все таймеры, все эффекты и трейл «Радужная лента»"]
  ];
  function applyPreset(id) {
    var keep = { menuKey: S.menuKey, ui: clone(S.ui), map: clone(S.map), accept: clone(S.accept) };
    var s = loadDefaultsOnly();
    if (id === "min") {
      ["pull", "stack", "daynight", "lotus", "tormentor"].forEach(function (k) { s.timers[k].on = false; });
      s.fx.trail = "off"; s.fx.ripples = false; s.fx.killFx = false; s.fx.deathFx = false; s.fx.levelFx = false;
      s.hero.ult = false; s.hero.items = false; s.hero.midas = false; s.hero.skillPoints = false; s.hero.lhGoal = 0;
      keep.ui.watermark = false;
    } else if (id === "all") {
      for (var k in s.timers) s.timers[k].on = true;
      s.fx.trail = "rainbow"; s.fx.trailGlow = true; s.enemies.mia = true;
      keep.ui.watermark = true; keep.ui.timers = true; keep.ui.toasts = true;
    }
    s.menuKey = keep.menuKey; s.ui = keep.ui; s.map = keep.map; s.accept = keep.accept;
    S = s;
    changed();
  }
  function presetGroup(col) {
    var g = group(col, "Пресеты");
    PRESETS.forEach(function (p) {
      var r = row(g, p[1], p[2]);
      lbl(r.title.GetParent(), p[2], { fontSize: "11px", color: T.dim, marginTop: "1px", width: "100%" });
      pill(r.right, "Применить", function () { applyPreset(p[0]); if (menu.open) showTab(menu.tab); }, p[0] === "std" ? "ghost" : "ghost", "DotaHelperPreset_" + p[0],
        { height: "26px", padding: "0px 12px", marginRight: "0px" });
      hintCur = "";
    });
    return g;
  }

  function sec(v) { return v + " с"; }
  function pct(v) { return v + "%"; }
  function px(v) { return v + " px"; }
  function anyOn(ids) { return ids.some(function (k) { return S.timers[k].on; }); }
  function setAll(ids, v) { ids.forEach(function (k) { S.timers[k].on = v; }); }
  var RUNES = ["bounty", "water", "power", "wisdom"];

  // ---------------- вкладки ----------------
  function tabHome(a, b) {
    var g = group(a, "Статус");
    kv(g, "Стадия", function () { return (STAGES[M.state] || ("код " + M.state)) + (M.paused ? " · пауза" : ""); });
    kv(g, "Игровое время", function () { return M.clock === null ? "ещё не идёт" : fmt(M.clock); });
    kv(g, "Режим", modeText);
    kv(g, "Сторона", function () { return M.team === 2 ? "Свет" : M.team === 3 ? "Тьма" : "зритель"; });
    kv(g, "Таймеры", function () { return timersActive() ? "работают" : "выключены на этой карте"; });

    var q = group(a, "Быстрые переключатели");
    swF(q, "Таймеры рун", function () { return anyOn(RUNES); }, function (v) { setAll(RUNES, v); }, "Все руны разом: богатства, водяные, силовая, мудрости");
    swF(q, "Отводы и стаки", function () { return anyOn(["pull", "stack"]); }, function (v) { setAll(["pull", "stack"], v); }, "Подсказки про отвод крипов и стак лагеря");
    sw(q, "Таймер Рошана", "roshan.on", "Окно возрождения Рошана и Аегис");
    sw(q, "Враги на миникарте", "enemies.lastSeen", "Серая иконка там, где ты последний раз видел врага");
    sw(q, "Оповещения", "ui.toasts", "Карточки с обратным отсчётом");
    sw(q, "Звуки", "sound", "Все звуки мода");
    sw(q, "Авто-принятие матча", "accept.on", "Само нажимает «Принять», когда игра найдена");

    presetGroup(b);
    var l = group(b, "Расположение");
    para(l, "Окна таймеров, оповещения, водяной знак и отсчёт можно перетащить мышью куда угодно.");
    bt(l, [["Переместить элементы", function () { setEdit(true, true); }, "accent", "DotaHelperEditBtn"],
      ["Сбросить", resetPositions, "ghost"]]);
    var h = group(b, "Подсказка");
    para(h, "Меню открывается клавишей " + keyName(S.menuKey) + (S.menuChord ? ", зажатыми Ctrl+Alt" : "") +
      ", кнопкой «Меню» на экране или кликом по заголовку окна таймеров. Клавишу можно сменить в разделе «Конфиг».");
  }

  function tabTimers(a, b) {
    DH_TIMER_DEFS.forEach(function (d, i) {
      var t = S.timers[d.id], p = "timers." + d.id;
      var g = group(i % 2 ? b : a, d.label, { color: d.color, path: p + ".on" });
      if (d.hint) para(g, "Подсказка показывается " + d.hint + ".");
      sw(g, "Звук", p + ".sound", "Звук, когда появляется карточка и в момент события");
      sl(g, "Предупредить за", p + ".lead", 0, 60, 1, sec, "За сколько секунд до события показать карточку");
      sl(g, t.interval > 0 ? "Первый раз" : "Время", p + ".start", 0, 1800, 15, fmt, "Время на игровых часах, когда событие случится впервые");
      if (t.interval > 0) sl(g, "Повтор каждые", p + ".interval", 15, 1800, 15, fmt, "Как часто событие повторяется");
    });
    var g = group(DH_TIMER_DEFS.length % 2 ? b : a, "Общее");
    sw(g, "Звуки мода", "sound", "Все звуки Dota Helper разом");
    sw(g, "Таймеры на любых картах", "allMaps", "На кастомных картах таймеры по умолчанию выключены: там свои правила");
    sw(g, "Отсчёт 3-2-1 перед руной", "fx.bigCountdown", "Большие цифры по центру экрана");
    sw(g, "Вспышка по краям экрана", "fx.edgeFlash", "Цветная вспышка в момент спавна руны");
    para(g, "Тайминги меняются от патча к патчу. Если что-то не совпадает, поправь ползунками.");
    bt(g, [["Вернуть тайминги по умолчанию", function () { S.timers = loadDefaultsOnly().timers; changed(); }, "danger", null, true]]);
  }

  function tabRoshan(a, b) {
    var g = group(a, "Рошан", { color: "#ef5350", path: "roshan.on" });
    para(g, "Таймер запускается сам, когда игра сообщает о смерти Рошана. Если не сработало, нажми «Рошан убит».");
    sl(g, "Возрождение от", "roshan.min", 60, 1800, 15, fmt, "Самое раннее возрождение после смерти");
    sl(g, "Возрождение до", "roshan.max", 60, 1800, 15, fmt, "Самое позднее возрождение после смерти");
    sl(g, "Аегис исчезает через", "roshan.aegis", 60, 900, 15, fmt, "Сколько живёт Аегис после убийства Рошана");
    bt(g, [["Рошан убит сейчас", function () { roshanKilled(M.clock, true); }, "danger", "DotaHelperRoshanMenu"],
      ["Сбросить", roshanReset, "ghost"]]);
    var t = group(b, "Торментор", { color: "#7986cb" });
    sl(t, "Возрождается через", "roshan.tormentor", 60, 1800, 30, fmt, "Время после убийства Торментора");
    bt(t, [["Торментор убит", function () { tormentorKilled(M.clock); }, "ghost"]]);
    var n = group(b, "Сейчас");
    kv(n, "Рошан", function () { return roshanKilledAt === null ? "не отмечен" : "убит в " + fmt(roshanKilledAt); });
    kv(n, "Окно возрождения", function () {
      return roshanKilledAt === null ? "—" : fmt(roshanKilledAt + S.roshan.min) + " – " + fmt(roshanKilledAt + S.roshan.max);
    });
    kv(n, "Аегис", function () { return oneshots.aegis ? "до " + fmt(oneshots.aegis.at[0]) : "—"; });
  }

  function tabEnemies(a, b) {
    var g = group(a, "Последнее место", { path: "enemies.lastSeen" });
    para(g, "Когда враг уходит в туман, на миникарте остаётся его серая иконка и секундомер. Это только то, что ты уже видел.");
    sw(g, "Секундомер под иконкой", "enemies.counter", "Сколько секунд назад видели врага");
    sl(g, "Убирать иконку через", "enemies.forget", 30, 900, 30, fmt, "После этого место уже неактуально");
    sl(g, "Размер иконки", "enemies.iconSize", 14, 48, 2, px, "Размер иконки героя на миникарте");
    sl(g, "Непрозрачность", "enemies.opacity", 20, 100, 5, pct, "Насколько заметна иконка");
    var l = group(a, "Список и оповещения");
    sw(l, "Окно «Пропали из вида»", "enemies.list", "Отдельное окно со списком врагов, которых не видно");
    sw(l, "Карточка «Нет на карте»", "enemies.mia", "Оповещение, если враг пропал с линии");
    sl(l, "Через сколько секунд", "enemies.miaSec", 3, 60, 1, sec, "Сколько секунд врага не видно, прежде чем показать карточку");

    var k = group(b, "Калибровка миникарты", { path: "map.calibrate", hint: "Показать квадраты вышек и героя для проверки" });
    para(k, "Включи: на миникарте появятся голубые квадраты на месте вышек и зелёный на месте героя. Двигай ползунки, пока они не лягут на значки игры.");
    kv(k, "Миникарта", function () { return mm ? "найдена, " + Math.round(mm.w) + "×" + Math.round(mm.h) : "не найдена"; });
    kv(k, "Границы карты", function () { return MAPB.src; });
    sl(k, "Масштаб по X", "map.scaleX", 50, 150, 1, pct, "Растянуть или сжать по горизонтали");
    sl(k, "Масштаб по Y", "map.scaleY", 50, 150, 1, pct, "Растянуть или сжать по вертикали");
    sl(k, "Сдвиг вправо", "map.offX", -20, 20, 0.5, pct, "Сдвиг всех иконок по горизонтали");
    sl(k, "Сдвиг вниз", "map.offY", -20, 20, 0.5, pct, "Сдвиг всех иконок по вертикали");
    bt(k, [["Сбросить калибровку", function () { S.map = clone(DH_DEFAULTS.map); S.map.calibrate = true; changed(); }, "ghost", null, true]]);
    var d = group(b, "Отладка");
    sw(d, "Причина под иконкой", "enemies.debug", "Показывает, как скрипт понимает видимость врага");
    kv(d, "Отслеживается", function () {
      var n = 0, seen = 0, dead = 0;
      for (var x in E) { n++; if (E[x].seen) seen++; if (E[x].dead) dead++; }
      return n + " · видно " + seen + " · мертвы " + dead;
    });
  }

  function tabHero(a, b) {
    var g = group(a, "Способности и предметы");
    sw(g, "Ульта готова", "hero.ult", "Карточка, когда ультимейт откатился");
    sw(g, "Предмет откатился", "hero.items", "BKB, Refresher и другие предметы с долгим откатом");
    sl(g, "Откат от", "hero.itemMinCd", 5, 180, 5, sec, "Сообщать только о предметах с таким откатом и дольше");
    sw(g, "Мидас простаивает", "hero.midas", "Напоминание, если Мидас готов дольше 20 секунд");
    var r = group(a, "Напоминания");
    sw(r, "Нет телепорта", "hero.tp", "Напоминать купить ТП, начиная с 1:30");
    sl(r, "Напоминать раз в", "hero.tpEvery", 15, 600, 15, sec, "Как часто повторять напоминание о ТП");
    sw(r, "Очко навыка не вложено", "hero.skillPoints", "Если свободное очко висит дольше 12 секунд");
    sw(r, "Карточка при смерти", "hero.death", "Время возрождения и есть ли байбек");
    var s = group(b, "Экран");
    sl(s, "Красная рамка при HP ниже", "hero.lowHp", 0, 80, 5, function (v) { return v ? v + "%" : "выкл"; }, "Края экрана пульсируют красным. 0 — выключить");
    var f = group(b, "Фарм");
    sl(f, "Ластхитов к 10:00", "hero.lhGoal", 0, 120, 5, function (v) { return v ? String(v) : "выкл"; }, "План по ластхитам в окне таймеров. 0 — выключить");
    kv(f, "Сейчас", function () {
      var lp = localPlayer();
      return safe(function () { return Players.GetLastHits(lp) + " / " + Players.GetDenies(lp); }, "—");
    });
  }

  function tabInterface(a, b) {
    var t = group(a, "Тема");
    colr(t, "Акцентный цвет", "ui.accent", "Цвет переключателей, рамок и подсветки");
    sl(t, "Непрозрачность меню", "ui.menuOpacity", 60, 100, 1, pct, "Насколько сквозь меню видно игру");
    sl(t, "Размер меню", "ui.menuScale", 70, 130, 5, pct, "Масштаб всего меню");
    sl(t, "Непрозрачность окон", "ui.winOpacity", 40, 100, 2, pct, "Фон окон таймеров, пропавших врагов и водяного знака");
    var l = group(a, "Расположение");
    para(l, "Нажми «Переместить» и тяни окна мышью. Позиции сохраняются, пока открыта Dota.");
    bt(l, [["Переместить элементы", function () { setEdit(true, true); }, "accent", "DotaHelperEditBtn"],
      ["Сбросить расположение", resetPositions, "ghost"]]);
    sw(l, "Привязка к краям и центру", "ui.snap", "Окно прилипает к краям и центру экрана, когда его тянешь");
    var w = group(a, "Водяной знак", { path: "ui.watermark" });
    para(w, "Плашка с часами игры, днём или ночью и твоим K/D/A.");
    sl(w, "Размер", "ui.size.watermark", 60, 150, 5, pct, "Масштаб водяного знака");

    var tw = group(b, "Окно таймеров", { path: "ui.timers" });
    sl(tw, "Строк", "ui.timersRows", 1, 10, 1, String, "Сколько ближайших событий показывать");
    sw(tw, "Полоски прогресса", "ui.timerBars", "Тонкая полоска под каждым таймером");
    sl(tw, "Размер", "ui.size.timers", 60, 150, 5, pct, "Масштаб окна таймеров");
    var m = group(b, "Пропавшие враги", { path: "enemies.list" });
    sl(m, "Размер", "ui.size.missing", 60, 150, 5, pct, "Масштаб окна пропавших врагов");
    var c = group(b, "Отсчёт по центру");
    sl(c, "Размер", "ui.size.center", 60, 150, 5, pct, "Масштаб больших цифр 3-2-1 и надписей");
    var gr = group(b, "Кнопка «Меню»", { path: "ui.gear" });
    para(gr, "Кнопка на экране: открывает и закрывает меню. Перетащить её можно в режиме «Расположение».");
    sl(gr, "Размер", "ui.size.gear", 60, 150, 5, pct, "Масштаб кнопки");
  }

  function tabAlerts(a, b) {
    var g = group(a, "Карточки", { path: "ui.toasts" });
    para(g, "Карточка появляется заранее, считает секунды до события, в момент события загорается и уезжает.");
    sl(g, "Сколько карточек сразу", "ui.toastMax", 1, 8, 1, String, "Лишние уходят: сначала простые сообщения, потом таймеры");
    sl(g, "Размер", "ui.size.toasts", 60, 150, 5, pct, "Масштаб карточек");
    sw(g, "Звуки", "sound", "Звуки мода");
    bt(g, [["Показать пример", function () {
      note("demo@" + wall(), "Руны богатства", "так выглядит оповещение", "#f5c542", 4, "rune");
      note("demo2@" + wall(), "Ульта готова", "можно драться", "#ffca28", 4, "");
    }, "accent", "DotaHelperToastTest"]]);
    para(g, "Карточки видны, когда идёт игра. Место на экране меняется в «Интерфейс → Переместить».");
    var e = group(b, "Эффекты экрана");
    sw(e, "Вспышка по краям", "fx.edgeFlash", "Цветная вспышка в момент спавна руны и события");
    sw(e, "Отсчёт 3-2-1 перед руной", "fx.bigCountdown", "Большие цифры по центру экрана");
    sw(e, "Убийство", "fx.killFx", "Золотая вспышка и серии ДВОЙНОЕ, ТРОЙНОЕ…");
    sw(e, "Смерть", "fx.deathFx", "Серая вспышка, когда ты погиб");
    sw(e, "Новый уровень", "fx.levelFx", "Голубая вспышка и надпись УРОВЕНЬ");
    var t = group(b, "Проверить");
    bt(t, [["Вспышка", function () { flash(acc(), 0.9, 1); }, "ghost"],
      ["Отсчёт", function () { centerFx("3", "#f5c542", 0.9, 120, "руны богатства"); }, "ghost"],
      ["Убийство", function () { onKill(1); }, "ghost"],
      ["Уровень", function () { centerFx("УРОВЕНЬ 7", "#40c4ff", 1.2, 64); flash("#40c4ff", 0.8, 0.7); }, "ghost"]]);
  }

  function tabCursor(a, b) {
    var g = group(a, "Трейл");
    cb(g, "Вид", "fx.trail", TRAILS, "Эффект за курсором мыши");
    sl(g, "Длина", "fx.trailLen", 4, 40, 1, String, "Длина хвоста. Для частиц не важна");
    sl(g, "Размер", "fx.trailSize", 4, 32, 1, px, "Толщина линии или размер частиц");
    colr(g, "Цвет", "fx.trailColor", "Основной цвет трейла");
    sw(g, "Радуга", "fx.trailRainbow", "Цвет плавно переливается по кругу");
    sw(g, "Свечение", "fx.trailGlow", "Мягкий ореол вокруг трейла. На слабом ПК лучше выключить");
    var c = group(a, "Клики");
    sw(c, "Круги при клике", "fx.ripples", "Левая кнопка — цвет трейла, правая — зелёный");
    var k = group(b, "Быстрый выбор");
    var DESC = { off: "Без трейла", comet: "Белая голова и цветной хвост из точек", neon: "Точки со свечением",
      ribbon: "Гладкая лента, тянется за мышью", rainbow: "Лента из шести цветных полос", spring: "Шарики на пружинках свисают с курсора",
      ring: "Кольцо догоняет курсор с задержкой", fairy: "Разноцветная пыльца осыпается вниз", bubbles: "Пузыри всплывают и растут",
      snow: "Снежинки падают из-под курсора", sparks: "Искры разлетаются при движении" };
    chips(k, "fx.trail", TRAILS, function (id) { return DESC[id]; });
    para(k, "Наведи на вариант, чтобы прочитать описание. Трейл работает и поверх меню: попробуй сразу.");
    var i = group(b, "Откуда трейлы");
    para(i, "Лента, пружинка, кольцо, пыльца, пузыри и снег переложены с библиотеки cursor-effects Тима Холмана (лицензия MIT) на панели Dota.");
  }

  function tabMatch(a, b) {
    var g = group(a, "Матч");
    kv(g, "Стадия", function () { return (STAGES[M.state] || ("код " + M.state)) + (M.paused ? " · ПАУЗА" : ""); });
    kv(g, "Игровое время", function () { return M.clock === null ? "ещё не идёт" : fmt(M.clock); });
    kv(g, "Время суток", function () { return safe(function () { return Game.IsDayTime(); }, true) ? "день" : "ночь"; });
    kv(g, "Режим", modeText);
    kv(g, "Карта", function () { return M.map || "?"; });
    kv(g, "Игроков в командах", function () { return M.players + (M.bots ? " (ботов " + M.bots + ")" : ""); });
    kv(g, "Таймеры", function () { return timersActive() ? "работают" : "выключены (нестандартная карта)"; });
    var p = group(b, "Игрок");
    kv(p, "Сторона", function () { return M.team === 2 ? "Свет (Radiant)" : M.team === 3 ? "Тьма (Dire)" : "нет (зритель)"; });
    kv(p, "Герой", function () { var h = myHero(); return h < 0 ? "ещё не выбран" : heroDisplayName(Entities.GetUnitName(h)); });
    var lp = function () { return localPlayer(); };
    kv(p, "Уровень", function () { return safe(function () { return Players.GetLevel(lp()); }, "?"); });
    kv(p, "K / D / A", function () { return safe(function () { return Players.GetKills(lp()) + " / " + Players.GetDeaths(lp()) + " / " + Players.GetAssists(lp()); }, "?"); });
    kv(p, "Ластхиты / денаи", function () { return safe(function () { return Players.GetLastHits(lp()) + " / " + Players.GetDenies(lp()); }, "?"); });
    kv(p, "GPM / XPM", function () {
      return safe(function () { return Math.round(Players.GetGoldPerMin(lp())) + " / " + Math.round(Players.GetXPPerMin(lp())); }, "?");
    });
    kv(p, "Золото", function () { return safe(function () { return Players.GetGold(lp()); }, "?"); });
    var s = group(b, "Состояние скрипта");
    kv(s, "Сбросов состояния", function () { return M.resets; });
    kv(s, "Последний сброс", function () { return M.lastReset || "—"; });
    bt(s, [["Сбросить состояние матча", function () { resetMatch("вручную"); }, "danger"]]);
  }

  function tabAccept(a, b) {
    var g = group(a, "Авто-принятие", { path: "accept.on" });
    para(g, "Когда игра найдена, мод сам нажмёт «Принять» через заданное время. В окне поиска будет отсчёт и кнопка «Отмена».");
    sl(g, "Задержка", "accept.delay", 0, 30, 1, function (v) { return v ? v + " с" : "сразу"; }, "Сколько секунд ждать перед нажатием");
    var w = group(b, "Важно");
    para(w, "Если ты отошёл от компьютера, а матч принят, за неявку дадут штраф.");
    para(w, "Эти настройки действуют, пока открыта Dota. Постоянное значение задаётся в Minify: шестерёнка у мода Dota Helper HUD, потом «Пропатчить».");
    para(w, "Если в Minify включён ещё и мод Auto Accept Match, выключи один из двух.");
  }

  function tabConfig(a, b) {
    var g = group(a, "Как открыть меню");
    cb(g, "Клавиша", "menuKey", KEYS, "Клавиша, которая открывает и закрывает это меню", 140);
    sw(g, "Ctrl + Alt (зажать)", "menuChord", "Зажми Ctrl и Alt на полсекунды, и меню откроется. Запасной способ, если клавиша не ловится");
    sw(g, "Кнопка «Меню» на экране", "ui.gear", "Её можно перетащить: «Расположение» вверху меню");
    kv(g, "Сработало", function () { var s = getShared(); return s.keyHow || "ещё ни разу"; });
    kv(g, "Ловля клавиши", function () {
      return (hotkey.global ? "глобально" : "") + (hotkey.global && hotkey.panel ? " + " : "") + (hotkey.panel ? "панель" : "") ||
        "не удалось";
    });
    para(g, "Если клавиша не срабатывает, выбери другую или открывай меню кнопкой на экране и через Ctrl+Alt. Ещё можно один раз ввести в консоли Dota команду ниже: привязка сохранится.");
    kv(g, "Команда", function () { return "bind \"" + S.menuKey + "\" \"" + CMD + "\""; });
    presetGroup(a);
    var i = group(b, "О моде");
    kv(i, "Версия", function () { return DH_VERSION; });
    kv(i, "Настройки из Minify", function () { return minifyLoaded ? "загружены" : "не найдены"; });
    para(i, "Мод только показывает подсказки: ничего не нажимает за тебя (кроме «Принять» в окне поиска, если включено) и не отдаёт приказы. Про врагов знает только то, что ты уже видел.");
    para(i, "Valve официально не поддерживает моды интерфейса. За VPK-моды банов не было, но гарантий нет.");
    var r = group(b, "Сброс");
    para(r, "Вернуть все настройки к значениям после установки (с учётом настроек Minify).");
    bt(r, [["Сбросить все настройки", function () { S = loadDefaultsOnly(); changed(); }, "danger", "DotaHelperResetAll", true]]);
  }

  var TABF = { home: tabHome, timers: tabTimers, roshan: tabRoshan, enemies: tabEnemies, hero: tabHero,
    interface: tabInterface, alerts: tabAlerts, cursor: tabCursor, match: tabMatch, accept: tabAccept, config: tabConfig };

  function loadDefaultsOnly() { var s = clone(DH_DEFAULTS); applyMinifyDefaults(s); return s; }

  // ---------------- клавиша меню ----------------
  // Ловим клавишу сразу несколькими способами, хоть один да сработает:
  //  1) $.RegisterKeyBind на своей панели, на HUD и в глобальном контексте (""): так ловят
  //     клавиши другие моды интерфейса Dota и Deadlock;
  //  2) консольная команда dota_helper_menu: Game.CreateCustomKeyBind (работает в кастомках)
  //     или bind в консоли;
  //  3) зажатые Ctrl+Alt (опрос GameUI.IsControlDown / IsAltDown).
  // Одно нажатие может прийти по нескольким путям сразу: повтор в течение 0.3 с отбрасываем.
  // Обработчик берёт toggleMenu из общего объекта, поэтому после перезагрузки HUD
  // старые привязки открывают меню нового экземпляра.
  function keyCode(k) { for (var i = 0; i < KEYS.length; i++) if (KEYS[i][0] === k) return KEYS[i][2]; return null; }

  function menuKeyPressed(k, how) {
    var s = getShared();
    if (k && s.menuKey !== k) return;
    var t = Date.now();
    if (s.lastKeyAt && t - s.lastKeyAt < 300) return;
    s.lastKeyAt = t;
    s.keyHow = how;
    if (s.toggleMenu) s.toggleMenu();
  }
  function keyHandler(k, how) {
    return function () { try { menuKeyPressed(k, how); } catch (e) { $.Msg("[DotaHelper] меню: " + e); } };
  }

  // Panorama не умеет снимать привязку, поэтому каждая клавиша привязывается один раз,
  // а обработчик срабатывает, только пока она выбрана в настройках.
  function bindPanoramaKey(k) {
    var code = keyCode(k);
    if (!code || hotkey.keys[k]) return;
    hotkey.keys[k] = true;
    var name = keyName(k);
    try { $.RegisterKeyBind(ctx, code, keyHandler(k, name)); hotkey.panel = true; }
    catch (e) { logErr("RegisterKeyBind " + code + " (панель)", e); }
    if (hud && hud !== ctx) {
      try { $.RegisterKeyBind(hud, code, keyHandler(k, name)); hotkey.panel = true; }
      catch (e) { logErr("RegisterKeyBind " + code + " (HUD)", e); }
    }
    try { $.RegisterKeyBind("", code, keyHandler(k, name)); hotkey.global = true; }
    catch (e) { logErr("RegisterKeyBind " + code + " (глобально)", e); }
  }

  function registerHotkey() {
    shared.toggleMenu = toggleMenu;
    shared.menuKey = S.menuKey;
    bindPanoramaKey(S.menuKey);
    if (!hotkey.cmd) {
      if (shared.cmdRegistered) hotkey.cmd = true;
      else {
        try {
          Game.AddCommand(CMD, keyHandler(null, "консоль"), "Dota Helper: открыть или закрыть меню", 0);
          shared.cmdRegistered = true;
          hotkey.cmd = true;
        } catch (e) { logErr("AddCommand", e); }
      }
    }
    if (hotkey.boundKey !== S.menuKey) {
      try { Game.CreateCustomKeyBind(S.menuKey, CMD); hotkey.bind = true; hotkey.boundKey = S.menuKey; }
      catch (e) { hotkey.bind = false; logErr("CreateCustomKeyBind", e); }
    }
  }

  // Ctrl+Alt: зажать на 0.3 с, срабатывает один раз за нажатие.
  function chordStep(now) {
    var on = S.menuChord && !!safe(function () { return GameUI.IsControlDown() && GameUI.IsAltDown(); }, false);
    if (!on) { hotkey.chordT = 0; hotkey.chordFired = false; return; }
    if (!hotkey.chordT) hotkey.chordT = now;
    if (!hotkey.chordFired && now - hotkey.chordT >= 0.3) { hotkey.chordFired = true; menuKeyPressed(null, "Ctrl+Alt"); }
  }

  // ---------------- главный цикл ----------------
  var geoAt = -1, mmAt = -1;

  function alive() { return ctx.IsValid() && root && root.IsValid(); }

  function stop() {
    if (root && root.IsValid()) root.DeleteAsync(0);
    subs.forEach(function (h) { try { GameEvents.Unsubscribe(h); } catch (e) { /* уже нет */ } });
    subs = [];
  }

  function step() {
    var now = wall();
    updateMatch();
    var clock = M.clock;
    if (now - geoAt > 0.5) { geoAt = now; updateGeometry(); placeAll(); if (menu.open) placeMenu(); }
    if (now - mmAt > 0.5) { mmAt = now; placeMinimap(); detectBounds(); }
    if (clock !== null) {
      tickTimers(clock);
      if (!M.spectator) checkHero(clock);
      else H.lowHp = 0;
    } else {
      prevClock = null;
      H.lowHp = 0;
    }
    if (clock !== null && !M.spectator && (S.enemies.lastSeen || S.enemies.list || S.enemies.mia)) trackEnemies(clock);
    updateCards(clock);
    updateWindows(clock);
    updateMarkers(clock);
    if (menu.open) menu.live.concat(menu.always).forEach(function (f) { try { f(); } catch (e) { logErr("меню", e); } });
  }

  function loop() {
    if (!alive()) { stop(); return; }   // интерфейс перезагрузился: этот экземпляр останавливается
    try { step(); } catch (e) { logErr("цикл", e); }
    $.Schedule(0.1, loop);
  }

  function fxLoop() {
    if (!alive()) return;
    try { fxStep(); } catch (e) { logErr("эффекты", e); }
    $.Schedule(0.016, fxLoop);
  }

  function subscribe(name, fn) {
    try { subs.push(GameEvents.Subscribe(name, function (ev) { try { fn(ev); } catch (e) { logErr(name, e); } })); }
    catch (e) { logErr("Subscribe " + name, e); }
  }

  function start() {
    build();
    registerHotkey();
    subscribe("dota_roshan_kill", function () { roshanKilled(M.clock, false); });
    subscribe("dota_miniboss_kill", function () { tormentorKilled(M.clock); });
    updateGeometry();
    $.Msg("[DotaHelper] загружен v" + DH_VERSION + " · клавиша " + keyName(S.menuKey) + ": " +
      (hotkey.global ? "глобально" : (hotkey.panel ? "панель" : "нет")) + " · команда " + CMD + ": " + (hotkey.cmd ? "да" : "нет") +
      " · Ctrl+Alt: " + (S.menuChord ? "да" : "нет") + " · настройки Minify: " + (minifyLoaded ? "да" : "нет"));
    loop();
    fxLoop();
  }

  return {
    start: start,
    // для тестов
    _occurrencesBetween: occurrencesBetween, _nextOccurrence: nextOccurrence, _fmt: fmt, _fmtAgo: fmtAgo,
    _zoneOf: zoneOf, _inSafelane: inSafelane, _mapKindOf: mapKindOf, _hsl: hsl,
    _cards: function () { return cards; }, _oneshots: function () { return oneshots; },
    _roshanKilled: roshanKilled, _settings: function () { return S; }, _enemies: function () { return E; },
    _match: function () { return M; }, _menu: function () { return menu; }, _fx: function () { return FX; },
    _toggleMenu: toggleMenu, _bounds: function () { return MAPB; }, _minimap: function () { return mm; },
    _hotkey: function () { return hotkey; }, _edit: function () { return edit; }, _drag: function () { return drag; },
    _el: function () { return L.el; }, _applyPreset: applyPreset, _rootSize: rootSize, _shared: function () { return shared; }
  };
})();

DH.start();
