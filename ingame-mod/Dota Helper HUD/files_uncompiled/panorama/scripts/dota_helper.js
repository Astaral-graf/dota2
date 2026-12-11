"use strict";
// Dota Helper HUD v2: меню на Delete, таймеры, эффекты, последнее место врагов на миникарте.
//
// Что скрипт НЕ делает: не нажимает клавиши, не отдаёт приказы, не читает память игры.
// Про врагов он знает только то, что игра уже показала тебе на экране: пока враг в тумане,
// сервер не присылает клиенту его координаты. Скрипт запоминает место, где ты видел героя
// последним, и считает секунды. Дополнительно он сверяет координаты с радиусом обзора
// союзников и не записывает точку, которую союзники видеть не могли.

var DH_VERSION = "2.0.0";

// ===================== НАСТРОЙКИ ПО УМОЛЧАНИЮ =====================
// В игре всё это меняется в меню: Delete (или кнопка DOTA HELPER слева).
// Часть значений по умолчанию задаётся в Minify, в настройках мода (шестерёнка).
var DH_DEFAULTS = {
  menuKey: "DEL",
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
    trail: "comet", trailLen: 18, trailSize: 14, trailColor: "#4fc3f7",
    ripples: true, edgeFlash: true, bigCountdown: true,
    killFx: true, deathFx: true, levelFx: true
  },
  ui: { panel: true, panelRows: 6, panelTop: 30, cardsSide: "right", cardsTop: 17, gearButton: true },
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
  var TRAILS = [["off", "Выкл"], ["comet", "Комета"], ["neon", "Неон"], ["rainbow", "Радуга"], ["sparks", "Искры"]];
  var COLORS = ["#4fc3f7", "#ff4081", "#ffd54f", "#69f0ae", "#b388ff", "#ff6e40", "#ffffff"];
  var KEYS = [["DEL", "Delete"], ["INS", "Insert"], ["HOME", "Home"], ["END", "End"], ["PGUP", "Page Up"], ["PGDN", "Page Down"]];
  var TABS = [["timers", "Таймеры"], ["visual", "Эффекты"], ["enemies", "Враги и карта"], ["hero", "Герой"],
    ["match", "Матч"], ["accept", "Авто-принятие"], ["about", "О моде"]];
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
  var menu = { open: false, tab: "timers", win: null, content: null, tabs: {}, live: [] };
  var hotkey = { cmd: false, bind: false };
  var subs = [];
  var FX = { pts: [], dots: [], sparks: [], rings: [], mouse: [false, false], center: null,
    flashes: [], last: 0, lastCur: null, neon: false };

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

  // ---------------- построение интерфейса ----------------
  function apply(p, style) { for (var k in style) p.style[k] = style[k]; return p; }
  function ss(p, k, v) {
    if (!p.dhs) p.dhs = {};
    if (p.dhs[k] !== v) { p.dhs[k] = v; p.style[k] = v; }
  }
  function mk(type, parent, id, style) {
    var p = $.CreatePanel(type, parent, id || "");
    p.hittest = false;
    return apply(p, style || {});
  }
  function lbl(parent, text, style) { var l = mk("Label", parent, "", style); l.text = text; return l; }

  function btn(parent, id, text, fn, style, lstyle) {
    var b = $.CreatePanel("Button", parent, id || "");
    b.hittest = true;
    apply(b, { backgroundColor: "#262c38", borderRadius: "4px", padding: "4px 10px", marginRight: "6px", verticalAlign: "center" });
    apply(b, style || {});
    var l = mk("Label", b, "", { fontSize: "15px", color: "#e8ecf3", horizontalAlign: "center", verticalAlign: "center", textAlign: "center" });
    apply(l, lstyle || {});
    l.text = text;
    b.dhLabel = l;
    b.SetPanelEvent("onactivate", function () {
      sound("click");
      try { fn(b); } catch (e) { logErr("кнопка", e); }
    });
    b.SetPanelEvent("onmouseover", function () { b.style.brightness = "1.5"; });
    b.SetPanelEvent("onmouseout", function () { b.style.brightness = "1"; });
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

  function build() {
    hud = findHud();
    var old = hud.FindChildTraverse("DotaHelperRoot");
    if (old) old.DeleteAsync(0);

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

    L.center = mk("Label", root, "DotaHelperCenter", {
      horizontalAlign: "center", verticalAlign: "top", marginTop: "22%", fontSize: "110px", fontWeight: "bold",
      color: "#ffffff", textAlign: "center", opacity: "0", textShadow: "0px 0px 12px 3.0 #000000"
    });

    L.mm = mk("Panel", root, "DotaHelperMinimap", { width: "10px", height: "10px" });
    L.mm.hittestchildren = false;

    L.cards = mk("Panel", root, "DotaHelperCards", { width: "360px", height: "fit-children", flowChildren: "down" });
    L.cards.hittestchildren = false;

    buildPanel();

    L.gear = btn(root, "DotaHelperGear", "DH", toggleMenu, {
      horizontalAlign: "left", marginLeft: "16px", backgroundColor: "#0e1116dd", border: "1px solid #3a4150",
      padding: "4px 8px"
    }, { fontSize: "14px", fontWeight: "bold", color: "#4fc3f7" });

    buildMenu();

    L.fx = mk("Panel", root, "DotaHelperFx", { width: "100%", height: "100%" });
    L.fx.hittestchildren = false;

    applyLayout();
  }

  function buildPanel() {
    L.panel = mk("Panel", root, "DotaHelperPanel", {
      width: "280px", height: "fit-children", horizontalAlign: "left", marginLeft: "16px",
      flowChildren: "down", backgroundColor: "#0e1116dd", borderRadius: "4px", padding: "6px 10px 10px 10px",
      border: "1px solid #2a2f3a"
    });
    var head = btn(L.panel, "DotaHelperPanelHead", "DOTA HELPER  ·  меню", toggleMenu,
      { width: "100%", backgroundColor: "#00000000", padding: "2px 0px", marginRight: "0px", marginBottom: "4px" },
      { fontSize: "14px", color: "#9aa3b2", fontWeight: "bold", letterSpacing: "1px", horizontalAlign: "left" });
    L.panelHead = head;

    L.rows = [];
    for (var i = 0; i < 10; i++) {
      var row = mk("Panel", L.panel, "", { width: "100%", height: "24px" });
      var dot = mk("Panel", row, "", { width: "8px", height: "8px", borderRadius: "4px", verticalAlign: "center" });
      var name = mk("Label", row, "", { fontSize: "16px", color: "#f2f4f8", marginLeft: "14px", verticalAlign: "center" });
      var time = mk("Label", row, "", { fontSize: "17px", fontWeight: "bold", horizontalAlign: "right", verticalAlign: "center" });
      L.rows.push({ row: row, dot: dot, name: name, time: time });
    }

    L.missTitle = lbl(L.panel, "Пропали с карты", { fontSize: "13px", color: "#9aa3b2", marginTop: "6px", fontWeight: "bold" });
    L.miss = [];
    for (var j = 0; j < 5; j++) {
      var mr = mk("Panel", L.panel, "", { width: "100%", height: "22px" });
      var img = mk("Image", mr, "", { width: "20px", height: "20px", verticalAlign: "center", saturation: "0.2", borderRadius: "10px" });
      var mn = mk("Label", mr, "", { fontSize: "14px", color: "#d7dce5", marginLeft: "26px", verticalAlign: "center" });
      var mt = mk("Label", mr, "", { fontSize: "15px", fontWeight: "bold", horizontalAlign: "right", verticalAlign: "center" });
      L.miss.push({ row: mr, img: img, name: mn, time: mt });
    }

    L.lh = lbl(L.panel, "", { fontSize: "14px", color: "#c5cbd6", marginTop: "6px" });
    L.info = lbl(L.panel, "", { fontSize: "13px", color: "#757d8a", marginTop: "2px" });

    L.roshanBtn = btn(L.panel, "DotaHelperRoshanBtn", "Рошан убит (нажми)", function () { roshanKilled(M.clock, true); },
      { marginTop: "6px", padding: "4px 8px", backgroundColor: "#3a1c1ccc", borderRadius: "3px", horizontalAlign: "left" },
      { fontSize: "13px", color: "#ef9a9a" });
  }

  function applyLayout() {
    if (!root) return;
    L.panel.style.marginTop = S.ui.panelTop + "%";
    L.gear.style.marginTop = S.ui.panelTop + "%";
    var right = S.ui.cardsSide !== "left";
    L.cards.style.horizontalAlign = right ? "right" : "left";
    L.cards.style.marginRight = right ? "24px" : "0px";
    L.cards.style.marginLeft = right ? "0px" : (S.ui.panel ? "312px" : "24px");
    L.cards.style.marginTop = S.ui.cardsTop + "%";
    for (var i = 0; i < L.rows.length; i++) if (i >= S.ui.panelRows) L.rows[i].row.style.visibility = "collapse";
    L.panelHead.dhLabel.text = "DOTA HELPER  ·  меню (" + keyName(S.menuKey) + ")";
    if (menu.foot) menu.foot.text = footText();
  }

  function keyName(k) { for (var i = 0; i < KEYS.length; i++) if (KEYS[i][0] === k) return KEYS[i][1]; return k; }

  // ---------------- карточки ----------------
  function addCard(o) {
    // o: {key,title,sub,color,deadline|null,lead,hold,sound,flash,big}
    for (var i = 0; i < cards.length; i++) if (cards[i].key === o.key) return;
    var right = S.ui.cardsSide !== "left";
    var off = right ? "translateX(420px)" : "translateX(-420px)";
    var c = mk("Panel", L.cards, "", {
      width: "100%", height: "68px", marginBottom: "8px",
      backgroundColor: "#12151bee", border: "1px solid #2a2f3a", borderRadius: "3px",
      transform: off, opacity: "0",
      transitionProperty: "transform, opacity", transitionDuration: "0.25s", transitionTimingFunction: "ease-out"
    });
    mk("Panel", c, "", { width: "6px", height: "100%", backgroundColor: o.color });
    lbl(c, o.title, { fontSize: "20px", fontWeight: "bold", color: "#f2f4f8", marginLeft: "18px", marginTop: "8px" });
    lbl(c, o.sub || "", { fontSize: "15px", color: "#9aa3b2", marginLeft: "18px", marginTop: "38px" });
    var count = mk("Label", c, "", { fontSize: "30px", fontWeight: "bold", color: o.color, horizontalAlign: "right", verticalAlign: "center", marginRight: "16px" });
    var bar = mk("Panel", c, "", { height: "4px", width: "0%", verticalAlign: "bottom", marginLeft: "6px", backgroundColor: o.color });
    o.panel = c; o.count = count; o.bar = bar; o.created = wall(); o.leaving = false; o.off = off;
    if (o.lead === undefined) o.lead = 0;
    if (o.hold === undefined) o.hold = 3;
    cards.push(o);
    $.Schedule(0.02, function () { if (c.IsValid()) { c.style.transform = "translateX(0px)"; c.style.opacity = "1"; } });
    if (o.sound) sound(o.sound);
  }

  function note(key, title, sub, color, hold, snd) {
    addCard({ key: key, title: title, sub: sub, color: color, deadline: null, lead: 0, hold: hold || 3, sound: snd === undefined ? "soft" : snd });
  }

  function updateCards(clock) {
    var now = wall();
    var blink = 0.5 + 0.5 * Math.sin(now * 12);
    for (var i = cards.length - 1; i >= 0; i--) {
      var c = cards[i];
      if (!c.panel.IsValid()) { cards.splice(i, 1); continue; }
      var frac, done;
      if (c.deadline !== null && clock !== null) {
        var rem = c.deadline - clock;
        if (rem <= 0) {
          c.count.text = "СЕЙЧАС";
          c.count.style.fontSize = "22px";
          c.panel.style.backgroundColor = mixHex("#12151b", c.color, 0.18 + 0.15 * blink) + "ee";
          c.panel.style.border = "2px solid " + mixHex(c.color, "#ffffff", blink * 0.5);
          if (!c.flashed) {
            c.flashed = true;
            if (c.flash && S.fx.edgeFlash) flash(c.color, 0.9, 1);
            if (c.big && S.fx.bigCountdown) centerFx(c.bigText || "СЕЙЧАС", c.color, 1.1, 84);
            if (c.sound) sound("now");
          }
          frac = 0;
        } else {
          c.count.text = rem < 60 ? String(Math.ceil(rem)) : fmt(rem);
          c.count.style.color = rem <= 5 ? mixHex(c.color, "#ffffff", blink) : c.color;
          frac = c.lead > 0 ? Math.min(1, rem / c.lead) : 0;
        }
        done = clock > c.deadline + c.hold;
      } else {
        frac = Math.max(0, 1 - (now - c.created) / c.hold);
        done = now - c.created > c.hold;
      }
      c.bar.style.width = (frac * 100).toFixed(1) + "%";
      if (done && !c.leaving) {
        c.leaving = true;
        c.panel.style.transform = c.off;
        c.panel.style.opacity = "0";
        c.panel.DeleteAsync(0.3);
        cards.splice(i, 1);
      }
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
    oneshots.roshan_min = { id: "roshan_min", label: "Рошан может ожить", at: [lo], lead: 60, color: "#ef5350", sound: "roshan", flash: true, sub: "окно " + fmt(lo) + " – " + fmt(hi) };
    oneshots.roshan_max = { id: "roshan_max", label: "Рошан точно жив", at: [hi], lead: 0.01, color: "#ef5350", sound: "roshan", panel: false };
    oneshots.aegis = { id: "aegis", label: "Аегис исчезнет", at: [t + S.roshan.aegis], lead: 30, color: "#ffd54f", sound: "soft" };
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
    oneshots[key] = { id: key, label: "Торментор возродится", at: [back], lead: 30, color: "#7986cb", sound: "soft" };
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
          if (n >= 1 && n <= 3 && bigShown[key] !== n) { bigShown[key] = n; centerFx(String(n), r.color, 0.9, 120); }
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
    centerFx(MULTI[clamp(H.multi, 1, MULTI.length) - 1], "#ffca28", 1.4, 72);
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

  // ---------------- панель слева ----------------
  function updatePanel(clock) {
    var show = S.ui.panel && clock !== null;
    ss(L.panel, "visibility", show ? "visible" : "collapse");
    ss(L.gear, "visibility", (!S.ui.panel && S.ui.gearButton && (clock !== null || menu.open)) ? "visible" : "collapse");
    if (!show) return;
    var now = wall();
    var items = [];
    timerRules().forEach(function (r) {
      if (r.panel === false) return;
      var t = nextOccurrence(r, clock);
      if (t !== null) items.push({ r: r, t: t });
    });
    items.sort(function (a, b) { return a.t - b.t; });
    for (var i = 0; i < L.rows.length; i++) {
      var row = L.rows[i], it = i < S.ui.panelRows ? items[i] : null;
      ss(row.row, "visibility", it ? "visible" : "collapse");
      if (!it) continue;
      var rem = it.t - clock;
      ss(row.dot, "backgroundColor", it.r.color);
      row.name.text = it.r.label;
      row.time.text = fmt(Math.ceil(rem));
      ss(row.time, "color", rem <= (it.r.lead || 10) ? mixHex(it.r.color, "#ffffff", 0.5 + 0.5 * Math.sin(now * 8)) : it.r.color);
    }

    // пропавшие враги
    var miss = [];
    if (S.enemies.list && !M.spectator) {
      for (var k in E) {
        var r = E[k];
        if (r.seen || r.dead || r.lastSeenClock === null) continue;
        var ago = clock - r.lastSeenClock;
        if (ago >= 1 && ago <= S.enemies.forget) miss.push({ r: r, ago: ago });
      }
      miss.sort(function (a, b) { return a.ago - b.ago; });
    }
    ss(L.missTitle, "visibility", miss.length ? "visible" : "collapse");
    for (var j = 0; j < L.miss.length; j++) {
      var mrow = L.miss[j], ms = miss[j];
      ss(mrow.row, "visibility", ms ? "visible" : "collapse");
      if (!ms) continue;
      if (mrow.icon !== ms.r.icon) { mrow.icon = ms.r.icon; safe(function () { mrow.img.SetImage(ms.r.icon); }); }
      mrow.name.text = ms.r.name + " · " + (ZONE_RU[ms.r.zone] || "");
      mrow.time.text = fmtAgo(ms.ago);
      ss(mrow.time, "color", ms.ago < 15 ? "#ffffff" : (ms.ago < 45 ? "#ffd54f" : "#ff8a65"));
    }

    // ластхиты
    var lp = localPlayer();
    if (S.hero.lhGoal > 0 && !M.spectator && clock > 0) {
      var lh = safe(function () { return Players.GetLastHits(lp); }, 0);
      if (clock <= 600) {
        var plan = Math.round(S.hero.lhGoal * clock / 600), diff = lh - plan;
        L.lh.text = "Ластхиты " + lh + " · план " + plan + " (" + (diff >= 0 ? "+" : "") + diff + ")";
        ss(L.lh, "color", diff >= 0 ? "#81c784" : "#ef9a9a");
      } else {
        L.lh.text = "Ластхиты " + lh + " · " + (lh / (clock / 60)).toFixed(1) + " в минуту";
        ss(L.lh, "color", "#c5cbd6");
      }
      ss(L.lh, "visibility", "visible");
    } else ss(L.lh, "visibility", "collapse");

    var day = safe(function () { return Game.IsDayTime(); }, true);
    L.info.text = (M.paused ? "ПАУЗА · " : "") + fmt(clock) + " · " + (day ? "день" : "ночь") +
      (timersActive() ? "" : " · таймеры выкл (кастомка)");
    ss(L.roshanBtn, "visibility", S.roshan.on ? "visible" : "collapse");
  }

  // ---------------- эффекты (каждый кадр) ----------------
  function flash(color, dur, peak) { FX.flashes.push({ c: color, t0: wall(), d: dur, p: peak }); }
  function centerFx(text, color, dur, size) { FX.center = { text: text, c: color, t0: wall(), d: dur, size: size }; }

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
    if (!c) { ss(L.center, "opacity", "0"); return; }
    var age = now - c.t0;
    if (age > c.d) { FX.center = null; ss(L.center, "opacity", "0"); return; }
    if (L.center.text !== c.text) L.center.text = c.text;
    ss(L.center, "color", c.c);
    ss(L.center, "fontSize", c.size + "px");
    ss(L.center, "preTransformScale2d", (1 + 0.6 * Math.max(0, 1 - age / 0.15)).toFixed(2));
    ss(L.center, "opacity", clamp((c.d - age) / 0.3, 0, 1).toFixed(2));
  }

  function cursor() {
    var c = safe(function () { return GameUI.GetCursorPosition(); }, null);
    if (!c || !isFinite(c[0]) || c[0] < 0 || c[1] < 0) return null;
    return toLocal(c[0], c[1]);
  }

  function trailColor(mode, i, k, now) {
    if (mode === "rainbow") return hsl(now * 160 + i * 18, 1, 0.6);
    if (mode === "comet") return mixHex("#ffffff", S.fx.trailColor, Math.min(1, k * 2.5));
    return S.fx.trailColor;
  }

  function trailStep(now, dt, cur) {
    var mode = S.fx.trail, n = clamp(Math.round(S.fx.trailLen), 4, 40);
    var line = mode === "comet" || mode === "neon" || mode === "rainbow";
    if (line && cur) {
      var h = FX.pts[0];
      if (!h || Math.abs(h.x - cur[0]) + Math.abs(h.y - cur[1]) > 0.6) FX.pts.unshift({ x: cur[0], y: cur[1], t: now });
    }
    var life = 0.12 + n * 0.018;
    if (!line) FX.pts.length = 0;
    while (FX.pts.length > n) FX.pts.pop();
    while (FX.pts.length && now - FX.pts[FX.pts.length - 1].t > life) FX.pts.pop();
    while (FX.dots.length < FX.pts.length) FX.dots.push(mk("Panel", L.fx, "", { width: "4px", height: "4px", opacity: "0" }));
    var neon = mode === "neon";
    for (var i = 0; i < FX.dots.length; i++) {
      var d = FX.dots[i], p = FX.pts[i];
      if (neon !== FX.neon) ss(d, "boxShadow", "#00000000 0px 0px 0px 0px");
      if (!p) { ss(d, "opacity", "0"); continue; }
      var k = n > 1 ? i / (n - 1) : 0;
      var a = (1 - k) * Math.max(0, 1 - (now - p.t) / life);
      if (a < 0.02) { ss(d, "opacity", "0"); continue; }
      var size = Math.max(2, S.fx.trailSize * (1 - 0.7 * k));
      var col = trailColor(mode, i, k, now), sz = size.toFixed(1) + "px";
      ss(d, "width", sz);
      ss(d, "height", sz);
      ss(d, "borderRadius", (size / 2).toFixed(1) + "px");
      ss(d, "position", (p.x - size / 2).toFixed(1) + "px " + (p.y - size / 2).toFixed(1) + "px 0px");
      ss(d, "backgroundColor", col);
      ss(d, "opacity", a.toFixed(2));
      if (neon) ss(d, "boxShadow", col + " 0px 0px " + Math.round(size) + "px " + Math.round(size * 0.25) + "px");
    }
    FX.neon = neon;

    // искры
    if (mode === "sparks" && cur && FX.lastCur) {
      var dx = cur[0] - FX.lastCur[0], dy = cur[1] - FX.lastCur[1];
      var cnt = Math.min(4, Math.floor(Math.sqrt(dx * dx + dy * dy) / 6));
      for (var s = 0; s < cnt; s++) spawnSpark(cur, now);
    }
    FX.lastCur = cur;
    for (var j = 0; j < FX.sparks.length; j++) {
      var sp = FX.sparks[j], age = now - sp.t0;
      if (!sp.on) continue;
      if (age > sp.life) { sp.on = false; ss(sp.p, "opacity", "0"); continue; }
      sp.x += sp.vx * dt; sp.y += sp.vy * dt; sp.vy += 420 * dt;
      var sz2 = Math.max(1, sp.size * (1 - age / sp.life));
      ss(sp.p, "width", sz2.toFixed(1) + "px");
      ss(sp.p, "height", sz2.toFixed(1) + "px");
      ss(sp.p, "borderRadius", (sz2 / 2).toFixed(1) + "px");
      ss(sp.p, "position", (sp.x - sz2 / 2).toFixed(1) + "px " + (sp.y - sz2 / 2).toFixed(1) + "px 0px");
      ss(sp.p, "opacity", (1 - age / sp.life).toFixed(2));
    }
  }

  function spawnSpark(cur, now) {
    var sp = null;
    for (var i = 0; i < FX.sparks.length; i++) if (!FX.sparks[i].on) { sp = FX.sparks[i]; break; }
    if (!sp) {
      if (FX.sparks.length < 48) { sp = { p: mk("Panel", L.fx, "", { opacity: "0" }) }; FX.sparks.push(sp); }
      else sp = FX.sparks[Math.floor(Math.random() * FX.sparks.length)];
    }
    var ang = Math.random() * Math.PI * 2, spd = 40 + Math.random() * 140;
    sp.on = true; sp.t0 = now; sp.life = 0.35 + Math.random() * 0.4;
    sp.x = cur[0]; sp.y = cur[1]; sp.vx = Math.cos(ang) * spd; sp.vy = Math.sin(ang) * spd - 60;
    sp.size = S.fx.trailSize * (0.4 + Math.random() * 0.5);
    ss(sp.p, "backgroundColor", Math.random() < 0.5 ? S.fx.trailColor : hsl(Math.random() * 360, 1, 0.65));
  }

  function ringStep(now, cur) {
    if (S.fx.ripples && cur) {
      for (var b = 0; b < 2; b++) {
        var down = !!safe(function () { return GameUI.IsMouseDown(b); }, false);
        if (down && !FX.mouse[b]) spawnRing(cur, b === 0 ? S.fx.trailColor : "#69f0ae", now);
        FX.mouse[b] = down;
      }
    }
    for (var i = 0; i < FX.rings.length; i++) {
      var r = FX.rings[i];
      if (!r.on) continue;
      var k = (now - r.t0) / 0.4;
      if (k >= 1) { r.on = false; ss(r.p, "opacity", "0"); continue; }
      var size = 6 + 48 * k;
      ss(r.p, "width", size.toFixed(1) + "px");
      ss(r.p, "height", size.toFixed(1) + "px");
      ss(r.p, "borderRadius", (size / 2).toFixed(1) + "px");
      ss(r.p, "position", (r.x - size / 2).toFixed(1) + "px " + (r.y - size / 2).toFixed(1) + "px 0px");
      ss(r.p, "opacity", (0.9 * (1 - k)).toFixed(2));
    }
  }

  function spawnRing(cur, color, now) {
    var r = null;
    for (var i = 0; i < FX.rings.length; i++) if (!FX.rings[i].on) { r = FX.rings[i]; break; }
    if (!r) {
      if (FX.rings.length >= 8) return;
      r = { p: mk("Panel", L.fx, "", { opacity: "0" }) };
      FX.rings.push(r);
    }
    r.on = true; r.t0 = now; r.x = cur[0]; r.y = cur[1];
    ss(r.p, "border", "2px solid " + color);
  }

  function fxStep() {
    var now = wall();
    var dt = FX.last ? Math.min(0.1, now - FX.last) : 0.016;
    FX.last = now;
    var cur = cursor();
    trailStep(now, dt, cur);
    ringStep(now, cur);
    centerStep(now);
    edgeStep(now);
  }

  // ---------------- меню ----------------
  function buildMenu() {
    var w = mk("Panel", root, "DotaHelperMenu", {
      width: "900px", height: "660px", horizontalAlign: "center", verticalAlign: "center",
      backgroundColor: "#0b0e13f5", border: "1px solid #3a4150", borderRadius: "8px", flowChildren: "down",
      visibility: "collapse", boxShadow: "#000000cc 0px 0px 24px 0px"
    });
    w.hittest = true;
    w.hittestchildren = true;
    var head = mk("Panel", w, "", { width: "100%", height: "48px", backgroundColor: "#141a24", borderRadius: "8px 8px 0px 0px" });
    lbl(head, "DOTA HELPER", { fontSize: "22px", fontWeight: "bold", color: "#f2f4f8", marginLeft: "18px", verticalAlign: "center", letterSpacing: "2px" });
    lbl(head, "v" + DH_VERSION, { fontSize: "13px", color: "#6b7383", marginLeft: "190px", verticalAlign: "center" });
    btn(head, "DotaHelperMenuClose", "×", closeMenu, { horizontalAlign: "right", marginRight: "10px", width: "40px", backgroundColor: "#3a1c1c" },
      { fontSize: "22px", fontWeight: "bold" });

    var body = mk("Panel", w, "", { width: "100%", height: "fill-parent-flow(1.0)", flowChildren: "right" });
    var tabs = mk("Panel", body, "", { width: "190px", height: "100%", flowChildren: "down", backgroundColor: "#0f131a", padding: "10px 8px" });
    TABS.forEach(function (tb) {
      menu.tabs[tb[0]] = btn(tabs, "DotaHelperTab_" + tb[0], tb[1], function () { showTab(tb[0]); },
        { width: "100%", marginBottom: "6px", padding: "8px 10px", marginRight: "0px" }, { horizontalAlign: "left", fontSize: "16px" });
    });
    var content = mk("Panel", body, "DotaHelperMenuContent", {
      width: "fill-parent-flow(1.0)", height: "100%", flowChildren: "down", overflow: "squish scroll", padding: "12px 16px"
    });
    content.hittest = true;
    content.hittestchildren = true;
    menu.foot = lbl(w, "", { fontSize: "13px", color: "#7f8898", margin: "6px 16px 8px 16px" });
    menu.win = w;
    menu.content = content;
  }

  function footText() {
    return keyName(S.menuKey) + " или кнопка DOTA HELPER — открыть и закрыть · консоль: " + CMD +
      " · изменения действуют, пока открыта Dota";
  }

  function openMenu() {
    if (!menu.win || !menu.win.IsValid()) return;
    menu.open = true;
    menu.win.style.visibility = "visible";
    showTab(menu.tab);
  }
  function closeMenu() {
    menu.open = false;
    menu.live = [];
    if (menu.win && menu.win.IsValid()) menu.win.style.visibility = "collapse";
  }
  function toggleMenu() { if (menu.open) closeMenu(); else openMenu(); }

  function clearContent() {
    var c = menu.content;
    if (has(c, "RemoveAndDeleteChildren")) c.RemoveAndDeleteChildren();
    else if (has(c, "Children")) c.Children().forEach(function (ch) { ch.DeleteAsync(0); });
  }

  function showTab(id) {
    menu.tab = id;
    menu.live = [];
    for (var k in menu.tabs) {
      menu.tabs[k].style.backgroundColor = k === id ? "#1565c0" : "#262c38";
    }
    clearContent();
    var c = menu.content;
    try {
      ({ timers: tabTimers, visual: tabVisual, enemies: tabEnemies, hero: tabHero, match: tabMatch,
        accept: tabAccept, about: tabAbout })[id](c);
    } catch (e) { logErr("меню " + id, e); }
  }

  function changed() { save(); applyLayout(); registerHotkey(); }

  // элементы меню
  function section(c, title) {
    lbl(c, title, { fontSize: "18px", fontWeight: "bold", color: "#4fc3f7", marginTop: "10px", marginBottom: "6px" });
  }
  function para(c, text) { lbl(c, text, { fontSize: "14px", color: "#9aa3b2", marginBottom: "8px", width: "100%" }); }
  function srow(c, title, hint) {
    var r = mk("Panel", c, "", { width: "100%", height: "fit-children", flowChildren: "right", marginBottom: "6px",
      padding: "7px 10px", backgroundColor: "#151a23", borderRadius: "4px" });
    var tl = mk("Panel", r, "", { width: "290px", height: "fit-children", flowChildren: "down", verticalAlign: "center" });
    lbl(tl, title, { fontSize: "16px", color: "#e8ecf3" });
    if (hint) lbl(tl, hint, { fontSize: "12px", color: "#7f8898" });
    return mk("Panel", r, "", { width: "fill-parent-flow(1.0)", height: "fit-children", flowChildren: "right", verticalAlign: "center" });
  }
  function small(ctl, text) { lbl(ctl, text, { fontSize: "13px", color: "#9aa3b2", verticalAlign: "center", marginRight: "6px", marginLeft: "4px" }); }

  function ctlToggle(ctl, get, set) {
    var b = btn(ctl, "", "", function () { set(!get()); changed(); refresh(); }, { width: "82px" });
    function refresh() {
      var on = !!get();
      b.dhLabel.text = on ? "ВКЛ" : "ВЫКЛ";
      b.style.backgroundColor = on ? "#2e7d32" : "#3a3f4b";
    }
    refresh();
    return b;
  }

  function ctlStep(ctl, get, set, step, min, max, show) {
    var val;
    function refresh() { val.text = show ? show(get()) : String(get()); }
    btn(ctl, "", "–", function () { set(clamp(Math.round((get() - step) * 10) / 10, min, max)); changed(); refresh(); },
      { width: "32px", padding: "4px 0px", marginRight: "2px" });
    val = mk("Label", ctl, "", { width: "62px", fontSize: "15px", color: "#ffffff", textAlign: "center", verticalAlign: "center", fontWeight: "bold" });
    btn(ctl, "", "+", function () { set(clamp(Math.round((get() + step) * 10) / 10, min, max)); changed(); refresh(); },
      { width: "32px", padding: "4px 0px", marginLeft: "2px" });
    refresh();
  }

  function ctlChoice(ctl, options, get, set, swatch) {
    var bs = options.map(function (o) {
      return btn(ctl, "", swatch ? "" : o[1], function () { set(o[0]); changed(); refresh(); },
        swatch ? { width: "28px", height: "26px", backgroundColor: o[0], padding: "0px", marginRight: "4px" } : { marginRight: "4px" });
    });
    function refresh() {
      bs.forEach(function (b, i) {
        var on = options[i][0] === get();
        if (swatch) b.style.border = on ? "2px solid #ffffff" : "2px solid #00000000";
        else b.style.backgroundColor = on ? "#1565c0" : "#262c38";
      });
    }
    refresh();
  }

  function ctlButton(ctl, text, fn, color, rebuild) {
    return btn(ctl, "", text, function () { fn(); if (rebuild && menu.open) showTab(menu.tab); },
      { backgroundColor: color || "#37474f", marginBottom: "4px" });
  }

  function live(c, fn) { var l = lbl(c, "", { fontSize: "15px", color: "#e8ecf3", marginBottom: "3px" }); var f = function () { l.text = fn(); }; f(); menu.live.push(f); return l; }

  // ---- вкладки ----
  function tabTimers(c) {
    para(c, "Карточка появляется заранее, в момент события по краям экрана вспыхивает цвет, на руны идёт большой отсчёт 3-2-1. Время в минутах игровых часов. Тайминги в Dota меняются от патча к патчу: если что-то не совпадает, поправь здесь.");
    DH_TIMER_DEFS.forEach(function (d) {
      var t = S.timers[d.id];
      var box = mk("Panel", c, "", { width: "100%", height: "fit-children", flowChildren: "down", marginBottom: "6px",
        padding: "7px 10px", backgroundColor: "#151a23", borderRadius: "4px", borderLeft: "4px solid " + d.color });
      var top = mk("Panel", box, "", { width: "100%", height: "fit-children", flowChildren: "right" });
      lbl(top, d.label, { fontSize: "16px", color: "#e8ecf3", width: "260px", verticalAlign: "center" });
      ctlToggle(top, function () { return t.on; }, function (v) { t.on = v; });
      small(top, "звук");
      ctlToggle(top, function () { return t.sound; }, function (v) { t.sound = v; });
      if (d.hint) small(top, d.hint);
      var bot = mk("Panel", box, "", { width: "100%", height: "fit-children", flowChildren: "right", marginTop: "4px" });
      small(bot, "заранее");
      ctlStep(bot, function () { return t.lead; }, function (v) { t.lead = v; }, 1, 0, 120, function (v) { return v + " с"; });
      small(bot, t.interval > 0 ? "первый" : "время");
      ctlStep(bot, function () { return t.start; }, function (v) { t.start = v; }, 15, 0, 5400, fmt);
      if (t.interval > 0) {
        small(bot, "каждые");
        ctlStep(bot, function () { return t.interval; }, function (v) { t.interval = v; }, 15, 15, 3600, fmt);
      }
    });

    section(c, "Рошан и Торментор");
    var r1 = srow(c, "Таймер Рошана", "событие от игры или кнопка «Рошан убит»");
    ctlToggle(r1, function () { return S.roshan.on; }, function (v) { S.roshan.on = v; });
    var r2 = srow(c, "Возрождение Рошана", "от и до после смерти");
    ctlStep(r2, function () { return S.roshan.min; }, function (v) { S.roshan.min = v; }, 15, 60, 1800, fmt);
    small(r2, "–");
    ctlStep(r2, function () { return S.roshan.max; }, function (v) { S.roshan.max = v; }, 15, 60, 1800, fmt);
    var r3 = srow(c, "Аегис исчезает через");
    ctlStep(r3, function () { return S.roshan.aegis; }, function (v) { S.roshan.aegis = v; }, 15, 60, 900, fmt);
    var r4 = srow(c, "Торментор возрождается через", "после убийства (событие от игры или кнопка)");
    ctlStep(r4, function () { return S.roshan.tormentor; }, function (v) { S.roshan.tormentor = v; }, 30, 60, 1800, fmt);
    var r5 = srow(c, "Вручную");
    ctlButton(r5, "Рошан убит сейчас", function () { roshanKilled(M.clock, true); }, "#5d2a2a");
    ctlButton(r5, "Сбросить Рошана", roshanReset);
    ctlButton(r5, "Торментор убит", function () { tormentorKilled(M.clock); }, "#2f3570");

    section(c, "Общее");
    var g1 = srow(c, "Звуки", "все звуки мода");
    ctlToggle(g1, function () { return S.sound; }, function (v) { S.sound = v; });
    var g2 = srow(c, "Таймеры на любых картах", "по умолчанию на кастомках выключены");
    ctlToggle(g2, function () { return S.allMaps; }, function (v) { S.allMaps = v; });
  }

  function tabVisual(c) {
    section(c, "Мышь");
    var t1 = srow(c, "Трейл за курсором");
    ctlChoice(t1, TRAILS, function () { return S.fx.trail; }, function (v) { S.fx.trail = v; });
    var t2 = srow(c, "Длина и размер трейла");
    ctlStep(t2, function () { return S.fx.trailLen; }, function (v) { S.fx.trailLen = v; }, 2, 4, 40);
    ctlStep(t2, function () { return S.fx.trailSize; }, function (v) { S.fx.trailSize = v; }, 1, 4, 32, function (v) { return v + " px"; });
    var t3 = srow(c, "Цвет", "для радуги не важен");
    ctlChoice(t3, COLORS.map(function (x) { return [x, x]; }), function () { return S.fx.trailColor; }, function (v) { S.fx.trailColor = v; }, true);
    var t4 = srow(c, "Круги при клике", "левая кнопка цветом трейла, правая зелёным");
    ctlToggle(t4, function () { return S.fx.ripples; }, function (v) { S.fx.ripples = v; });

    section(c, "Экран");
    var e1 = srow(c, "Вспышка по краям при спавне руны");
    ctlToggle(e1, function () { return S.fx.edgeFlash; }, function (v) { S.fx.edgeFlash = v; });
    var e2 = srow(c, "Большой отсчёт 3-2-1 перед руной");
    ctlToggle(e2, function () { return S.fx.bigCountdown; }, function (v) { S.fx.bigCountdown = v; });
    var e3 = srow(c, "Эффект убийства", "золотая вспышка, серии ДВОЙНОЕ / ТРОЙНОЕ");
    ctlToggle(e3, function () { return S.fx.killFx; }, function (v) { S.fx.killFx = v; });
    var e4 = srow(c, "Эффект смерти и нового уровня");
    ctlToggle(e4, function () { return S.fx.deathFx; }, function (v) { S.fx.deathFx = v; });
    ctlToggle(e4, function () { return S.fx.levelFx; }, function (v) { S.fx.levelFx = v; });
    var e5 = srow(c, "Проверить эффекты");
    ctlButton(e5, "Вспышка", function () { flash("#b388ff", 0.9, 1); });
    ctlButton(e5, "Отсчёт", function () { centerFx("3", "#f5c542", 0.9, 120); });
    ctlButton(e5, "Убийство", function () { onKill(1); });
    ctlButton(e5, "Карточка", function () { note("test@" + wall(), "Проверка карточки", "так выглядит оповещение", "#4fc3f7", 3); });

    section(c, "Расположение");
    var p1 = srow(c, "Панель таймеров слева");
    ctlToggle(p1, function () { return S.ui.panel; }, function (v) { S.ui.panel = v; });
    var p2 = srow(c, "Строк в панели и высота", "высота в % от верха экрана");
    ctlStep(p2, function () { return S.ui.panelRows; }, function (v) { S.ui.panelRows = v; }, 1, 1, 10);
    ctlStep(p2, function () { return S.ui.panelTop; }, function (v) { S.ui.panelTop = v; }, 2, 4, 80, function (v) { return v + "%"; });
    var p3 = srow(c, "Карточки");
    ctlChoice(p3, [["right", "Справа"], ["left", "Слева"]], function () { return S.ui.cardsSide; }, function (v) { S.ui.cardsSide = v; });
    ctlStep(p3, function () { return S.ui.cardsTop; }, function (v) { S.ui.cardsTop = v; }, 2, 4, 80, function (v) { return v + "%"; });
    var p4 = srow(c, "Кнопка DH, если панель скрыта");
    ctlToggle(p4, function () { return S.ui.gearButton; }, function (v) { S.ui.gearButton = v; });
  }

  function tabEnemies(c) {
    para(c, "Когда враг уходит в туман, на миникарте остаётся его серая иконка там, где ты видел его последним, и секундомер. Это только то, что ты уже видел: в тумане игра не присылает клиенту координаты врагов.");
    var a1 = srow(c, "Последнее место на миникарте");
    ctlToggle(a1, function () { return S.enemies.lastSeen; }, function (v) { S.enemies.lastSeen = v; });
    var a2 = srow(c, "Секундомер под иконкой");
    ctlToggle(a2, function () { return S.enemies.counter; }, function (v) { S.enemies.counter = v; });
    var a3 = srow(c, "Убирать иконку через", "после этого место уже неактуально");
    ctlStep(a3, function () { return S.enemies.forget; }, function (v) { S.enemies.forget = v; }, 30, 30, 900, fmt);
    var a4 = srow(c, "Размер и прозрачность иконки");
    ctlStep(a4, function () { return S.enemies.iconSize; }, function (v) { S.enemies.iconSize = v; }, 2, 14, 48, function (v) { return v + " px"; });
    ctlStep(a4, function () { return S.enemies.opacity; }, function (v) { S.enemies.opacity = v; }, 10, 20, 100, function (v) { return v + "%"; });
    var a5 = srow(c, "Список пропавших в панели");
    ctlToggle(a5, function () { return S.enemies.list; }, function (v) { S.enemies.list = v; });
    var a6 = srow(c, "Карточка «Нет на карте»", "если враг пропал с линии");
    ctlToggle(a6, function () { return S.enemies.mia; }, function (v) { S.enemies.mia = v; });
    ctlStep(a6, function () { return S.enemies.miaSec; }, function (v) { S.enemies.miaSec = v; }, 1, 3, 60, function (v) { return v + " с"; });

    section(c, "Калибровка миникарты");
    para(c, "Включи калибровку: на миникарте появятся голубые квадраты на месте вышек и зелёный на месте твоего героя. Двигай масштаб и сдвиг, пока квадраты не лягут на значки игры.");
    live(c, function () {
      return "Миникарта: " + (mm ? "найдена (" + Math.round(mm.w) + "×" + Math.round(mm.h) + ")" : "не найдена") +
        " · границы карты: " + MAPB.src;
    });
    var k1 = srow(c, "Показать калибровку");
    ctlToggle(k1, function () { return S.map.calibrate; }, function (v) { S.map.calibrate = v; });
    var k2 = srow(c, "Масштаб по X и Y");
    ctlStep(k2, function () { return S.map.scaleX; }, function (v) { S.map.scaleX = v; }, 1, 50, 150, function (v) { return v + "%"; });
    ctlStep(k2, function () { return S.map.scaleY; }, function (v) { S.map.scaleY = v; }, 1, 50, 150, function (v) { return v + "%"; });
    var k3 = srow(c, "Сдвиг вправо и вниз");
    ctlStep(k3, function () { return S.map.offX; }, function (v) { S.map.offX = v; }, 0.5, -20, 20, function (v) { return v + "%"; });
    ctlStep(k3, function () { return S.map.offY; }, function (v) { S.map.offY = v; }, 0.5, -20, 20, function (v) { return v + "%"; });
    var k4 = srow(c, "Сбросить калибровку");
    ctlButton(k4, "Сбросить", function () { S.map = clone(DH_DEFAULTS.map); S.map.calibrate = true; changed(); }, null, true);

    section(c, "Отладка");
    var d1 = srow(c, "Показывать причину под иконкой", "чтобы проверить, как скрипт понимает видимость");
    ctlToggle(d1, function () { return S.enemies.debug; }, function (v) { S.enemies.debug = v; });
    live(c, function () {
      var n = 0, seen = 0, dead = 0;
      for (var k in E) { n++; if (E[k].seen) seen++; if (E[k].dead) dead++; }
      return "Врагов отслеживается: " + n + " · видно сейчас: " + seen + " · мертвы: " + dead;
    });
  }

  function tabHero(c) {
    var h1 = srow(c, "Красная рамка при HP ниже", "0 — выключить");
    ctlStep(h1, function () { return S.hero.lowHp; }, function (v) { S.hero.lowHp = v; }, 5, 0, 80, function (v) { return v ? v + "%" : "выкл"; });
    var h2 = srow(c, "Ульта готова");
    ctlToggle(h2, function () { return S.hero.ult; }, function (v) { S.hero.ult = v; });
    var h3 = srow(c, "Предмет откатился", "BKB, Midas, Refresher и другие с долгим откатом");
    ctlToggle(h3, function () { return S.hero.items; }, function (v) { S.hero.items = v; });
    small(h3, "откат от");
    ctlStep(h3, function () { return S.hero.itemMinCd; }, function (v) { S.hero.itemMinCd = v; }, 5, 5, 180, function (v) { return v + " с"; });
    var h4 = srow(c, "Мидас простаивает", "напоминание, если Мидас готов дольше 20 с");
    ctlToggle(h4, function () { return S.hero.midas; }, function (v) { S.hero.midas = v; });
    var h5 = srow(c, "Нет телепорта", "напоминать с 1:30");
    ctlToggle(h5, function () { return S.hero.tp; }, function (v) { S.hero.tp = v; });
    small(h5, "раз в");
    ctlStep(h5, function () { return S.hero.tpEvery; }, function (v) { S.hero.tpEvery = v; }, 15, 15, 600, function (v) { return v + " с"; });
    var h6 = srow(c, "Очко навыка не вложено", "если висит дольше 12 с");
    ctlToggle(h6, function () { return S.hero.skillPoints; }, function (v) { S.hero.skillPoints = v; });
    var h7 = srow(c, "Карточка при смерти", "время возрождения и байбек");
    ctlToggle(h7, function () { return S.hero.death; }, function (v) { S.hero.death = v; });
    var h8 = srow(c, "Цель по ластхитам к 10:00", "0 — выключить");
    ctlStep(h8, function () { return S.hero.lhGoal; }, function (v) { S.hero.lhGoal = v; }, 5, 0, 120, function (v) { return v ? String(v) : "выкл"; });
  }

  function tabMatch(c) {
    para(c, "Что скрипт сейчас понимает об игре. Обновляется на лету.");
    live(c, function () { return "Стадия: " + (STAGES[M.state] || ("код " + M.state)) + (M.paused ? " · ПАУЗА" : ""); });
    live(c, function () { return "Игровое время: " + (M.clock === null ? "ещё не идёт" : fmt(M.clock)) + " · " + (safe(function () { return Game.IsDayTime(); }, true) ? "день" : "ночь"); });
    live(c, function () { return "Режим: " + modeText() + " · карта: " + (M.map || "?"); });
    live(c, function () { return "Игроков в командах: " + M.players + (M.bots ? " (ботов " + M.bots + ")" : ""); });
    live(c, function () { return "Твоя сторона: " + (M.team === 2 ? "Свет (Radiant)" : M.team === 3 ? "Тьма (Dire)" : "нет (зритель)"); });
    live(c, function () {
      var hero = myHero(), lp = localPlayer();
      if (hero < 0) return "Герой: ещё не выбран";
      var n = heroDisplayName(Entities.GetUnitName(hero));
      return "Герой: " + n + " · уровень " + safe(function () { return Players.GetLevel(lp); }, "?") +
        " · " + safe(function () { return Players.GetKills(lp) + "/" + Players.GetDeaths(lp) + "/" + Players.GetAssists(lp); }, "") +
        " · ЛХ " + safe(function () { return Players.GetLastHits(lp) + "/" + Players.GetDenies(lp); }, "");
    });
    live(c, function () {
      var lp = localPlayer();
      return "GPM " + safe(function () { return Math.round(Players.GetGoldPerMin(lp)); }, "?") + " · XPM " + safe(function () { return Math.round(Players.GetXPPerMin(lp)); }, "?") +
        " · золото " + safe(function () { return Players.GetGold(lp); }, "?");
    });
    live(c, function () {
      var on = timersActive() ? "работают" : "выключены (нестандартная карта)";
      return "Таймеры: " + on + " · Рошан: " + (roshanKilledAt === null ? "не отмечен" : "убит в " + fmt(roshanKilledAt));
    });
    live(c, function () { return "Сбросов состояния: " + M.resets + (M.lastReset ? " (последний: " + M.lastReset + ")" : ""); });
    var r = srow(c, "Если что-то сбилось");
    ctlButton(r, "Сбросить состояние матча", function () { resetMatch("вручную"); });
  }

  function tabAccept(c) {
    para(c, "Когда игра найдена, мод сам нажмёт «Принять» через заданное время. В окне будет обратный отсчёт и кнопка «Отмена». Осторожно: если отошёл от компьютера, а матч принят, за неявку дадут штраф.");
    var a1 = srow(c, "Авто-принятие матча");
    ctlToggle(a1, function () { return S.accept.on; }, function (v) { S.accept.on = v; });
    var a2 = srow(c, "Задержка", "0 — сразу");
    ctlStep(a2, function () { return S.accept.delay; }, function (v) { S.accept.delay = v; }, 1, 0, 30, function (v) { return v + " с"; });
    para(c, "Эти переключатели действуют, пока открыта Dota. Постоянное значение задаётся в Minify: шестерёнка у мода Dota Helper HUD, потом «Пропатчить». Если в Minify включён ещё и мод Auto Accept Match, выключи один из двух.");
  }

  function tabAbout(c) {
    para(c, "Dota Helper HUD " + DH_VERSION + ". Меню открывается клавишей " + keyName(S.menuKey) + " или кнопкой DOTA HELPER в панели слева.");
    var k1 = srow(c, "Клавиша меню", "если не срабатывает, в консоли: bind \"DEL\" \"" + CMD + "\"");
    ctlChoice(k1, KEYS, function () { return S.menuKey; }, function (v) { S.menuKey = v; });
    live(c, function () {
      return "Консольная команда " + CMD + ": " + (hotkey.cmd ? "зарегистрирована" : "не удалось") +
        " · привязка клавиши: " + (hotkey.bind ? "есть" : "не удалось, используй bind или кнопку");
    });
    live(c, function () { return "Настройки из Minify: " + (minifyLoaded ? "загружены" : "не найдены (используются стандартные)"); });
    para(c, "Мод только показывает подсказки: ничего не нажимает за тебя (кроме кнопки «Принять» в окне поиска, если включено) и не отдаёт приказы. Про врагов знает только то, что ты уже видел. Valve официально не поддерживает моды интерфейса: за VPK-моды банов не было, но гарантий нет.");
    var r = srow(c, "Настройки");
    ctlButton(r, "Сбросить все настройки", function () { S = loadDefaultsOnly(); changed(); }, "#5d2a2a", true);
  }

  function loadDefaultsOnly() { var s = clone(DH_DEFAULTS); applyMinifyDefaults(s); return s; }

  // ---------------- клавиша меню ----------------
  function registerHotkey() {
    shared.toggleMenu = toggleMenu;
    if (!hotkey.cmd) {
      if (shared.cmdRegistered) hotkey.cmd = true;
      else {
        try {
          Game.AddCommand(CMD, function () {
            try { var s = getShared(); if (s.toggleMenu) s.toggleMenu(); } catch (e) { $.Msg("[DotaHelper] меню: " + e); }
          }, "Dota Helper: открыть или закрыть меню", 0);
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
    if (now - geoAt > 0.5) { geoAt = now; updateGeometry(); }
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
    ss(L.cards, "visibility", clock !== null ? "visible" : "collapse");
    updateCards(clock);
    updatePanel(clock);
    updateMarkers(clock);
    if (menu.open) menu.live.forEach(function (f) { try { f(); } catch (e) { logErr("меню", e); } });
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
    $.Msg("[DotaHelper] загружен v" + DH_VERSION + " · команда " + CMD + ": " + (hotkey.cmd ? "да" : "нет") +
      " · клавиша " + S.menuKey + ": " + (hotkey.bind ? "да" : "нет") + " · настройки Minify: " + (minifyLoaded ? "да" : "нет"));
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
    _hotkey: function () { return hotkey; }
  };
})();

DH.start();
