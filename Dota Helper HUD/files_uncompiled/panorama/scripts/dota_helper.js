"use strict";
// Dota Helper HUD v3.6.0: меню в стиле чит-меню, таймеры, оповещения, окна, которые можно
// перетаскивать мышью, окно врагов (уровень, таймер возрождения), звуки убийства, смерти и
// возрождения (и свои звуки мода), полоски над героями, таймер Eul посередине смерча, метка «Добей»
// над врагом с малым HP, место своего ТП, трейлы курсора, последнее место врагов на миникарте
// (в обычном матче — по значкам героев, которые игра показывает при зажатом Alt).
//
// Что скрипт НЕ делает: не нажимает клавиши, не отдаёт приказы, не читает память игры.
// Про врагов он знает только то, что игра уже показала тебе на экране: пока враг в тумане,
// сервер не присылает клиенту его координаты. Скрипт запоминает место, где ты видел героя
// последним, и считает секунды. Дополнительно он сверяет координаты с радиусом обзора
// союзников и не записывает точку, которую союзники видеть не могли.

var DH_VERSION = "3.6.0";
// Номер последней версии на GitHub. Из игры мод только сверяет номер: менять файлы на диске
// Panorama не умеет. Сам мод обновляет файл «Обновить мод.bat» в папке мода.
var DH_UPDATE_URL = "https://raw.githubusercontent.com/Astaral-graf/dota2/main/Dota%20Helper%20HUD/version.txt";

// ===================== НАСТРОЙКИ ПО УМОЛЧАНИЮ =====================
// В игре всё это меняется в меню: Insert, Ctrl+Alt (зажать) или кнопка «Меню» на экране.
// Часть значений по умолчанию задаётся в Minify, в настройках мода (шестерёнка).
// Тайминги событий здесь не настраиваются: они встроены (DH_TIMER_DEFS ниже).
var DH_DEFAULTS = {
  menuKey: "INS",
  menuChord: true,             // Ctrl+Alt (зажать) тоже открывает меню
  sound: true,
  allMaps: false,              // таймеры и на нестандартных картах (кастомки)
  runeLead: 10,                // за сколько секунд до руны показать карточку (меняется в Minify)
  timers: {
    bounty: { on: true, sound: true }, water: { on: true, sound: true }, power: { on: true, sound: true },
    wisdom: { on: true, sound: true }, pull: { on: true, sound: true }, stack: { on: true, sound: true },
    lotus: { on: false, sound: true }, daynight: { on: false, sound: true }, tormentor: { on: true, sound: true }
  },
  roshan: { on: true },
  world: {                     // полоски над героями
    on: true, enemies: true, allies: true, self: false, tp: true, items: true, runes: true, size: 100,
    hpNum: true,               // число HP над полосками игры (обычный матч)
    eulBig: true,   // Eul и Wind Waker: крупный таймер посередине смерча, не дёргается вместе с героем
    tpDest: true               // куда ты телепортируешься: метка на миникарте и на земле
  },
  fx: {
    trail: "ribbon", trailLen: 18, trailSize: 12, trailColor: "#5b8cff", trailRainbow: false, trailGlow: true,
    ripples: true, edgeFlash: true, bigCountdown: true, flashPower: 60,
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
    tp: true, tpEvery: 60, skillPoints: true, death: true, lhGoal: 50,
    killSound: "coins", deathSound: "stinger", respawnSound: "ready", respawnNote: false
  },
  enemies: {
    lastSeen: true, counter: true, forget: 180, iconSize: 26, opacity: 70,
    list: true, listMode: "all", mia: false, miaSec: 8, debug: false, debugBars: false,
    advantage: true, lvl6: true, respawnNote: false,
    lethal: true, lethalPct: 25, lethalHp: 250, lethalNote: false   // «Добей»: враг на виду с малым HP
  },
  map: { scaleX: 100, scaleY: 100, offX: 0, offY: 0, calibrate: false },
  accept: { on: true, delay: 3 }
};

// Расписание событий по игровым часам, патч 7.42 (ноябрь 2026). Секунды; interval 0 — один раз.
// lead — за сколько секунд показать карточку ("rune" — значение runeLead из настроек).
// turbo — значения для режима Турбо, если они отличаются.
//  · руны богатства: 0:00, дальше каждые 4 минуты (с 7.38);
//  · водные руны: 2:00 и 4:00; силовые: с 6:00 каждые 2 минуты;
//  · святилища мудрости (заменили руны мудрости в 7.38): каждые 7 минут;
//  · лотосы: каждые 3 минуты, в Турбо каждые 1,5 минуты; день и ночь меняются каждые 5 минут;
//  · торментор: впервые в 15:00 (7.42, раньше 20:00), в Турбо в 7:30;
//  · лагеря нейтралов обновляются каждую минуту: стак в x:53, отвод в x:15 и x:45.
var DH_TIMER_DEFS = [
  { id: "bounty", label: "Руны богатства", color: "#f5c542", kind: "rune", start: 0, interval: 240, lead: "rune",
    rule: "0:00, потом каждые 4 минуты" },
  { id: "water", label: "Водные руны", color: "#4fc3f7", kind: "rune", start: 120, interval: 120, until: 240, lead: "rune",
    rule: "2:00 и 4:00" },
  { id: "power", label: "Силовые руны", color: "#b388ff", kind: "rune", start: 360, interval: 120, lead: "rune",
    rule: "с 6:00 каждые 2 минуты" },
  { id: "wisdom", label: "Святилища мудрости", color: "#80cbc4", kind: "rune", start: 420, interval: 420, lead: 20,
    rule: "каждые 7 минут" },
  { id: "pull", label: "Отвод", color: "#81c784", kind: "pull", zone: "safelane", panel: false, start: 75, interval: 30, until: 720, lead: 5,
    rule: "x:15 и x:45 до 12:00", hint: "только когда ты у своей лёгкой линии" },
  { id: "stack", label: "Стак", color: "#ffb74d", kind: "pull", zone: "own_jungle", panel: false, start: 113, interval: 60, until: 1500, lead: 5,
    rule: "x:53 каждую минуту до 25:00", hint: "только когда ты в своём лесу" },
  { id: "lotus", label: "Лотосы", color: "#f48fb1", kind: "soft", start: 180, interval: 180, lead: 10,
    turbo: { start: 90, interval: 90 }, rule: "каждые 3 минуты (в Турбо каждые 1,5), копятся до 6" },
  { id: "daynight", label: "Смена дня и ночи", color: "#90a4ae", kind: "soft", start: 300, interval: 300, lead: 10,
    rule: "каждые 5 минут" },
  { id: "tormentor", label: "Торментор появится", color: "#7986cb", kind: "soft", start: 900, interval: 0, lead: 30,
    turbo: { start: 450 }, rule: "15:00, в Турбо 7:30" }
];

// Рошан и Торментор, патч 7.42. Рошан возрождается через 8–11 минут; каждое следующее убийство
// уменьшает базовую часть на минуту, но не меньше 5 минут (то есть окно 5–8 минут). Аегис
// исчезает через 5 минут. В Турбо время возрождения вдвое меньше.
var DH_OBJECTIVES = { roshanBase: 480, roshanStep: 60, roshanMinBase: 300, roshanSpread: 180, aegis: 300, tormentorRespawn: 600 };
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
  // Звуки убийства, смерти и возрождения: один список на все три случая, любой звук можно поставить куда угодно.
  // [id, подпись, звуковое событие Dota для Game.EmitSound].
  // Свои звуки («Свой:») лежат в моде в папке sounds (WAV). Новое звуковое событие мод добавить не может,
  // поэтому script_after_decompile.py собирает каждый WAV под именем старого звука игры, который она
  // больше нигде не играет (крафт предметов, старый экран versus), а здесь вызывается событие этого звука.
  // Если звук не собрался, Minify пишет предупреждение, и событие играет исходный звук игры.
  var ALL_SOUNDS = [["off", "Выкл", ""],
    ["old_god", "Свой: старый бог здесь", "ui.crafting_pulse"], ["subo", "Свой: субо кимпинтяо", "versus_screen.towers_callout"],
    ["eaolw", "Свой: звук 3", "ui.crafting_mech"],
    ["coins", "Монеты", "General.Coins"], ["bounty", "Награда", "UI.Bounty.Claimed"], ["badge", "Значок", "ui.badge_levelup"],
    ["trophy", "Трофей", "ui.trophy_levelup"], ["fanfare", "Фанфары", "General.CompendiumLevelUp"],
    ["stinger", "Траурный аккорд", "ui.death_stinger"], ["warning", "Тревога", "ui.boss_warning"], ["no", "Отказ", "ui.ready_check.no"],
    ["ready", "Матч готов", "Stinger.MatchReady"], ["yes", "Готов", "ui.ready_check.yes"],
    ["returned", "Герой вернулся", "General.PingHeroReturned"], ["bell", "Звоночек", "General.CompendiumLevelUpMinor"]];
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
  // Порядок при запуске: стандартные значения → настройки Minify → код настроек из Minify →
  // то, что мод запомнил, пока Dota открыта.
  //
  // Dota не даёт моду интерфейса записать что-то на диск ($.persistentStorage в игре нет), поэтому
  // изменения из меню живут только до перезапуска Dota. Пока она открыта, мод держит их в
  // GameUI.CustomUIConfig() и в атрибуте корневой панели окна HUD.
  // Навсегда настройки сохраняются через «код настроек»: меню собирает отличия от стандартных
  // значений в строку из латинских букв, цифр, «-» и «_». Её вставляют в Minify (поле «Код
  // настроек» у мода) и патчат. Minify вписывает код в скрытую метку HUD (cfg=...), и при каждом
  // запуске мод начинает с него.
  // Вместе с кодом запоминаются настройки Minify на тот момент. Если потом поменять что-то в
  // Minify и пропатчить, изменённые там значения перекроют код, остальные останутся.
  var STORE_KEY = "dota_helper_settings_v3";
  var CODE_TAG = "DH1";
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  var MKEYS = ["trail", "runelead", "lastseen", "accept", "acceptdelay", "key", "flash"];
  var ctx = $.GetContextPanel();
  var shared = getShared();
  var minifyLoaded = false, minifyText = "", minifyKV = {};
  var store = { from: "", where: "", dirty: false, savedAt: 0, writes: 0 };
  var code = { raw: "", ok: false, n: 0, err: "", diff: "" };     // код настроек из Minify
  var S = loadSettings();

  function getShared() {
    try {
      var c = GameUI.CustomUIConfig();
      if (c) { if (!c.DotaHelper) c.DotaHelper = {}; return c.DotaHelper; }
    } catch (e) { /* нет общего хранилища */ }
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

  function isHudPanel(p) { return !!p && (p.paneltype === "DOTAHud" || p.id === "Hud"); }
  function findHud() {
    var p = ctx, top = ctx;
    while (p) {
      if (isHudPanel(p)) return p;
      top = p;
      p = safe(function () { return p.GetParent(); }, null);
    }
    return top;
  }
  function topPanel() {
    var p = ctx, top = ctx;
    while (p) { top = p; p = safe(function () { return p.GetParent(); }, null); }
    return top;
  }

  // Значения по умолчанию из Minify: мод вставляет в HUD скрытую метку с текстом вида
  // "trail=comet;runelead=10;lastseen=True;accept=True;acceptdelay=3;key=INS;flash=60".
  function readMinify() {
    var h = findHud();
    var l = safe(function () { return h.FindChildTraverse("DotaHelperDefaults"); }, null) ||
      safe(function () { return ctx.FindChildTraverse("DotaHelperDefaults"); }, null);
    if (!l || !l.text) return null;
    return { text: String(l.text), kv: parseKV(l.text) };
  }

  // only: применить только ключи, которые отличаются от этого старого набора (Minify поменяли)
  function applyMinify(s, mf, only) {
    if (!mf) return;
    var kv = mf.kv;
    function use(k) { return given(kv[k]) && (!only || kv[k] !== only[k]); }
    if (use("trail") && inList(kv.trail, TRAILS)) s.fx.trail = kv.trail;
    if (use("runelead")) s.runeLead = clamp(Math.round(numOr(kv.runelead, 10)), 0, 120);
    if (use("lastseen")) s.enemies.lastSeen = truthy(kv.lastseen);
    if (use("accept")) s.accept.on = truthy(kv.accept);
    if (use("acceptdelay")) s.accept.delay = clamp(Math.round(numOr(kv.acceptdelay, 3)), 0, 30);
    if (use("key") && inList(kv.key.toUpperCase(), KEYS)) s.menuKey = kv.key.toUpperCase();
    if (use("flash")) s.fx.flashPower = clamp(Math.round(numOr(kv.flash, 60)), 0, 100);
    minifyLoaded = true;
  }

  function pstore() {
    try {
      var p = $.persistentStorage;
      return p && typeof p.getItem === "function" && typeof p.setItem === "function" ? p : null;
    } catch (e) { return null; }
  }

  // ---- код настроек ----
  function b64enc(s) {
    var out = "";
    for (var i = 0; i < s.length; i += 3) {
      var a = s.charCodeAt(i), b = i + 1 < s.length ? s.charCodeAt(i + 1) : -1, c = i + 2 < s.length ? s.charCodeAt(i + 2) : -1;
      var n = (a << 16) | ((b < 0 ? 0 : b) << 8) | (c < 0 ? 0 : c);
      out += B64.charAt((n >> 18) & 63) + B64.charAt((n >> 12) & 63);
      if (b >= 0) out += B64.charAt((n >> 6) & 63);
      if (c >= 0) out += B64.charAt(n & 63);
    }
    return out;
  }
  function b64dec(s) {
    var out = "", buf = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      var v = B64.indexOf(s.charAt(i));
      if (v < 0) return null;
      buf = (buf << 6) | v;
      bits += 6;
      if (bits >= 8) { bits -= 8; out += String.fromCharCode((buf >> bits) & 255); buf &= (1 << bits) - 1; }
    }
    return out;
  }
  // контрольная сумма: 4 знака в конце кода, ловит обрезанный или испорченный код
  function sum4(s) {
    var h = 7;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 16777213;
    return B64.charAt((h >> 18) & 63) + B64.charAt((h >> 12) & 63) + B64.charAt((h >> 6) & 63) + B64.charAt(h & 63);
  }
  function roundDeep(v) {
    if (typeof v === "number") return Math.round(v * 10000) / 10000;
    if (Array.isArray(v)) return v.map(roundDeep);
    if (v && typeof v === "object") { var o = {}; for (var k in v) o[k] = roundDeep(v[k]); return o; }
    return v;
  }
  // отличия cur от def (только ключи, которые есть в def); undefined — отличий нет
  function diffOf(cur, def) {
    if (def && typeof def === "object" && !Array.isArray(def) && cur && typeof cur === "object" && !Array.isArray(cur)) {
      var o = {}, n = 0;
      for (var k in def) {
        if (!Object.prototype.hasOwnProperty.call(cur, k)) continue;
        var d = diffOf(cur[k], def[k]);
        if (d !== undefined) { o[k] = d; n++; }
      }
      return n ? o : undefined;
    }
    cur = roundDeep(cur);
    return JSON.stringify(cur) === JSON.stringify(def) ? undefined : cur;
  }
  function leaves(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return 1;
    var n = 0;
    for (var k in o) n += leaves(o[k]);
    return n;
  }
  // настройки Minify без кода: по ним видно, меняли ли что-то в Minify после копирования кода
  function baseOf(kv) {
    return MKEYS.map(function (k) { return k + "=" + (given(kv[k]) ? kv[k] : ""); }).join(";");
  }
  function encodeCode(s, kv) {
    var json = JSON.stringify({ s: diffOf(s, DH_DEFAULTS) || {}, b: MKEYS.map(function (k) { return given(kv[k]) ? String(kv[k]) : ""; }) });
    json = json.replace(/[\u007f-￿]/g, function (ch) { return "\\u" + ("000" + ch.charCodeAt(0).toString(16)).slice(-4); });
    var body = b64enc(json);
    return CODE_TAG + body + sum4(body);
  }
  function decodeCode(raw) {
    var c = String(raw || "").replace(/[^A-Za-z0-9_\-]/g, "");
    if (!c) return null;
    if (c.substr(0, CODE_TAG.length) !== CODE_TAG || c.length < CODE_TAG.length + 6) return { err: "это не код Dota Helper" };
    var body = c.substring(CODE_TAG.length, c.length - 4);
    if (sum4(body) !== c.substr(c.length - 4)) return { err: "код обрезан или с опечаткой" };
    var json = b64dec(body);
    var o = json === null ? null : safe(function () { return JSON.parse(json); }, null);
    if (!o || !o.s || typeof o.s !== "object" || Array.isArray(o.s)) return { err: "код не читается" };
    var b = {};
    if (Array.isArray(o.b)) MKEYS.forEach(function (k, i) { b[k] = o.b[i] === undefined ? "" : String(o.b[i]); });
    return { s: o.s, b: b, n: Object.keys(o.s).length ? leaves(o.s) : 0, code: c };
  }
  // какие настройки Minify поменяли после копирования кода: для applyMinify(.., only)
  function sinceExport(kv, b) {
    var only = {};
    MKEYS.forEach(function (k) { only[k] = b[k] ? b[k] : kv[k]; });   // неизвестное «тогда» считаем неизменным
    return only;
  }
  function currentCode() { return encodeCode(S, minifyKV); }
  // совпадает ли код в Minify с тем, что сейчас в меню
  function codeSynced() {
    var d = JSON.stringify(diffOf(S, DH_DEFAULTS) || {});
    if (!code.ok) return d === "{}";
    return d === code.diff;
  }
  function codeText() {
    if (code.err) return "ошибка: " + code.err;
    if (!code.raw) return "не вставлен";
    return code.n ? "применён, настроек: " + code.n : "применён (всё стандартное)";
  }

  function readStored() {
    var places = [
      ["постоянное хранилище", function () { var p = pstore(); return p ? p.getItem(STORE_KEY) : null; }],
      ["память Dota", function () { return shared.saved; }],
      ["окно HUD", function () { return topPanel().GetAttributeString(STORE_KEY, ""); }]
    ];
    for (var i = 0; i < places.length; i++) {
      var raw = safe(places[i][1], null);
      if (!raw || typeof raw !== "string") continue;
      var rec = safe(function () { return JSON.parse(raw); }, null);
      if (rec && rec.s && typeof rec.s === "object") { rec.from = places[i][0]; return rec; }
    }
    return null;
  }

  function writeStored() {
    var raw = JSON.stringify({ v: 3, base: minifyText, cfg: code.raw, s: S });
    var where = [];
    var p = pstore();
    if (p) { try { p.setItem(STORE_KEY, raw); where.push("постоянно"); } catch (e) { logErr("persistentStorage", e); } }
    shared.saved = raw;
    shared.settings = JSON.parse(raw).s;
    if (safe(function () { topPanel().SetAttributeString(STORE_KEY, raw); return true; }, false)) where.push("окно");
    store.where = where.indexOf("постоянно") >= 0 ? "постоянно" : "до перезапуска Dota";
    store.dirty = false;
    store.savedAt = wall();
    store.writes++;
  }

  function loadSettings() {
    var s = clone(DH_DEFAULTS);
    var mf = readMinify();
    minifyKV = mf ? mf.kv : {};
    minifyText = mf ? baseOf(mf.kv) : "";
    applyMinify(s, mf);
    code = { raw: given(minifyKV.cfg) ? String(minifyKV.cfg).trim() : "", ok: false, n: 0, err: "", diff: "" };
    var c = code.raw ? decodeCode(code.raw) : null;
    if (c && c.err) code.err = c.err;
    else if (c) {
      merge(s, c.s);
      applyMinify(s, mf, sinceExport(minifyKV, c.b));
      code.ok = true;
      code.n = c.n;
    }
    code.diff = JSON.stringify(diffOf(s, DH_DEFAULTS) || {});
    var rec = readStored();
    store.from = code.ok ? "код из Minify" : "";
    // запомненное в этой сессии Dota главнее кода, если код с тех пор не меняли
    if (rec && (rec.cfg === undefined || rec.cfg === code.raw)) {
      merge(s, rec.s);
      store.from = rec.from;
      if (mf && rec.base !== minifyText) applyMinify(s, mf, parseKV(rec.base || ""));
    }
    return s;
  }

  // каждое изменение сразу попадает в общий объект, остальные места обновляем не чаще раза в секунду
  function save() {
    shared.settings = clone(S);
    store.dirty = true;
  }
  function flushSave(force) { if (store.dirty && (force || wall() - store.savedAt > 1)) writeStored(); }
  function storeText() {
    if (!store.writes) return store.from ? "загружены: " + store.from : (code.err ? "стандартные (код не подошёл)" : "стандартные + Minify");
    if (store.where === "постоянно") return "сохраняются навсегда";
    return codeSynced() ? "сохранены: код в Minify совпадает" : "до перезапуска Dota: перенеси код в Minify";
  }

  // ---------------- состояние ----------------
  var hud = null, root = null;
  var L = {};                        // панели интерфейса
  var G = { ox: 0, oy: 0, sx: 1, sy: 1, at: -1 };   // геометрия корня
  var cards = [];
  var oneshots = {};
  var prevClock = null;
  var bigShown = {};
  var roshanKilledAt = null, roshanManual = false, roshanKills = 0, roshanWin = [0, 0];
  var M = { state: -1, clock: null, map: "", mapKind: "dota", spectator: false, team: 0, hero: -1, lp: -1,
    paused: false, players: 0, bots: 0, lastClock: null, playersAt: -1, resets: 0, lastReset: "",
    mode: null, modeAt: -99, modeOverride: "auto", sawPick: false, preFirst: null, sig: "", diagDumped: false, entMode: null };
  var DIAG = { ticks: 0, last: "", lastAt: 0, count: 0 };
  var heroCache = { tick: -1, v: -1 };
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
      spSince: null, spWarnAt: -999, multi: 0, lastKillW: -999, lowHp: 0, dead: null, snap: null };
  }

  // ---------------- игра ----------------
  function sound(kind) {
    if (!S.sound && kind !== "click") return;
    var name = SOUNDS[kind];
    if (name) { try { Game.EmitSound(name); } catch (e) { logErr("sound", e); } }
  }
  function choiceSound(id) { for (var i = 0; i < ALL_SOUNDS.length; i++) if (ALL_SOUNDS[i][0] === id) return ALL_SOUNDS[i][2]; return ""; }
  function playChoice(id, force) {
    var name = choiceSound(id);
    if (!name || (!S.sound && !force)) return;
    try { Game.EmitSound(name); } catch (e) { logErr("sound", e); }
  }

  // Свой игрок и герой.
  // В обычном матче (не кастомке) Valve в своих HUD-скриптах берёт игрока и героя только через
  // Players.*: GetLocalPlayer, GetSelectedHeroID, GetPlayerSelectedHero. Game.GetAllPlayerIDs,
  // Game.GetPlayerInfo и Game.GetLocalPlayerInfo встречаются только в скриптах кастомок и в
  // обычном матче могут быть пустыми. Поэтому способов несколько: берём первый, что сработал,
  // и запоминаем какой (видно в «Главная → Состояние мода» и в «Проверке API»).
  var LP_WAYS = [
    ["GetLocalPlayer", function () { return Players.GetLocalPlayer(); }],
    ["GetLocalPlayerID", function () { return Game.GetLocalPlayerID(); }],
    ["LocalPlayerInfo", function () { var i = Game.GetLocalPlayerInfo(); return i ? i.player_id : -1; }],
    ["player_is_local", function () {
      var ids = playerIds();
      for (var i = 0; i < ids.length; i++) { var inf = Game.GetPlayerInfo(ids[i]); if (inf && inf.player_is_local) return ids[i]; }
      return -1;
    }]
  ];
  var lpSrc = "";
  function localPlayer() {
    for (var i = 0; i < LP_WAYS.length; i++) {
      var id = safe(LP_WAYS[i][1], -1);
      if (typeof id === "number" && id >= 0) { lpSrc = LP_WAYS[i][0]; return id; }
    }
    lpSrc = "не найден";
    return -1;
  }

  // все игроки: Game.GetAllPlayerIDs, а если он пуст (обычный матч), перебор Players.IsValidPlayerID
  function playerIds() {
    var ids = safe(function () { return Game.GetAllPlayerIDs(); }, null);
    if (ids && ids.length) return ids;
    var out = [], max = safe(function () { return Players.GetMaxPlayers(); }, 0) || 24;
    for (var i = 0; i < Math.min(max, 64); i++) {
      if (safe(function () { return Players.IsValidPlayerID(i); }, false)) out.push(i);
    }
    return out;
  }
  function teamOf(pid) {
    var info = safe(function () { return Game.GetPlayerInfo(pid); }, null);
    var t = info && info.player_team_id;
    if (t !== 2 && t !== 3) t = safe(function () { return Players.GetTeam(pid); }, 0);
    return t;
  }

  // Сущность есть, если Entities.IsValidEntity так говорит или если игра отдаёт её имя:
  // в обычном матче IsValidEntity может молчать или отвечать «нет» на живого героя.
  function isEnt(e) {
    if (typeof e !== "number" || !(e > 0)) return false;
    var v = safe(function () { return Entities.IsValidEntity(e); }, null);
    if (v === true || v === 1) return true;
    return unitName(e) !== "";
  }
  function unitName(e) {
    var n = safe(function () { return Entities.GetUnitName(e); }, "");
    return typeof n === "string" ? n : "";
  }
  // какого героя выбрал игрок, по имени («npc_dota_hero_axe»): это Players.*, работает и без Entities
  function pickedHero(pid) {
    if (!(pid >= 0)) return "";
    var n = safe(function () { return Players.GetPlayerSelectedHero(pid); }, "");
    return typeof n === "string" && n.indexOf("npc_dota_hero_") === 0 ? n : "";
  }
  // это мой настоящий герой: не иллюзия, и хозяин — я, либо имя совпало с выбранным и команда моя
  function mineHero(e, pid, want) {
    if (!isEnt(e)) return false;
    if (safe(function () { return Entities.IsIllusion(e); }, false)) return false;
    if (safe(function () { return Entities.IsRealHero(e); }, null) === false) return false;
    if (safe(function () { return Entities.GetPlayerOwnerID(e); }, null) === pid) return true;
    if (want && unitName(e) === want) {
      var t = safe(function () { return Entities.GetTeamNumber(e); }, 0);
      return !(M.team === 2 || M.team === 3) || !(t === 2 || t === 3) || t === M.team;
    }
    return false;
  }
  function firstMine(list, pid, want) {
    var hit = -1;
    (list || []).forEach(function (e) {
      if (hit > 0 || !mineHero(e, pid, want)) return;
      hit = e;
    });
    return hit;
  }
  // [название, функция(pid, имя выбранного героя), нужна ли проверка «это мой герой»]
  var HERO_WAYS = [
    ["HeroEntityIndex", function (pid) { return Players.GetPlayerHeroEntityIndex(pid); }, false],
    ["LocalPlayerInfo", function () { var i = Game.GetLocalPlayerInfo(); return i ? i.player_selected_hero_entity_index : -1; }, false],
    ["портрет", function () { return Players.GetLocalPlayerPortraitUnit(); }, true],
    ["список героев", function (pid, want) { return firstMine(Entities.GetAllHeroEntities(), pid, want); }, false],
    ["по имени героя", function (pid, want) { return want ? firstMine(Entities.GetAllEntitiesByClassname(want), pid, want) : -1; }, false],
    ["выделение", function (pid) { var l = Players.GetSelectedEntities(pid); return l && l.length ? l[0] : -1; }, true],
    ["QueryUnit", function (pid) { return Players.GetQueryUnit(pid); }, true]
  ];
  var heroSrc = "", heroPick = "";

  function myHero() {
    if (heroCache.tick === DIAG.ticks) return heroCache.v;
    heroCache.tick = DIAG.ticks;
    heroCache.v = findMyHero();
    return heroCache.v;
  }
  function findMyHero() {
    var pid = localPlayer();
    if (pid < 0) { heroSrc = "нет номера игрока"; heroPick = ""; return -1; }
    var want = heroPick = pickedHero(pid);
    for (var i = 0; i < HERO_WAYS.length; i++) {
      var w = HERO_WAYS[i];
      var ent = safe(function () { return w[1](pid, want); }, -1);
      if (w[2] ? mineHero(ent, pid, want) : isEnt(ent)) { heroSrc = w[0]; return ent; }
    }
    heroSrc = want ? "выбран, но сущность не найдена" : "не найден";
    return -1;
  }
  // имя героя для экрана: по сущности, а если её нет — по выбору игрока
  function myHeroUnit() {
    var h = myHero();
    return (h > 0 ? unitName(h) : "") || heroPick;
  }

  // Проверка API: что отвечает каждая функция, на которой держится поиск игрока и героя.
  // Строки видны на «Главной» и в отчёте в консоли: по скриншоту видно, что именно молчит.
  function show(v) {
    if (v === undefined) return "нет";
    if (v === null) return "null";
    if (typeof v === "string") return v === "" ? "«»" : v;
    if (Array.isArray(v)) return v.length + " шт";
    if (typeof v === "object") return "объект";
    return String(v);
  }
  function probe() {
    function q(fn) { try { var v = fn(); return show(v); } catch (e) { return "ошибка"; } }
    var pid = localPlayer();
    var he = safe(function () { return Players.GetPlayerHeroEntityIndex(pid); }, -1);
    var pu = safe(function () { return Players.GetLocalPlayerPortraitUnit(); }, -1);
    var want = pickedHero(pid);
    var heroes = safe(function () { return Entities.GetAllHeroEntities(); }, null);
    return [
      "игрок: GetLocalPlayer " + q(function () { return Players.GetLocalPlayer(); }) + " · GetLocalPlayerID " +
        q(function () { return Game.GetLocalPlayerID(); }) + " · LocalPlayerInfo " + q(function () { return Game.GetLocalPlayerInfo(); }),
      "выбран: " + q(function () { return Players.GetPlayerSelectedHero(pid); }) + " · id " + q(function () { return Players.GetSelectedHeroID(pid); }) +
        " · команда " + q(function () { return Players.GetTeam(pid); }),
      "HeroEntityIndex " + show(he) + " · IsValidEntity " + q(function () { return Entities.IsValidEntity(he); }) +
        " · имя " + q(function () { return Entities.GetUnitName(he); }) + " · хозяин " + q(function () { return Entities.GetPlayerOwnerID(he); }),
      "портрет " + show(pu) + " · имя " + q(function () { return Entities.GetUnitName(pu); }) + " · хозяин " +
        q(function () { return Entities.GetPlayerOwnerID(pu); }) + " · выделено " + q(function () { return Players.GetSelectedEntities(pid); }),
      "героев на карте " + show(heroes) + (heroes && heroes.length ? " (первый " + heroes[0] + " " + show(unitName(heroes[0])) + ")" : "") +
        " · по имени " + (want ? q(function () { return Entities.GetAllEntitiesByClassname(want); }) : "—"),
      "игроки: GetAllPlayerIDs " + q(function () { return Game.GetAllPlayerIDs(); }) + " · IsValidPlayerID " + playerIds().length +
        " · PlayerInfo " + q(function () { return Game.GetPlayerInfo(pid); }) + " · карта " + q(function () { var m = Game.GetMapInfo(); return m && m.map_display_name; })
    ];
  }

  // запасные способы — только если игра вообще не назвала команду (1 — это зрители, им верим)
  function myTeam(lp, hero) {
    function known(t) { return typeof t === "number" && t > 0; }
    var t = lp >= 0 ? safe(function () { return Players.GetTeam(lp); }, 0) : 0;
    if (!known(t)) {
      var info = safe(function () { return Game.GetLocalPlayerInfo(); }, null);
      if (info && known(info.player_team_id)) t = info.player_team_id;
    }
    if (!known(t) && hero > 0) t = safe(function () { return Entities.GetTeamNumber(hero); }, 0);
    return known(t) ? t : 0;
  }

  // Режим матча: Dota вешает класс DOTA_GAMEMODE_<режим> (Турбо — DOTA_GAMEMODE_TURBO) на HUD
  // или панель выше: по нему Valve в своём CSS прячет и показывает части интерфейса. Где именно он
  // висит, точно не известно, поэтому смотрим все панели от скрипта до корня окна и всех детей
  // HUD. Если нашёлся класс Турбо, это Турбо, даже если рядом есть другой.
  var MODES = [["TURBO", "Турбо"], ["ALL_DRAFT", "All Pick"], ["AP", "All Pick"], ["SD", "Single Draft"],
    ["RD", "Random Draft"], ["CM", "Captains Mode"], ["CD", "Captains Draft"], ["AR", "All Random"],
    ["ABILITY_DRAFT", "Ability Draft"], ["ARDM", "All Random Deathmatch"], ["1V1MID", "1 на 1 мид"],
    ["MO", "Mid Only"], ["LP", "Least Played"], ["BD", "Balanced Draft"], ["REVERSE_CM", "Reverse CM"],
    ["TUTORIAL", "Обучение"], ["EVENT", "Ивент"], ["CUSTOM", "Кастомная игра"]];
  function panelName(p) { return safe(function () { return p.id || p.paneltype || "?"; }, "?") || "?"; }
  function modePanels() {
    var list = [], p = ctx, n = 0;
    while (p && n < 40) { list.push(p); p = safe(function () { return p.GetParent(); }, null); n++; }
    var h = hud || findHud();
    if (h) {
      list.push(h);
      (safe(function () { return h.Children(); }, []) || []).forEach(function (c) { list.push(c); });
    }
    return list;
  }
  function detectMode() {
    var found = {}, any = false;
    modePanels().forEach(function (p) {
      MODES.forEach(function (m) {
        if (found[m[0]]) return;
        if (safe(function () { return p.BHasClass("DOTA_GAMEMODE_" + m[0]); }, false)) { found[m[0]] = panelName(p); any = true; }
      });
    });
    if (!any) return null;
    var pick = null, all = [];
    MODES.forEach(function (m) { if (found[m[0]]) { all.push(m[0]); if (!pick) pick = m; } });
    return { id: pick[0], name: pick[1], where: found[pick[0]], all: all.join(", ") };
  }

  // Турбо по пассивному золоту. С патча 7.42 оно 90 в минуту (1,5 в секунду) и не растёт, в Турбо
  // вдвое больше. Берём отрезки по 10 с игрового времени, где у игрока не менялись ластхиты,
  // денаи, убийства, помощи и смерти, и смотрим, сколько золота он заработал. Руны, башни и
  // прочее только прибавляют, поэтому самые медленные отрезки близки к пассивному золоту.
  // Смотрим всех игроков своей команды (зритель — всех): у кого-то отрезок без добиваний найдётся.
  var TURBO_GPS = 2.1;               // порог, золота в секунду (обычная игра 1,5, Турбо 3)
  var PG = newPG();
  function newPG() { return { w: {}, rates: [], est: null, done: false, at: -99 }; }
  function passiveSample(clock) {
    if (PG.done || clock === null || M.state !== ST_IN_PROGRESS || clock < 1) return;
    if (clock > 600) { PG.done = true; return; }
    var now = wall();
    if (now - PG.at < 0.5) return;
    PG.at = now;
    playerIds().forEach(function (pid) {
      var info = safe(function () { return Game.GetPlayerInfo(pid); }, null);
      var team = teamOf(pid);
      if (team !== 2 && team !== 3) return;
      if ((M.team === 2 || M.team === 3) && team !== M.team) return;   // данные врагов могут приходить с задержкой
      var cs = info ? info.player_connection_state : 2;
      if (cs === 3 || cs === 4) return;                                 // отключился или покинул игру
      passiveOne(pid, clock);
    });
    if (PG.rates.length >= 8 && clock >= 180) PG.done = true;
  }
  function passiveOne(pid, clock) {
    var g = safe(function () { return Players.GetTotalEarnedGold(pid); }, null);
    if (typeof g !== "number" || !isFinite(g)) return;
    var sig = [safe(function () { return Players.GetLastHits(pid); }, 0), safe(function () { return Players.GetDenies(pid); }, 0),
      safe(function () { return Players.GetKills(pid); }, 0), safe(function () { return Players.GetAssists(pid); }, 0),
      safe(function () { return Players.GetDeaths(pid); }, 0)].join("|");
    var w = PG.w[pid];
    if (!w || sig !== w.sig || g < w.g0 || clock < w.t0) { PG.w[pid] = { t0: clock, g0: g, sig: sig }; return; }
    var dt = clock - w.t0;
    if (dt < 10) return;
    var r = (g - w.g0) / dt;
    w.t0 = clock;
    w.g0 = g;
    if (dt > 20 || r < 0.5 || r > 20) return;   // пропуск в замерах или странное значение
    PG.rates.push(Math.round(r * 100) / 100);
    // самый медленный отрезок; когда отрезков много, второй по медленности (один странный не решает)
    var sorted = PG.rates.slice().sort(function (x, y) { return x - y; });
    PG.est = sorted[sorted.length >= 5 ? 1 : 0];
  }
  function passiveVerdict() { return PG.rates.length >= 3 ? (PG.est >= TURBO_GPS ? "turbo" : "normal") : null; }
  function passiveText() {
    if (!PG.rates.length) return M.clock !== null && M.clock >= 1 ? "измеряю" : "начну с 0:00";
    var v = passiveVerdict();
    return Math.round(PG.est * 60) + " в минуту, замеров " + PG.rates.length + (v ? (v === "turbo" ? " → Турбо" : " → обычный") : "");
  }

  // Турбо: выбор в меню > класс Турбо > пассивное золото > другой класс режима > длина подготовки
  // (в Турбо часы стартуют с -1:00, в обычной игре с -1:30; годится, только если мод видел выбор героев).
  function turboInfo() {
    if (M.modeOverride === "turbo") return { on: true, src: "вручную" };
    if (M.modeOverride === "normal") return { on: false, src: "вручную" };
    if (M.mode && M.mode.id === "TURBO") return { on: true, src: "класс HUD" };
    var pv = passiveVerdict();
    if (pv === "turbo") return { on: true, src: "пассивное золото ×2" + (M.mode ? " (класс HUD: " + M.mode.name + ")" : "") };
    if (M.mode) return { on: false, src: "класс HUD: " + M.mode.name };
    if (pv === "normal") return { on: false, src: "пассивное золото" };
    if (M.sawPick && M.preFirst !== null) {
      if (M.preFirst > -64 && M.preFirst < -50) return { on: true, src: "подготовка 1:00" };
      if (M.preFirst <= -80) return { on: false, src: "подготовка 1:30" };
    }
    return { on: false, src: "пока не ясно, считаю обычным (золото проверю после 0:00)" };
  }
  function isTurbo() { return turboInfo().on; }

  function zoneOk(zone) {
    if (M.spectator) return false;
    var hero = myHero();
    if (hero > 0 ? !Entities.IsAlive(hero) : selfDead(M.lp)) return false;
    var p = myPos();
    if (!p) return true;          // где герой, неизвестно: подсказку показываем
    if (zone === "safelane") return inSafelane(p[0], p[1], M.team);
    if (zone === "own_jungle") return inOwnJungle(p[0], p[1], M.team);
    return true;
  }

  function timersActive() { return M.mapKind !== "custom" || S.allMaps; }

  function mapKindOf(name) {
    var n = String(name || "").toLowerCase();
    if (!n || n === "start" || /(^|[\/\\])start(\.vpk)?$/.test(n)) return "dota";
    if (n.indexOf("hero_demo") >= 0 || n.indexOf("demo") >= 0) return "demo";
    if (/(^|[\/\\])dota(\.vpk)?$/.test(n) || n === "dota") return "dota";
    if (n.indexOf("dota") >= 0 && n.indexOf("addon") < 0) return "dota";
    return "custom";
  }

  // «start» — так в обычном матче называется и карта меню, и карта игры: её смена не значит новый матч
  function menuMap(n) { n = String(n || "").toLowerCase(); return !n || n === "start" || /(^|[\/\\])start(\.vpk)?$/.test(n); }

  function modeText() {
    if (safe(function () { return Game.IsInToolsMode(); }, false)) return "Workshop Tools";
    if (M.mapKind === "demo") return "Демо героя";
    if (isTurbo()) return "Турбо" + (M.spectator ? " (зритель)" : "");
    if (M.mode) return M.mode.name + (M.spectator ? " (зритель)" : "");
    if (M.spectator) return "Зритель или повтор";
    if (M.mapKind === "custom") return "Кастомная карта";
    if (M.players > 0 && M.bots > 0) return "Матч с ботами (" + M.bots + ")";
    return "Обычный матч";
  }

  function updateMatch() {
    var st = safe(function () { return Game.GetState(); }, -1);
    if (typeof st !== "number") st = -1;
    var lp = localPlayer();
    var hero = myHero();
    var team = myTeam(lp, hero);
    var mi = safe(function () { return Game.GetMapInfo(); }, null);
    var map = mi ? (mi.map_display_name || mi.map_name || "") : "";
    var raw = safe(function () { return Game.GetDOTATime(false, true); }, null);
    if (typeof raw !== "number" || !isFinite(raw)) raw = null;
    // часы идут на подготовке и в игре; если стадия неизвестна, верим самим часам
    var running = st === ST_PRE_GAME || st === ST_IN_PROGRESS ||
      ((st < 0 || st === 9 || st > 12) && raw !== null && raw !== 0);
    var clock = running ? raw : null;

    var reason = null;
    if (M.state >= ST_PRE_GAME && M.state <= ST_POST_GAME && st >= 1 && st < ST_PRE_GAME) reason = "новое лобби";
    else if (M.lastClock !== null && clock !== null && clock < M.lastClock - 10) reason = "время пошло назад (новый матч или перемотка)";
    else if (M.hero > 0 && hero > 0 && hero !== M.hero && st >= ST_PRE_GAME) reason = "другой герой";
    else if (M.map && map && map !== M.map && M.lastClock !== null && !menuMap(M.map) && !menuMap(map)) reason = "другая карта";
    if (reason) resetMatch(reason);

    if (st >= 2 && st < ST_PRE_GAME) M.sawPick = true;
    if (st === ST_PRE_GAME && clock !== null && M.preFirst === null && M.sawPick) M.preFirst = clock;
    M.state = st;
    M.clock = clock;
    M.team = team;
    M.lp = lp;
    if (hero > 0) M.hero = hero;
    M.map = map || M.map;
    M.mapKind = mapKindOf(M.map);
    // HUD знает режим обычной Dota: значит, и карта обычная, как бы она ни называлась
    if (M.mapKind === "custom" && M.mode && M.mode.id !== "CUSTOM" && M.mode.id !== "EVENT") M.mapKind = "dota";
    var spect = (team !== 2 && team !== 3) || !!safe(function () { return lp >= 0 && Players.IsSpectator(lp); }, false);
    if (spect !== M.spectator) clearEnemies();   // сменилась сторона: старые записи врагов не годятся
    M.spectator = spect;
    M.paused = safe(function () { return Game.IsGamePaused(); }, false);
    if (clock !== null) M.lastClock = clock;
    passiveSample(clock);

    var now = wall();
    if (now - M.modeAt > 2) { M.modeAt = now; M.mode = detectMode(); }
    if (now - M.playersAt > 2) {
      M.playersAt = now;
      var pl = 0, bots = 0;
      playerIds().forEach(function (pid) {
        var t = teamOf(pid);
        if (t !== 2 && t !== 3) return;
        pl++;
        var info = safe(function () { return Game.GetPlayerInfo(pid); }, null);   // в обычном матче её может не быть
        if (info && (!info.player_steamid || info.player_steamid === "0")) bots++;
      });
      M.players = pl;
      M.bots = bots;
    }

    // в консоль: что мод понял о матче (только когда что-то поменялось)
    var unit = hero > 0 ? (unitName(hero) || "?") : (heroPick ? "нет (выбран " + heroPick + ")" : "нет");
    var ti = turboInfo();
    var sig = st + "|" + lp + "|" + team + "|" + unit + "|" + (M.mode ? M.mode.id : "") + "|" + ti.on + "|" + (clock === null ? "-" : "+");
    if (sig !== M.sig) {
      M.sig = sig;
      $.Msg("[DotaHelper] матч: " + (STAGES[st] || ("стадия " + st)) + " · игрок " + lp + " · команда " + team +
        " · герой " + unit + (hero > 0 ? " (" + heroSrc + ")" : "") + " · режим " + modeText() + " (" + ti.src + ")" +
        " · часы " + (clock === null ? "стоят" : fmt(clock)) + " · карта " + (map || "?"));
    }
    // если к 1:30 игры мод не нашёл героя или класс режима, один раз за матч пишет подробный отчёт
    if (!M.diagDumped && clock !== null && clock >= 90 && !spect && (hero < 0 || !M.mode)) {
      M.diagDumped = true;
      dumpDiag(hero < 0 ? "герой не найден" : "класс режима не найден");
    }
  }

  // Подробный отчёт в консоль Dota: им можно поделиться, если мод не видит героя или режим.
  function dumpDiag(why) {
    heroCache.tick = -1;
    myHero();
    var pid = localPlayer();
    var lines = [
      "отчёт" + (why ? " (" + why + ")" : "") + " · v" + DH_VERSION + " · " + (HOST === "hud" ? "главный HUD" : "магазин"),
      "API: Players " + typeof Players + ", Entities " + typeof Entities + ", Game " + typeof Game + ", IsValidEntity " +
        safe(function () { return typeof Entities.IsValidEntity; }, "нет") + ", GetTotalEarnedGold " +
        safe(function () { return typeof Players.GetTotalEarnedGold; }, "нет"),
      "игрок: " + LP_WAYS.map(function (w) { return w[0] + "=" + safe(w[1], "—"); }).join(", "),
      "герой: " + HERO_WAYS.map(function (w) {
        var e = safe(function () { return w[1](pid, heroPick); }, "—");
        return w[0] + "=" + e + (isEnt(e) ? " " + unitName(e) : "");
      }).join(", "),
      "выбран: " + (heroPick || "—") + " · герой найден через: " + heroSrc,
      "режим: " + modeText() + " (" + turboInfo().src + ") · классы: " + (M.mode ? M.mode.all + " на " + M.mode.where : "нет") +
        " · золото: " + passiveText(),
      "панели: " + modePanels().slice(0, 12).map(panelName).join(" < ")
    ].concat(probe().concat(screenProbe()).map(function (l) { return "API " + l; })).concat([
      "настройки: " + storeText() + " · код: " + codeText()
    ]);
    lines.forEach(function (l, i) { $.Msg("[DotaHelper] " + (i ? "· " : "") + l); });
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
    roshanKills = 0;
    roshanWin = [0, 0];
    prevClock = null;
    bigShown = {};
    clearEnemies();
    H = newHeroState();
    R.by = {}; R.list = []; R.adv = 0;
    HB.bars = []; SELF.pos = null;
    M.lastClock = null;
    M.hero = -1;
    M.modeOverride = "auto";
    M.preFirst = null;
    M.diagDumped = false;
    PG = newPG();
    if (reason !== "новое лобби") M.sawPick = false;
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

  // ---------------- элементы на экране ----------------
  // Каждый элемент лежит во внешней панели с position (её двигаем мышью), внутри панель
  // с ui-scale (размер). Позиция хранится в долях экрана, поэтому переживает смену разрешения.
  var ELEMENTS = [
    { id: "timers", name: "Таймеры", w: 270, h: 260 },
    { id: "missing", name: "Враги", w: 250, h: 230 },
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
    // после перестройки старые панели недействительны: пулы начинаем заново
    calib = [];
    FX.dots = []; FX.segs = []; FX.parts = []; FX.rings = []; FX.ring = null; FX.pts = []; FX.chain = []; FX.spring = null; FX.mode = "";
    for (var k in E) E[k].mk = null;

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

    L.world = mk("Panel", root, "DotaHelperWorld", { width: "100%", height: "100%" });
    L.world.hittest = false;
    L.world.hittestchildren = false;
    WB.pool = [];
    HBN.pool = [];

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

  // Окно «Враги»: уровень, таймер возрождения, где и сколько секунд назад ты их видел.
  function buildMissingWin() {
    var w = frame(elOuter("missing"), "DotaHelperMissing", 250, "ВРАГИ");
    L.mw = w;
    // крестик: скрыть окно (вернуть — меню → Враги)
    var x = btn(w.head, "DotaHelperMissingClose", { width: "20px", height: "20px", borderRadius: "6px", marginLeft: "8px",
      verticalAlign: "center", backgroundColor: "#ffffff0a" }, function () {
      setP("enemies.list", false);
      changed();
      note("misshide", "Окно «Враги» скрыто", "Вернуть: меню → Враги → «Окно «Враги»»", T.sub, 4, "");
    }, { hint: "Скрыть окно «Враги»" });
    x.style.opacity = "0.75";
    var xi = mk("Panel", x, "", { width: "100%", height: "100%", transform: "scaleX(0.7) scaleY(0.7)" });
    cross(xi, T.sub);
    L.mwClose = x;
    var list = mk("Panel", w.f, "", { width: "100%", flowChildren: "down", padding: "4px 0px 6px 0px" });
    L.miss = [];
    for (var j = 0; j < 5; j++) {
      var r = mk("Panel", list, "", { width: "100%", height: "38px", padding: "0px 12px" });
      var img = mk("Image", r, "", { width: "28px", height: "28px", verticalAlign: "center", borderRadius: "7px",
        border: "1px solid " + T.line2, backgroundColor: T.card2 });
      scaleImg(img);
      var n = lbl(r, "", { fontSize: "13px", fontWeight: "bold", color: T.text, marginLeft: "38px", marginTop: "3px" });
      var z = lbl(r, "", { fontSize: "11px", color: T.sub, marginLeft: "38px", marginTop: "19px" });
      var t = lbl(r, "", { fontSize: "14px", fontWeight: "bold", horizontalAlign: "right", verticalAlign: "center" });
      L.miss.push({ row: r, img: img, name: n, zone: z, time: t });
    }
    // обычный матч: кто на виду, мод узнаёт только по значкам героев, пока зажат Alt
    L.mwHint = lbl(w.f, "", { fontSize: "11px", color: T.sub, margin: "0px 12px 7px 12px" });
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
  // Окно возрождения Рошана после kill-го убийства в матче (с 1), в секундах после смерти.
  function roshanWindow(kill) {
    var O = DH_OBJECTIVES;
    var base = Math.max(O.roshanMinBase, O.roshanBase - (Math.max(1, kill) - 1) * O.roshanStep);
    var w = [base, base + O.roshanSpread];
    return isTurbo() ? [w[0] / 2, w[1] / 2] : w;
  }
  function tormentorRespawn() { return DH_OBJECTIVES.tormentorRespawn / (isTurbo() ? 2 : 1); }
  function minutes(sec) { var m = sec / 60; return (Math.round(m * 10) / 10).toString().replace(".", ","); }

  function roshanKilled(t, manual) {
    if (t === null || t === undefined || !S.roshan.on) return;
    // Рошан ещё точно мёртв: это та же смерть. Повторная ручная отметка не нужна, а событие от
    // игры заменяет ручную отметку (она могла быть неточной).
    var same = roshanKilledAt !== null && t - roshanKilledAt < roshanWin[0];
    if (same && (manual || !roshanManual)) {
      if (manual) note("roshan_dup@" + Math.round(t), "Рошан уже отмечен", "убит в " + fmt(roshanKilledAt), "#9e9e9e", 2, "");
      return;
    }
    if (!same) roshanKills++;
    roshanKilledAt = t;
    roshanManual = !!manual;
    roshanWin = roshanWindow(roshanKills);
    var lo = t + roshanWin[0], hi = t + roshanWin[1], aegis = DH_OBJECTIVES.aegis;
    oneshots.roshan_min = { id: "roshan_min", label: "Рошан может ожить", at: [lo], lead: 60, period: roshanWin[0], color: "#ef5350", sound: "roshan", flash: true, sub: "окно " + fmt(lo) + " – " + fmt(hi) };
    oneshots.roshan_max = { id: "roshan_max", label: "Рошан точно жив", at: [hi], lead: 0.01, color: "#ef5350", sound: "roshan", panel: false };
    oneshots.aegis = { id: "aegis", label: "Аегис исчезнет", at: [t + aegis], lead: 30, period: aegis, color: "#ffd54f", sound: "soft" };
    note("roshan@" + Math.round(t), "Рошан убит" + (roshanKills > 1 ? " (" + roshanKills + "-й раз)" : "") + (manual ? ", вручную" : ""),
      "возрождение " + fmt(lo) + " – " + fmt(hi), "#ef5350", 6, "roshan");
  }

  function roshanReset() {
    roshanKilledAt = null;
    roshanWin = [0, 0];
    delete oneshots.roshan_min; delete oneshots.roshan_max; delete oneshots.aegis;
  }

  function tormentorKilled(t) {
    if (t === null || t === undefined) return;
    var period = tormentorRespawn(), back = t + period;
    var key = "tormentor_back_" + Math.round(t);
    oneshots[key] = { id: key, label: "Торментор возродится", at: [back], lead: 30, period: period, color: "#7986cb", sound: "soft" };
    note("tormentor_kill@" + Math.round(t), "Торментор убит", "вернётся в " + fmt(back), "#7986cb", 5);
  }

  // ---------------- таймеры ----------------
  function schedule(d) {
    var r = { start: d.start, interval: d.interval || 0, until: d.until || 0, lead: d.lead };
    if (d.turbo && isTurbo()) for (var k in d.turbo) r[k] = d.turbo[k];
    if (r.lead === "rune") r.lead = S.runeLead;
    return r;
  }
  function ruleText(d) { return d.rule + (d.turbo && isTurbo() ? " (сейчас Турбо)" : ""); }

  function timerRules() {
    var out = [];
    if (timersActive()) {
      DH_TIMER_DEFS.forEach(function (d) {
        var t = S.timers[d.id];
        if (!t || !t.on) return;
        var sc = schedule(d), rune = d.kind === "rune" && d.id !== "wisdom";
        var r = { id: d.id, label: d.label, color: d.color, kind: d.kind, zone: d.zone, panel: d.panel,
          lead: sc.lead, sound: t.sound ? (d.kind === "pull" ? "pull" : d.kind === "rune" ? "rune" : "soft") : "",
          flash: d.kind === "rune", big: rune };
        if (sc.interval > 0) { r.start = sc.start; r.interval = sc.interval; if (sc.until) r.until = sc.until; }
        else r.at = [sc.start];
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
  // Убийства, смерти и уровень — из Players.*: это работает в любом матче. Ульту, предметы, ТП,
  // очки навыков и HP мод берёт из «снимка» героя: в кастомках из Entities.*, а в обычном матче
  // (там Entities молчат) из того же, что видит игрок: нижней панели HUD.
  function checkHero(clock) {
    var lp = localPlayer();
    var k = safe(function () { return Players.GetKills(lp); }, null);
    var d = safe(function () { return Players.GetDeaths(lp); }, null);
    var lv = safe(function () { return Players.GetLevel(lp); }, null);
    var died = H.deaths !== null && d !== null && d > H.deaths;
    if (H.kills !== null && k !== null && k > H.kills) onKill(k - H.kills);
    if (died) onDeath(clock, lp);
    if (H.level !== null && lv !== null && lv > H.level) onLevel(lv);
    H.kills = k; H.deaths = d; H.level = lv;
    checkRespawn(clock, lp, died, d === null);

    var snap = selfSnapshot(lp);
    H.snap = snap;
    H.lowHp = 0;
    if (!snap || !snap.alive) return;
    if (S.hero.lowHp > 0 && snap.hpPct > 0 && snap.hpPct <= S.hero.lowHp) H.lowHp = snap.hpPct;
    if (!snap.mine) return;          // в панели HUD сейчас другой юнит (курьер, крип): ждём
    checkUlt(snap, clock);
    checkItems(snap, clock);
    checkTp(snap, clock);
    checkSkillPoints(snap, clock);
  }

  // жив ли свой герой: секунды до возрождения из Players.*, запасной путь — верхняя панель
  function selfDead(lp) {
    var rs = safe(function () { return Players.GetRespawnSeconds(lp); }, null);
    if (typeof rs === "number" && rs > 0) return true;
    var me = R.by[lp];
    return !!(me && me.tbDead);
  }

  function checkRespawn(clock, lp, died, noCounter) {
    var dead = selfDead(lp);
    if (H.dead === false && dead && noCounter) onDeath(clock, lp);     // счётчик смертей молчит
    if (H.dead === true && !dead) onRespawn(clock);
    H.dead = dead;
  }

  function onKill(n) {
    var now = wall();
    H.multi = (now - H.lastKillW < 18) ? H.multi + n : n;
    H.lastKillW = now;
    playChoice(S.hero.killSound);
    if (!S.fx.killFx) return;
    flash("#ffca28", 1.1, 1);
    centerFx(MULTI[clamp(H.multi, 1, MULTI.length) - 1], "#ffca28", 1.4, 72, H.multi > 1 ? "серия убийств" : "");
  }

  function onDeath(clock, lp) {
    playChoice(S.hero.deathSound);
    if (S.fx.deathFx) flash("#607d8b", 1.4, 0.9);
    if (!S.hero.death) return;
    var bb = safe(function () { return Players.CanPlayerBuyback(lp); }, null);
    var resp = safe(function () { return Players.GetRespawnSeconds(lp); }, 0);
    var sub = (resp > 0 ? "возрождение через " + Math.ceil(resp) + " с · " : "") +
      (bb === null ? "" : (bb ? "байбек доступен" : "байбека нет"));
    note("death@" + Math.round(clock), "Ты погиб", sub, bb ? "#ffd54f" : "#90a4ae", 5, "");
  }

  function onRespawn(clock) {
    playChoice(S.hero.respawnSound);
    if (S.fx.deathFx) flash("#69f0ae", 0.9, 0.6);
    if (S.hero.respawnNote) note("respawn@" + Math.round(clock), "Ты возродился", "", "#69f0ae", 3, "");
  }

  function onLevel(lv) {
    if (!S.fx.levelFx) return;
    flash("#40c4ff", 0.8, 0.7);
    centerFx("УРОВЕНЬ " + lv, "#40c4ff", 1.2, 64);
  }

  // Снимок героя: { src, alive, mine, hpPct, ult: [{key, onCd}], items: [{key, name, rem}],
  // tp: true/false/null (null — неизвестно), sp: свободные очки или null }
  function selfSnapshot(lp) {
    var hero = myHero();
    return hero > 0 ? entSnapshot(hero) : hudSnapshot(lp);
  }

  function entSnapshot(hero) {
    if (!Entities.IsAlive(hero)) return { src: "Entities", alive: false, mine: true };
    var s = { src: "Entities", alive: true, mine: true, hpPct: safe(function () { return Entities.GetHealthPercent(hero); }, null),
      ult: [], items: [], tp: null, sp: safe(function () { return Entities.GetAbilityPoints(hero); }, null) };
    for (var i = 0; i < 8; i++) {
      var ab = Entities.GetAbility(hero, i);
      if (ab < 0 || Abilities.GetAbilityType(ab) !== ULTIMATE || Abilities.GetLevel(ab) <= 0) continue;
      s.ult.push({ key: ab, onCd: !Abilities.IsCooldownReady(ab) });
    }
    [0, 1, 2, 3, 4, 5, NEUTRAL_SLOT].forEach(function (slot) {
      var it = safe(function () { return Entities.GetItemInSlot(hero, slot); }, -1);
      if (it === undefined || it === null || it < 0) return;
      s.items.push({ key: it, name: Abilities.GetAbilityName(it), rem: safe(function () { return Abilities.GetCooldownTimeRemaining(it); }, 0) });
    });
    var tp = safe(function () { return Entities.GetItemInSlot(hero, TP_SLOT); }, -1);
    var ok = tp >= 0;
    if (ok && typeof Items !== "undefined" && has(Items, "GetCurrentCharges")) ok = safe(function () { return Items.GetCurrentCharges(tp); }, 1) > 0;
    s.tp = ok || travelBoots(s.items);
    return s;
  }

  function travelBoots(items) {
    return items.some(function (x) { return String(x.name).indexOf("item_travel_boots") === 0; });
  }

  // ---- нижняя панель HUD: способности, предметы, HP ----
  // id панелей из hud_reborn.xml текущей версии: abilities, inventory_list, inventory_list2,
  // inventory_tpscroll_slot, inventory_neutral_slot, health_mana. У панели способности
  // (DOTAAbilityPanel) игра ставит классы in_cooldown, could_level_up, no_item, is_passive,
  // AbilityMaxLevelN; имя лежит в DOTAAbilityImage.abilityname или DOTAItemImage.itemname.
  var HUDP = { at: -99, h: null, abil: null, inv: [], tp: null, neutral: null, hm: null };
  var HS = { at: -99, last: null };  // последнее, что прочитано из панели HUD (для «Проверки API»)
  function fct(p, id) { return p ? safe(function () { return p.FindChildTraverse(id); }, null) : null; }
  function textOf(p) { return p ? String(safe(function () { return p.text; }, "") || "") : ""; }
  function numIn(t) { var m = String(t).replace(/\s/g, "").match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; }
  function hasCls(p, c) { return !!safe(function () { return p.BHasClass(c); }, false); }
  function kids(p) { return p ? (safe(function () { return p.Children(); }, null) || []) : []; }
  function hudPanels() {
    var now = wall(), h = hud || findHud();
    var ok = HUDP.abil ? safe(function () { return HUDP.abil.IsValid(); }, false) : true;
    if (HUDP.h === h && ok && now - HUDP.at < (HUDP.abil ? 10 : 3)) return HUDP;
    HUDP.at = now;
    HUDP.h = h;
    HUDP.abil = fct(h, "abilities");
    HUDP.inv = [fct(h, "inventory_list"), fct(h, "inventory_list2")].filter(function (p) { return !!p; });
    HUDP.tp = fct(h, "inventory_tpscroll_slot");
    HUDP.neutral = fct(h, "inventory_neutral_slot");
    HUDP.hm = fct(h, "health_mana");
    return HUDP;
  }
  function isAbilityPanel(p) {
    var t = safe(function () { return p.paneltype; }, "");
    return t === "DOTAAbilityPanel" || (!t && !!fct(p, "AbilityButton"));
  }
  function abilityInfo(p, item) {
    var img = fct(p, item ? "ItemImage" : "AbilityImage");
    var name = img ? String(safe(function () { return item ? img.itemname : img.abilityname; }, "") || "") : "";
    var maxLv = -1;
    for (var i = 0; i <= 9 && maxLv < 0 && !item; i++) if (hasCls(p, "AbilityMaxLevel" + i)) maxLv = i;
    var cd = hasCls(p, "in_cooldown");
    return { name: name, cd: cd, cdT: cd ? numIn(textOf(fct(p, "CooldownTimer"))) : null, passive: hasCls(p, "is_passive"),
      noLevel: hasCls(p, "no_level"), canLevel: hasCls(p, "could_level_up"), noItem: hasCls(p, "no_item"), maxLv: maxLv,
      charges: numIn(textOf(fct(p, "ItemCharges"))) };
  }
  // ульта по панели: способность с максимальным уровнем 3 (у обычных 4, у врождённых 0–1)
  function hudUlt(abil) {
    var u = null;
    abil.forEach(function (a) { if (a.maxLv === 3 && a.name && a.name.indexOf("special_bonus") !== 0) u = a; });
    return u;
  }
  function readHud() {
    var P = hudPanels(), out = { abil: [], items: [], tp: null, neutral: null, hp: null, hpMax: null };
    kids(P.abil).forEach(function (p) {
      if (!isAbilityPanel(p)) return;
      var a = abilityInfo(p, false);
      if (a.name && a.name.indexOf("generic_hidden") < 0) out.abil.push(a);
    });
    var slot = 0;
    P.inv.forEach(function (list) {
      kids(list).forEach(function (p) {
        if (!isAbilityPanel(p)) return;
        var a = abilityInfo(p, true);
        a.slot = slot++;
        out.items.push(a);
      });
    });
    if (P.tp) out.tp = abilityInfo(P.tp, true);
    if (P.neutral) { out.neutral = abilityInfo(P.neutral, true); out.neutral.slot = NEUTRAL_SLOT; }
    if (P.hm) {
      var t = textOf(fct(P.hm, "HealthLabel")).replace(/\s/g, "");
      var m = t.match(/^(\d+)\/(\d+)/);
      if (m) { out.hp = parseInt(m[1], 10); out.hpMax = parseInt(m[2], 10); }
      else {
        var bar = fct(P.hm, "HealthProgress");
        var v = bar ? safe(function () { return bar.value; }, null) : null, mx = bar ? safe(function () { return bar.max; }, null) : null;
        if (typeof v === "number" && mx > 0) { out.hp = v; out.hpMax = mx; }
      }
    }
    return out;
  }

  // В HUD видно выбранный юнит: если ты выделил курьера, панель покажет его. Своему герою
  // верим, когда портрет — это твой герой (или игра не называет ни того, ни другого).
  function hudShowsMine(lp) {
    var he = safe(function () { return Players.GetPlayerHeroEntityIndex(lp); }, -1);
    var pu = safe(function () { return Players.GetLocalPlayerPortraitUnit(); }, -1);
    if (he > 0 && pu > 0) return he === pu;
    return true;
  }

  // Ульта по Game.GetPlayerUltimateStateOrTime (так Valve рисует индикатор ульты союзников
  // в верхней панели): больше 0 — откат в секундах, 0 — готова, -1 — не хватает маны,
  // -2 — не вкачана, -3 — скрыто. Мод спрашивает только про себя.
  function apiUlt(lp) {
    var v = safe(function () { return Game.GetPlayerUltimateStateOrTime(lp); }, null);
    return typeof v === "number" && isFinite(v) && v !== -3 ? v : null;
  }

  function hudSnapshot(lp) {
    var s = { src: "HUD", alive: !selfDead(lp), mine: hudShowsMine(lp), hpPct: null, ult: [], items: [], tp: null, sp: null };
    var u = apiUlt(lp);
    if (u !== null && u !== -2) s.ult.push({ key: "api", onCd: u > 0 });
    if (!s.alive) return s;
    var now = wall();
    if (now - HS.at >= 0.25 || !HS.last) { HS.last = safe(readHud, null); HS.at = now; }
    var hd = HS.last;
    if (!hd || !s.mine) return s;
    if (hd.hpMax > 0) s.hpPct = Math.round(hd.hp / hd.hpMax * 100);
    if (u === null) {
      var ua = hudUlt(hd.abil);
      if (ua && !ua.noLevel) s.ult.push({ key: "h" + ua.name, onCd: ua.cd });
    }
    // предмет узнаём по имени, а не по слоту: перенос в другой слот не сбивает откат
    var seen = {};
    hd.items.concat(hd.neutral ? [hd.neutral] : []).forEach(function (a) {
      if (!a.name || a.noItem) return;
      seen[a.name] = (seen[a.name] || 0) + 1;
      s.items.push({ key: "h:" + a.name + (seen[a.name] > 1 ? "#" + seen[a.name] : ""), name: a.name, rem: a.cd ? (a.cdT > 0 ? a.cdT : 1) : 0 });
    });
    // если игра не отдала ни одного имени предмета, про ТП ничего не знаем (а не «ТП нет»)
    var names = s.items.length > 0 || !!(hd.tp && hd.tp.name);
    if (hd.tp && names) s.tp = (!!hd.tp.name && !hd.tp.noItem && (hd.tp.charges === null || hd.tp.charges > 0)) || travelBoots(s.items);
    else {
      var pi = safe(function () { return Game.GetPlayerItems(lp); }, null);
      var inv = pi && pi.inventory;
      if (inv && typeof inv === "object") {
        var names = [];
        for (var k in inv) if (inv[k] && inv[k].item_name) names.push({ name: inv[k].item_name });
        if (names.length) s.tp = names.some(function (x) { return x.name === "item_tpscroll"; }) || travelBoots(names);
      }
    }
    if (hd.abil.length) s.sp = hd.abil.filter(function (a) { return a.canLevel; }).length;
    else s.sp = null;
    return s;
  }

  function checkUlt(snap, clock) {
    if (!S.hero.ult) return;
    snap.ult.forEach(function (u) {
      if (H.ult[u.key] && !u.onCd) note("ult@" + Math.round(clock), "Ульта готова", "", "#ffca28", 3);
      H.ult[u.key] = u.onCd;
    });
  }

  function itemName(name) {
    var loc = safe(function () { return $.Localize("#DOTA_Tooltip_ability_" + name); }, "");
    if (!loc || loc.charAt(0) === "#") loc = String(name).replace(/^item_/, "").replace(/_/g, " ");
    return loc;
  }

  function checkItems(snap, clock) {
    if (!S.hero.items && !S.hero.midas) return;
    snap.items.forEach(function (x) {
      var rec = H.items[x.key] || (H.items[x.key] = { name: x.name, wasCd: false, full: 0, readySince: null, warned: -999 });
      if (x.rem > 0) {
        rec.full = rec.wasCd ? Math.max(rec.full, x.rem) : x.rem;
        rec.wasCd = true;
        rec.readySince = null;
        return;
      }
      if (rec.wasCd && S.hero.items && rec.full >= S.hero.itemMinCd) {
        note("item" + x.key + "@" + Math.round(clock), "Готов: " + itemName(x.name), "откат " + Math.round(rec.full) + " с", "#26c6da", 3);
      }
      rec.wasCd = false;
      rec.full = 0;
      if (rec.readySince === null) rec.readySince = clock;
      if (S.hero.midas && x.name === "item_hand_of_midas" && clock - rec.readySince >= 20 && clock - rec.warned >= 30) {
        rec.warned = clock;
        note("midas@" + Math.round(clock), "Мидас простаивает", "используй на крипа", "#ffd740", 4);
      }
    });
  }

  function checkTp(snap, clock) {
    if (!S.hero.tp || clock < 90 || snap.tp === null) { H.tpMissingSince = null; return; }
    if (snap.tp) { H.tpMissingSince = null; return; }
    if (H.tpMissingSince === null) H.tpMissingSince = clock;
    if (clock - H.tpMissingSince >= 5 && clock - H.tpWarnAt >= S.hero.tpEvery) {
      H.tpWarnAt = clock;
      note("tp@" + Math.round(clock), "Нет телепорта", "купи свиток ТП", "#ff7043", 4);
    }
  }

  function checkSkillPoints(snap, clock) {
    var pts = snap.sp;
    if (!S.hero.skillPoints || !(pts > 0)) { H.spSince = null; return; }
    if (H.spSince === null) H.spSince = clock;
    if (clock - H.spSince >= 12 && clock - H.spWarnAt >= 40) {
      H.spWarnAt = clock;
      note("sp@" + Math.round(clock), "Очко навыка не вложено",
        snap.src === "HUD" ? "можно вкачать способностей: " + pts : "свободных очков: " + pts, "#ab47bc", 4);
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
      if (!isEnt(e) || Entities.IsEnemy(e) || !Entities.IsAlive(e)) return;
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
        if (!isEnt(e) || !Entities.IsEnemy(e) || !Entities.IsRealHero(e) || Entities.IsIllusion(e)) return;
        present[e] = true;
        var r = E[e];
        if (!r) {
          var unit = Entities.GetUnitName(e);
          r = E[e] = { key: String(e), ent: e, pid: -1, unit: unit, name: heroDisplayName(unit), icon: heroIcon(unit), pos: null, hp: null, mp: null,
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
    if (pid >= 0) r.pid = pid;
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
      note("mia_" + r.key + "@" + Math.round(r.lastSeenClock), "Нет на карте: " + r.name,
        "последний раз: " + (ZONE_RU[r.zone] || r.zone) + ", " + fmtAgo(ago) + " назад", "#ff8a65", 4, "soft");
    }
  }

  // ---------------- что игра показывает на экране ----------------
  // В обычном матче (не в кастомке) игра не даёт скрипту интерфейса данные юнитов: Entities.*,
  // Buffs.* и Abilities.* молчат, IsValidEntity отвечает «нет» даже про своего героя. Работают
  // Players.* и панели самого HUD. Поэтому мод берёт то же, что видит игрок:
  //  · список игроков (Players.*): герой, уровень, K/D/A, сколько до возрождения;
  //  · верхнюю панель (DOTATopBar): кто мёртв и таймер возрождения;
  //  · нижнюю панель своего героя (выше, «свой герой»);
  //  · полоски здоровья над героями, если игра рисует их панелями Panorama (DOTAHUDHeroHealthBars).
  // Что игра скрывает, мод не читает: полоски HP и ульты врагов в верхней панели Valve прячет
  // (opacity 0), мод их не трогает.

  // ---- список игроков ----
  // R.by[pid] = { pid, team, unit, name, icon, level, k, d, a, respawn, dead, tbDead }
  var R = { at: -99, list: [], by: {}, adv: 0, names: {} };
  function rosterStep(clock) {
    var now = wall();
    if (now - R.at < 0.25) return;
    R.at = now;
    var tb = topBarRead();
    var list = [], by = {};
    playerIds().forEach(function (pid) {
      var team = teamOf(pid);
      if (team !== 2 && team !== 3) return;
      var old = R.by[pid] || {};
      var unit = pickedHero(pid) || old.unit || "";
      var p = { pid: pid, team: team, unit: unit, name: old.unit === unit ? old.name : (unit ? heroDisplayName(unit) : "игрок " + pid),
        icon: old.unit === unit ? old.icon : (unit ? heroIcon(unit) : ""),
        level: numOr(safe(function () { return Players.GetLevel(pid); }, null), null),
        k: numOr(safe(function () { return Players.GetKills(pid); }, null), null),
        d: numOr(safe(function () { return Players.GetDeaths(pid); }, null), null),
        a: numOr(safe(function () { return Players.GetAssists(pid); }, null), null),
        respawn: 0, dead: false, tbDead: false, pname: "" };
      var rs = safe(function () { return Players.GetRespawnSeconds(pid); }, null);
      var slot = tb.byPid[pid] || (unit ? tb.byUnit[unit] : null);
      if (slot) { p.tbDead = slot.dead; if (slot.dead && slot.respawn > 0) p.respawn = slot.respawn; }
      if (typeof rs === "number" && rs > 0) p.respawn = rs;
      p.dead = p.respawn > 0 || p.tbDead;
      p.pname = String(safe(function () { return Players.GetPlayerName(pid); }, "") || "");
      list.push(p);
      by[pid] = p;
    });
    var prev = R.by;
    R.list = list;
    R.by = by;
    R.top = tb;
    if (clock !== null && !M.spectator && (M.team === 2 || M.team === 3)) rosterEvents(prev, clock);
  }

  // ---- верхняя панель ----
  // Слоты DOTATopBarPlayer в TopBarRadiantPlayersContainer и TopBarDirePlayersContainer: у мёртвого
  // героя класс Dead и таймер RespawnTimerLabel, имя героя — в DOTAHeroImage#HeroImage (heroname).
  var TB = { at: -99, h: null, conts: [] };
  function topBarRead() {
    var out = { slots: 0, dead: 0, byPid: {}, byUnit: {}, found: false };
    var now = wall(), h = hud || findHud();
    var ok = TB.conts.length ? safe(function () { return TB.conts[0].IsValid(); }, false) : true;
    if (TB.h !== h || !ok || now - TB.at > (TB.conts.length ? 10 : 3)) {
      TB.at = now;
      TB.h = h;
      TB.conts = [fct(h, "TopBarRadiantPlayersContainer"), fct(h, "TopBarDirePlayersContainer")].filter(function (p) { return !!p; });
    }
    out.found = TB.conts.length > 0;
    TB.conts.forEach(function (c) {
      kids(c).forEach(function (sl) {
        var img = fct(sl, "HeroImage");
        var unit = img ? String(safe(function () { return img.heroname; }, "") || "") : "";
        if (unit && unit.indexOf("npc_dota_hero_") !== 0) unit = "npc_dota_hero_" + unit;
        // класс Dead висит на слоте или на панели между слотом и портретом (по CSS это предок портрета)
        var dead = false, q = img || sl;
        while (q && !dead) { dead = hasCls(q, "Dead"); if (q === sl) break; q = safe(function () { return q.GetParent(); }, null); }
        var o = { unit: unit, dead: dead, respawn: dead ? (numIn(textOf(fct(sl, "RespawnTimerLabel"))) || 0) : 0 };
        out.slots++;
        if (dead) out.dead++;
        if (unit) out.byUnit[unit] = o;
        var m = String(safe(function () { return sl.id; }, "") || "").match(/Player(\d+)$/);
        if (m) out.byPid[parseInt(m[1], 10)] = o;
      });
    });
    return out;
  }

  // ---- события врагов: возрождение, 6 уровень, перевес в людях ----
  function rosterEvents(prev, clock) {
    var my = M.team, alive = { 2: 0, 3: 0 }, total = { 2: 0, 3: 0 }, deadEn = [], deadAl = [];
    R.list.forEach(function (p) {
      total[p.team]++;
      if (!p.dead) alive[p.team]++;
      else (p.team === my ? deadAl : deadEn).push(p);
      var o = prev[p.pid];
      if (!o || p.team === my) return;
      if (S.enemies.respawnNote && o.dead && !p.dead) {
        note("eresp_" + p.pid + "@" + Math.round(clock), "Враг возродился: " + p.name, "", "#ff8a65", 3, "soft");
      }
      if (S.enemies.lvl6 && o.level !== null && o.level < 6 && p.level >= 6) {
        note("elvl6_" + p.pid, "У врага 6 уровень: " + p.name, "ульта уже есть", "#ff7043", 4, "soft");
      }
    });
    var en = my === 2 ? 3 : 2;
    if (!total[en] || !total[my]) return;
    var diff = (total[en] - alive[en]) - (total[my] - alive[my]);   // сколько врагов мертво сверх наших
    var state = diff >= 2 ? 1 : (diff <= -2 ? -1 : 0);
    if (state !== R.adv && state !== 0 && S.enemies.advantage) {
      var list = state > 0 ? deadEn : deadAl;
      var back = Math.min.apply(null, list.map(function (p) { return p.respawn > 0 ? p.respawn : 999; }));
      var names = list.map(function (p) { return p.name; }).join(", ");
      var when = back < 999 ? " · первый вернётся через " + Math.ceil(back) + " с" : "";
      if (state > 0) note("adv@" + Math.round(clock), "Перевес: " + alive[my] + " на " + alive[en], "враги без " + names + when, T.green, 5, "soft");
      else note("dis@" + Math.round(clock), "Нас меньше: " + alive[my] + " на " + alive[en], "союзники без " + names + when, T.red, 5, "soft");
    }
    R.adv = state;
  }

  // ---- полоски здоровья над героями (если это панели Panorama) ----
  // Ищем панель DOTAHUDHeroHealthBars. Её создаёт сама игра; в hud_reborn.xml её нет, и в каком матче
  // она есть, заранее не известно. Поиск идёт по кускам (2500 панелей за шаг, чтобы не было рывков):
  // сначала внутри HUD, потом во всём окне, где ещё и главное меню на десятки тысяч панелей.
  // Не нашли — повтор через 3 с, потом раз в 30 с и раз в 2 минуты.
  var HB = { root: null, at: -99, tries: 0, scanned: 0, bars: [], q: null, qi: 0, phase: 0, skip: null, pmap: [], all: 0, how: {} };
  var HB_STEP = 2500, HB_MAX = 120000;
  function findHealthBars() {
    if (HB.root && safe(function () { return HB.root.IsValid(); }, false)) return HB.root;
    HB.root = null;
    var now = wall();
    if (!HB.q) {
      if (now - HB.at < (HB.tries < 5 ? 3 : (HB.tries < 15 ? 30 : 120))) return null;
      HB.at = now;
      HB.tries++;
      HB.q = [hud || findHud()]; HB.qi = 0; HB.phase = 0; HB.scanned = 0; HB.skip = null;
    }
    for (var n = 0; n < HB_STEP; n++) {
      if (HB.qi >= HB.q.length) {
        var top = topPanel();
        if (HB.phase === 0 && top && top !== HB.q[0]) {
          HB.skip = HB.q[0]; HB.q = [top]; HB.qi = 0; HB.phase = 1;
          continue;
        }
        HB.q = null;
        return null;
      }
      var p = HB.q[HB.qi];
      HB.q[HB.qi++] = null;                           // обработанное не держим в памяти
      HB.scanned++;
      if (!p || p === root || p === HB.skip) continue;   // свои панели и уже просмотренный HUD не смотрим
      if (safe(function () { return p.paneltype; }, "") === "DOTAHUDHeroHealthBars") {
        HB.root = p; HB.q = null; HB.pmap = [];
        return p;
      }
      if (HB.scanned > HB_MAX) { HB.q = null; return null; }
      var ch = kids(p);
      for (var j = 0; j < ch.length; j++) HB.q.push(ch[j]);
    }
    return null;
  }

  function barList(r) {
    var l = safe(function () { return r.FindChildrenWithClassTraverse("HeroHealthBar"); }, null);
    if (l && l.length !== undefined) return l;
    return kids(r).filter(function (p) { return hasCls(p, "HeroHealthBar"); });
  }

  function readBars() {
    HB.bars = [];
    HB.all = 0;
    var r = findHealthBars();
    if (!r) return;
    var sw = safe(function () { return Game.GetScreenWidth(); }, 0) || 1920, sh = safe(function () { return Game.GetScreenHeight(); }, 0) || 1080;
    barList(r).forEach(function (b) {
      HB.all++;
      if (hasCls(b, "Hidden") || safe(function () { return b.visible; }, true) === false) return;
      var w = b.actuallayoutwidth, h = b.actuallayoutheight;
      var pos = safe(function () { return b.GetPositionWithinWindow(); }, null);
      if (!(w > 0) || !(h > 0) || !pos || !isFinite(pos.x) || !isFinite(pos.y)) return;
      var cx = pos.x + w / 2, by = pos.y + h;
      if (cx < 0 || cx > sw || by < 0 || pos.y > sh) return;
      var hpb = fct(b, "HPBar");
      var hv = hpb ? safe(function () { return hpb.value; }, null) : null, hm = hpb ? safe(function () { return hpb.max; }, null) : null;
      HB.bars.push({ p: b, x: cx, y: by, top: pos.y, w: w, h: h, enemy: hasCls(b, "EnemyTeam"), local: hasCls(b, "LocalPlayer"),
        hl: hasCls(b, "Highlighted"), name: textOf(fct(b, "NameLabel")).trim(), hp: typeof hv === "number" ? hv : null,
        hpMax: typeof hm === "number" ? hm : null, pid: -1, how: "" });
    });
    matchBars();
  }

  // имя без регистра, пробелов и невидимых символов
  function normName(t) { return String(t || "").toLowerCase().replace(/[\s\u200b-\u200f\u2060\ufeff]+/g, ""); }
  function sameName(a, b) {
    if (!a || !b) return false;
    if (a === b) return true;
    // игра может обрезать длинный ник
    return a.length >= 4 && b.length >= 4 && (a.indexOf(b) === 0 || b.indexOf(a) === 0);
  }

  // Чей это бар. По порядку: 1) панель уже узнавали раньше (полоска у героя одна и та же);
  // 2) по нику (Players.GetPlayerName) или имени героя на полоске; 3) ты выделил врага: портрет
  // показывает его героя, а на экране одна неопознанная вражеская полоска или одна подсвеченная.
  function matchBars() {
    var used = {}, side = {};
    R.list.forEach(function (p) { side[p.pid] = p.team !== M.team; });
    function take(b, pid, how) { b.pid = pid; b.how = how; used[pid] = true; }
    HB.pmap = HB.pmap.filter(function (m) { return R.by[m.pid] && safe(function () { return m.p.IsValid(); }, false); });
    HB.bars.forEach(function (b) {
      if (b.local) { take(b, M.lp, "твоя"); return; }
      for (var i = 0; i < HB.pmap.length; i++) {
        var m = HB.pmap[i];
        if (m.p === b.p && !used[m.pid] && side[m.pid] === b.enemy) { take(b, m.pid, m.how); return; }
      }
    });
    HB.bars.forEach(function (b) {
      if (b.pid >= 0 || !b.name) return;
      var n = normName(b.name);
      R.list.forEach(function (p) {
        if (b.pid >= 0 || used[p.pid] || p.pid === M.lp || side[p.pid] !== b.enemy) return;
        if (sameName(normName(p.pname), n) || sameName(normName(p.name), n)) { take(b, p.pid, "ник"); remember(b); }
      });
    });
    var port = safe(function () { return Players.GetLocalPlayerPortraitUnit(); }, -1);
    if (port > 0) {
      var who = -1;
      R.list.forEach(function (p) {
        if (side[p.pid] && !used[p.pid] && safe(function () { return Players.GetPlayerHeroEntityIndex(p.pid); }, -1) === port) who = p.pid;
      });
      if (who >= 0) {
        var free = HB.bars.filter(function (b) { return b.enemy && b.pid < 0; });
        var hl = free.filter(function (b) { return b.hl; });
        var pick = hl.length === 1 ? hl[0] : (free.length === 1 ? free[0] : null);
        if (pick) { take(pick, who, "выделение"); remember(pick); }
      }
    }
    function remember(b) {
      HB.pmap = HB.pmap.filter(function (m) { return m.p !== b.p && m.pid !== b.pid; });
      HB.pmap.push({ p: b.p, pid: b.pid, how: b.how });
    }
  }

  // экранная точка -> точка на земле (координаты мира); null, если игра не ответила
  function screenToWorld(x, y) {
    var p = safe(function () { return GameUI.GetScreenWorldPosition([x, y]); }, null);
    if (p && isFinite(p[0]) && isFinite(p[1])) return p;
    p = safe(function () { return Game.ScreenXYToWorld(x, y); }, null);
    return p && isFinite(p[0]) && isFinite(p[1]) && (p[0] !== 0 || p[1] !== 0) ? p : null;
  }
  // точка под полоской здоровья: ноги героя примерно на 60 px (при 1080p) ниже полоски
  function barGround(b) {
    var k = (safe(function () { return Game.GetScreenHeight(); }, 0) || 1080) / 1080;
    return screenToWorld(b.x, b.y + 60 * k);
  }

  // камера прыгнула (клик по миникарте): полоски пропали не из-за тумана
  var CAM = { pos: null, at: -99, jumpAt: -99 };
  function cameraStep() {
    var p = safe(function () { return GameUI.GetCameraLookAtPosition(); }, null);
    if (!p || !isFinite(p[0])) return;
    var now = wall();
    if (CAM.pos && now - CAM.at < 0.5 && Math.abs(p[0] - CAM.pos[0]) + Math.abs(p[1] - CAM.pos[1]) > 1500) CAM.jumpAt = now;
    CAM.pos = [p[0], p[1]];
    CAM.at = now;
  }

  // своя позиция без Entities: из своей полоски здоровья
  var SELF = { pos: null, at: -99 };
  function myPos() {
    var hero = myHero();
    if (hero > 0) return safe(function () { return Entities.GetAbsOrigin(hero); }, null);
    return SELF.pos && wall() - SELF.at < 3 ? SELF.pos : null;
  }

  // ---- враги без Entities: список из Players.*, видимость по полоскам на твоём экране ----
  function newEnemy(key, unit) {
    return { key: key, ent: -1, pid: -1, unit: unit, name: unit ? heroDisplayName(unit) : "?", icon: unit ? heroIcon(unit) : "",
      pos: null, hp: null, mp: null, changedW: 0, seen: false, dead: false, lastSeenClock: null, lastSeenPos: null, zone: "",
      mia: false, why: "", scr: null, scrAt: -99, sawClock: null };
  }

  // ---- значки героев при зажатом Alt («поиск героев» Dota, настройка dota_show_hero_finder) ----
  // Пока игрок держит Alt, игра сама показывает по краю экрана значки героев, которых не видно на
  // экране (#HeroIndicators в HUD, класс enemy или ally). Значок бывает только у героя, которого игра
  // видит, поэтому в обычном матче это единственный честный способ узнать, что враг на виду, и
  // примерно где. Расстояние берём по удалённости значка от центра: настройки игры
  // dota_hero_indicators_min_radius 0.6 .. max_radius 1 соответствуют 1000 .. 4000 от центра экрана.
  var AF = { root: null, at: -99, alt: false, icons: [], read: 0 };
  var AF_MIN = 0.6, AF_MAX = 1, AF_NEAR = 1000, AF_FAR = 4000;
  function findIndicators() {
    if (AF.root && safe(function () { return AF.root.IsValid(); }, false)) return AF.root;
    AF.root = null;
    var now = wall();
    if (now - AF.at < 2) return null;
    AF.at = now;
    var top = topPanel();
    AF.root = top ? safe(function () { return top.FindChildTraverse("HeroIndicators"); }, null) : null;
    return AF.root;
  }
  function heroKey(name) { return String(name || "").toLowerCase().replace(/^npc_dota_hero_/, ""); }
  function readIndicators() {
    var out = [], root = findIndicators();
    if (!root) return out;
    var rw = root.actuallayoutwidth, rh = root.actuallayoutheight;
    var pos = safe(function () { return root.GetPositionWithinWindow(); }, null);
    if (!(rw > 0) || !(rh > 0) || !pos || !isFinite(pos.x)) return out;
    var cx = pos.x + rw / 2, cy = pos.y + rh / 2;
    kids(root).forEach(function (c) {
      if (safe(function () { return c.visible; }, true) === false || hasCls(c, "Hidden")) return;
      var w = c.actuallayoutwidth, h = c.actuallayoutheight, cp = safe(function () { return c.GetPositionWithinWindow(); }, null);
      if (!(w > 0) || !(h > 0) || !cp || !isFinite(cp.x)) return;
      if (parseFloat(safe(function () { return c.style.opacity; }, "") || "1") === 0) return;
      var dx = (cp.x + w / 2 - cx) / (rw / 2), dy = (cp.y + h / 2 - cy) / (rh / 2);
      out.push({ hero: heroKey(safe(function () { return c.heroname; }, "")), id: numOr(safe(function () { return c.heroid; }, -1), -1),
        enemy: hasCls(c, "enemy"), ally: hasCls(c, "ally"), dx: dx, dy: dy, r: Math.sqrt(dx * dx + dy * dy) });
    });
    return out;
  }
  // примерная точка мира по значку: от центра экрана в сторону значка
  function indicatorWorld(d, cam) {
    if (!cam || !(d.r > 0)) return null;
    var t = clamp((d.r - AF_MIN) / (AF_MAX - AF_MIN), 0, 1), dist = AF_NEAR + t * (AF_FAR - AF_NEAR);
    return [cam[0] + d.dx / d.r * dist, cam[1] - d.dy / d.r * dist];
  }
  function enemyForIndicator(d) {
    for (var i = 0; i < R.list.length; i++) {
      var p = R.list[i];
      if (p.team === M.team) continue;
      if (d.hero && heroKey(p.unit) === d.hero) return p;
      if (d.id > 0 && numOr(safe(function () { return Players.GetSelectedHeroID(p.pid); }, -1), -1) === d.id) return p;
    }
    return null;
  }

  function trackEnemiesHud(clock) {
    var now = wall(), sw = safe(function () { return Game.GetScreenWidth(); }, 0) || 1920, sh = safe(function () { return Game.GetScreenHeight(); }, 0) || 1080;
    var live = {};
    R.list.forEach(function (p) {
      if (p.team === M.team) return;
      var key = "p" + p.pid;
      var r = E[key];
      if (!r || (p.unit && r.unit !== p.unit)) {
        if (r && r.mk && r.mk.box.IsValid()) r.mk.box.DeleteAsync(0);
        r = E[key] = newEnemy(key, p.unit);
      }
      r.pid = p.pid;
      live[key] = true;
      if (p.dead) {
        r.dead = true; r.seen = false; r.lastSeenClock = null; r.why = "мёртв"; r.scr = null;
        return;
      }
      if (r.dead) { r.dead = false; r.lastSeenClock = null; r.why = "возродился"; }
    });
    for (var k in E) if (!live[k]) { if (E[k].mk && E[k].mk.box.IsValid()) E[k].mk.box.DeleteAsync(0); delete E[k]; }

    var onScreen = {};
    HB.bars.forEach(function (b) {
      if (b.local) {
        var g = barGround(b);
        if (g) { SELF.pos = g; SELF.at = now; }
        return;
      }
      if (!b.enemy || b.pid < 0) return;
      var r = E["p" + b.pid];
      if (!r || r.dead) return;
      onScreen[r.key] = true;
      r.seen = true;
      r.why = "полоска на экране";
      r.scr = [b.x, b.y];
      r.scrAt = now;
      r.sawClock = clock;
      r.lastSeenClock = clock;
      r.mia = false;
      var w = barGround(b);
      if (w) { r.lastSeenPos = [w[0], w[1]]; r.zone = zoneOf(w[0], w[1]); }
      r.alt = null;
    });
    // зажат Alt: значки героев игры
    var alt = !!safe(function () { return GameUI.IsAltDown(); }, false);
    var icons = alt ? readIndicators() : [];
    AF.alt = alt; AF.icons = icons;
    if (icons.length) AF.read = now;
    var cam = icons.length ? safe(function () { return GameUI.GetCameraLookAtPosition(); }, null) : null;
    icons.forEach(function (d) {
      if (!d.enemy) return;
      var p = enemyForIndicator(d), r = p ? E["p" + p.pid] : null;
      if (!r || r.dead || onScreen[r.key]) return;
      onScreen[r.key] = true;
      r.seen = true;
      r.why = "значок при Alt";
      r.sawClock = clock;
      r.lastSeenClock = clock;
      r.mia = false;
      r.alt = { r: d.r, at: now };
      var w = indicatorWorld(d, cam);
      if (w) { r.lastSeenPos = w; r.zone = zoneOf(w[0], w[1]); }
    });
    for (var key in E) {
      var r = E[key];
      if (r.dead || onScreen[key]) { checkMia(r, clock); continue; }
      if (r.seen && r.alt) {
        // значок пропал при зажатом Alt: если враг был не у края круга значков (не подошёл к экрану и не
        // ушёл дальше 4000), он скрылся в тумане. Отпустил Alt — просто не знаем
        r.seen = false;
        var mid = r.alt.r > AF_MIN + 0.05 && r.alt.r < AF_MAX - 0.05;
        if (alt && mid && now - CAM.jumpAt > 0.6) r.why = "ушёл в туман (Alt)";
        else { r.why = alt ? "значок пропал" : "Alt отпущен"; r.lastSeenClock = null; }
        r.alt = null;
      } else if (r.seen) {
        r.seen = false;
        // полоска пропала посреди экрана — ушёл в туман; у края или после прыжка камеры — просто не на экране
        var inner = r.scr && r.scr[0] > sw * 0.08 && r.scr[0] < sw * 0.92 && r.scr[1] > sh * 0.08 && r.scr[1] < sh * 0.92;
        if (!inner || now - CAM.jumpAt < 0.6 || !r.lastSeenPos) { r.why = "ушёл с экрана"; r.lastSeenClock = null; }
        else r.why = "ушёл в туман";
      }
      checkMia(r, clock);
    }
  }

  // вражеские полоски на экране: «ник → герой (как узнали)», чтобы по скриншоту было видно, что не сошлось
  function barNames() {
    var en = HB.bars.filter(function (b) { return b.enemy; });
    if (!en.length) return "";
    return " · " + en.slice(0, 5).map(function (b) {
      var p = R.by[b.pid];
      return "«" + (b.name || "") + "» → " + (p ? p.name + " (" + b.how + ")" : "?");
    }).join(", ");
  }

  // вкратце для «Проверки API»
  function screenProbe() {
    var lp = M.lp, me = R.by[lp], en = R.list.filter(function (p) { return p.team !== M.team; });
    var hd = HS.last, u = apiUlt(lp), ua = hd ? hudUlt(hd.abil) : null;
    var hdItems = hd ? hd.items.filter(function (a) { return a.name; }).length : 0;
    var cam = safe(function () { return GameUI.GetCameraLookAtPosition(); }, null);
    var sw = safe(function () { return Game.GetScreenWidth(); }, 0) || 1920, sh = safe(function () { return Game.GetScreenHeight(); }, 0) || 1080;
    var mid = screenToWorld(sw / 2, sh / 2);
    function xy(p) { return p ? Math.round(p[0]) + " " + Math.round(p[1]) : "нет"; }
    return [
      "враги: " + en.length + " шт · уровни " + (en.map(function (p) { return p.level === null ? "?" : p.level; }).join(",") || "—") +
        " · мертвы " + en.filter(function (p) { return p.dead; }).length + " · ты: возрождение " +
        show(safe(function () { return Players.GetRespawnSeconds(lp); }, undefined)) + " · имя игрока " + (me && me.pname ? "есть" : "«»"),
      "верхняя панель: " + (R.top && R.top.found ? "слотов " + R.top.slots + " · мёртвых " + R.top.dead : "не найдена") +
        " · ульта (API) " + (u === null ? show(safe(function () { return Game.GetPlayerUltimateStateOrTime(lp); }, undefined)) : u) +
        " · GetPlayerItems " + show(safe(function () { return Game.GetPlayerItems(lp); }, undefined)),
      "нижняя панель: " + (hd ? "способностей " + hd.abil.length + (ua ? " (ульта " + ua.name + (ua.cd ? ", откат" : "") + ")" : "") +
        " · предметов " + hdItems + " · ТП " + (hd.tp ? (hd.tp.name ? "есть" : "нет") : "панели нет") +
        " · HP " + (hd.hpMax ? hd.hp + "/" + hd.hpMax : "?") : "не читалась") + (hudShowsMine(lp) ? "" : " · выбран не твой герой"),
      "полоски над героями: " + (HB.root ? "панель найдена · всего " + HB.all + " · видно " + HB.bars.length + " (врагов " +
        HB.bars.filter(function (b) { return b.enemy; }).length + ")" + barNames() :
        "панель не найдена (просмотрено " + HB.scanned + " панелей" + (HB.q ? ", ищу" : "") + ")") +
        " · камера " + xy(cam) + " · центр экрана → " + xy(mid),
      "значки при Alt: " + (findIndicators() ? "панель есть" : "панели нет") + " · Alt " + (AF.alt ? "зажат" : "не зажат") +
        " · значков " + AF.icons.length + " (врагов " + AF.icons.filter(function (d) { return d.enemy; }).length + ")" +
        (AF.icons.length ? " · " + AF.icons.slice(0, 5).map(function (d) {
          return (d.enemy ? "враг " : d.ally ? "союзник " : "") + (d.hero || ("id " + d.id)) + " r" + d.r.toFixed(2);
        }).join(", ") : "")
    ];
  }

  // ---------------- полоски над героями ----------------
  // Раз в 0.1 с читаем баффы видимых героев (то же, что игра показывает в их панели эффектов),
  // каждый кадр переводим позицию героя из мира в экран (Game.WorldToScreenX/Y) и ставим
  // полоску над полоской здоровья. Враги в тумане не показываются.
  // модификатор -> [подпись, цвет, группа в настройках]
  var WMODS = {
    modifier_teleporting: ["ТП", "#4fc3f7", "tp"],
    modifier_eul_cyclone: ["Eul", "#80deea", "items"],
    modifier_wind_waker: ["Wind Waker", "#80deea", "items"],
    modifier_black_king_bar_immune: ["BKB", "#ffd54f", "items"],
    modifier_item_aeon_disk_buff: ["Aeon Disk", "#ffab91", "items"],
    modifier_ghost_state: ["Ghost", "#b2dfdb", "items"],
    modifier_item_ethereal_blade_ethereal: ["Eblade", "#b2dfdb", "items"],
    modifier_sheepstick_debuff: ["Hex", "#ce93d8", "items"],
    modifier_item_lotus_orb_active: ["Lotus Orb", "#f48fb1", "items"],
    modifier_item_blade_mail_reflect: ["Blade Mail", "#ef9a9a", "items"],
    modifier_item_satanic_unholy: ["Satanic", "#e57373", "items"],
    modifier_item_glimmer_cape_fade: ["Glimmer", "#b39ddb", "items"],
    modifier_item_nullifier_mute: ["Nullifier", "#9fa8da", "items"],
    modifier_orchid_malevolence_debuff: ["Orchid", "#ce93d8", "items"],
    modifier_bloodthorn_debuff: ["Bloodthorn", "#ef5350", "items"],
    modifier_item_mask_of_madness_berserk: ["MoM", "#ff8a65", "items"],
    modifier_smoke_of_deceit: ["Smoke", "#90a4ae", "items"],
    modifier_rune_doubledamage: ["Двойной урон", "#40c4ff", "runes"],
    modifier_rune_haste: ["Скорость", "#ff5252", "runes"],
    modifier_rune_invis: ["Невидимость", "#b388ff", "runes"],
    modifier_rune_arcane: ["Волшебство", "#ea80fc", "runes"],
    modifier_rune_regen: ["Регенерация", "#69f0ae", "runes"],
    modifier_rune_shield: ["Щит", "#ffd740", "runes"]
  };
  var WB = { list: [], pool: [], shown: 0, frozen: {}, ground: {}, eul: [] };
  var WB_W = 116;
  // Середина смерча Eul над землёй, в единицах мира: вихрь идёт от земли до поднятого героя
  var EUL_MID = 170, EUL_W = 120;

  function scanWorld(clock) {
    WB.list = [];
    if (!S.world.on || clock === null) return;
    var me = myHero(), now = wall();
    (safe(function () { return Entities.GetAllHeroEntities(); }, []) || []).forEach(function (e) {
      try {
        if (!isEnt(e) || !Entities.IsAlive(e)) return;
        var enemy = !!Entities.IsEnemy(e);
        if (e === me) { if (!S.world.self) return; }
        else if (enemy ? (!S.world.enemies || M.spectator) : !S.world.allies) return;
        if (enemy) { var r = E[e]; if (!r || !r.seen) return; }   // враг в тумане или ещё не проверен
        else if (e !== me && safe(function () { return Entities.IsIllusion(e); }, false)) return;
        var n = Math.min(64, safe(function () { return Entities.GetNumBuffs(e); }, 0) || 0), k = 0, cyc = false;
        for (var i = 0; i < n; i++) {
          var b = Entities.GetBuff(e, i);
          if (b === undefined || b === null || b < 0) continue;
          var mod = Buffs.GetName(e, b), def = WMODS[mod];
          if (!def || !S.world[def[2]]) continue;
          // свой ТП показываем там, куда телепортируешься (см. tpStep), а не над героем
          if (mod === "modifier_teleporting" && e === me && TPD.active && TPD.dest) continue;
          var dur = Buffs.GetDuration(e, b), rem = Buffs.GetRemainingTime(e, b);
          if (!(dur > 0) || !(rem > 0)) continue;
          var isCyc = mod === "modifier_eul_cyclone" || mod === "modifier_wind_waker", big = S.world.eulBig && isCyc;
          if (isCyc) cyc = true;
          var g = WB.ground[e];
          WB.list.push({ ent: e, idx: big ? 0 : k++, name: def[0], color: def[1], dur: dur, rem: rem, at: now, enemy: enemy,
            freeze: big, fkey: e + ":" + mod, gz: g && now - g.at < 3 ? g.z : null });
        }
        // высота земли под героем, пока его не подняло: от неё считаем середину смерча
        if (!cyc) {
          var o = safe(function () { return Entities.GetAbsOrigin(e); }, null);
          if (o) WB.ground[e] = { z: o[2], at: now };
        }
      } catch (err) { logErr("полоски", err); }
    });
  }

  function wbPanel(i) {
    while (WB.pool.length <= i) {
      var o = mk("Panel", L.world, "", { width: "fit-children", height: "fit-children", opacity: "0" });
      var inner = mk("Panel", o, "", { width: WB_W + "px", flowChildren: "down" });
      var top = mk("Panel", inner, "", { width: "100%", flowChildren: "right" });
      var sh = "0px 0px 3px 3.0 #000000";
      var name = lbl(top, "", { fontSize: "13px", fontWeight: "bold", color: "#ffffff", textShadow: sh });
      spacer(top);
      var secs = lbl(top, "", { fontSize: "13px", fontWeight: "bold", color: "#ffffff", textShadow: sh });
      var track = mk("Panel", inner, "", { width: "100%", height: "6px", backgroundColor: "#000000c0", borderRadius: "3px",
        border: "1px solid #000000", marginTop: "1px" });
      var fill = mk("Panel", track, "", { width: "100%", height: "100%", borderRadius: "2px" });
      WB.pool.push({ o: o, inner: inner, name: name, secs: secs, fill: fill, on: false });
    }
    return WB.pool[i];
  }

  function worldStep(now) {
    var used = 0, keep = {}, eu = 0;
    if (S.world.on && WB.list.length && M.clock !== null && L.world) {
      var k = clamp(S.world.size, 40, 200) / 100, w = WB_W * k, rs = rootSize();
      WB.list.forEach(function (b) {
        var rem = b.rem - (now - b.at);
        if (rem <= 0 || !isEnt(b.ent)) return;
        if (b.freeze) {
          // Eul и Wind Waker: таймер посередине самого смерча. Точка мира запоминается один раз (там, где
          // героя подняло, на половине высоты вихря), поэтому таймер не дёргается вместе с крутящимся
          // героем, а при движении камеры остаётся на смерче.
          var fz = WB.frozen[b.fkey];
          keep[b.fkey] = true;
          if (!fz) {
            var p0 = safe(function () { return Entities.GetAbsOrigin(b.ent); }, null);
            if (!p0) return;
            fz = WB.frozen[b.fkey] = { wx: p0[0], wy: p0[1], wz: (b.gz !== null ? b.gz : p0[2]) + EUL_MID };
          }
          var c = worldToLocal(fz.wx, fz.wy, fz.wz);
          if (!c || c[0] < -60 || c[0] > rs[0] + 60 || c[1] < -60 || c[1] > rs[1] + 60) return;
          var ek = k * 1.3, ep = euPanel(eu++);
          ep.on = true;
          ss(ep.o, "position", (c[0] - EUL_W * ek / 2).toFixed(1) + "px " + (c[1] - 30 * ek).toFixed(1) + "px 0px");
          ss(ep.o, "opacity", "1");
          ss(ep.inner, "uiScale", Math.round(ek * 100) + "%");
          txt(ep.name, b.name);
          txt(ep.secs, rem < 10 ? rem.toFixed(1) : String(Math.ceil(rem)));
          ss(ep.name, "color", b.enemy ? "#ffb3ad" : "#ffffff");
          ss(ep.fill, "width", (clamp(rem / b.dur, 0, 1) * 100).toFixed(1) + "%");
          ss(ep.fill, "backgroundColor", b.color);
          ss(ep.fill, "boxShadow", b.color + " 0px 0px 6px 0px");
          return;
        }
        var p = safe(function () { return Entities.GetAbsOrigin(b.ent); }, null);
        if (!p) return;
        var z = p[2] + (safe(function () { return Entities.GetHealthBarOffset(b.ent); }, 0) || 200);
        var loc = worldToLocal(p[0], p[1], z);
        if (!loc) return;
        var kk = k, x = loc[0] - w / 2, y = loc[1] - (44 + b.idx * 24) * k;
        if (x < -WB_W * kk || x > rs[0] || y < -30 || y > rs[1]) return;
        var q = wbPanel(used++);
        q.on = true;
        ss(q.o, "position", x.toFixed(1) + "px " + y.toFixed(1) + "px 0px");
        ss(q.o, "opacity", "1");
        ss(q.inner, "uiScale", Math.round(kk * 100) + "%");
        txt(q.name, b.name);
        txt(q.secs, rem < 10 ? rem.toFixed(1) : String(Math.ceil(rem)));
        ss(q.name, "color", b.enemy ? "#ffb3ad" : "#ffffff");
        ss(q.fill, "width", (clamp(rem / b.dur, 0, 1) * 100).toFixed(1) + "%");
        ss(q.fill, "backgroundColor", b.color);
        ss(q.fill, "boxShadow", b.color + " 0px 0px 6px 0px");
      });
    }
    for (var i = used; i < WB.pool.length; i++) if (WB.pool[i].on) { WB.pool[i].on = false; ss(WB.pool[i].o, "opacity", "0"); }
    for (var j = eu; j < WB.eul.length; j++) if (WB.eul[j].on) { WB.eul[j].on = false; ss(WB.eul[j].o, "opacity", "0"); }
    for (var f in WB.frozen) if (!keep[f]) delete WB.frozen[f];
    WB.shown = used;
    WB.eulShown = eu;
  }

  // Таймер Eul: подпись, крупные секунды по центру и полоска под ними
  function euPanel(i) {
    while (WB.eul.length <= i) {
      var o = mk("Panel", L.world, "", { width: "fit-children", height: "fit-children", opacity: "0" });
      var inner = mk("Panel", o, "", { width: EUL_W + "px", flowChildren: "down", padding: "3px 6px 5px 6px",
        backgroundColor: "#0b0e14a0", borderRadius: "6px", border: "1px solid #ffffff30" });
      var sh = "0px 0px 3px 3.0 #000000";
      var name = lbl(inner, "", { fontSize: "12px", fontWeight: "bold", color: "#ffffff", textShadow: sh,
        horizontalAlign: "center", textAlign: "center" });
      var secs = lbl(inner, "", { fontSize: "26px", fontWeight: "black", color: "#ffffff", textShadow: sh,
        horizontalAlign: "center", textAlign: "center", marginTop: "-2px" });
      var track = mk("Panel", inner, "", { width: "100%", height: "7px", backgroundColor: "#000000c0", borderRadius: "3px",
        border: "1px solid #000000", marginTop: "1px" });
      var fill = mk("Panel", track, "", { width: "100%", height: "100%", borderRadius: "2px" });
      WB.eul.push({ o: o, inner: inner, name: name, secs: secs, fill: fill, on: false });
    }
    return WB.eul[i];
  }

  // Число HP над полосками игры (обычный матч, если полоски — панели Panorama). Позицию
  // перечитываем каждый кадр: полоска двигается вместе с героем и камерой.
  var HBN = { pool: [], shown: 0 };
  function hpNumStep() {
    var used = 0;
    if (S.world.on && S.world.hpNum && HB.bars.length && M.clock !== null && L.world && myHero() < 0) {
      var k = clamp(S.world.size, 40, 200) / 100;
      HB.bars.forEach(function (b) {
        if (b.local ? !S.world.self : (b.enemy ? (!S.world.enemies || M.spectator) : !S.world.allies)) return;
        if (!(b.hp >= 0) || !(b.hpMax > 0) || !safe(function () { return b.p.IsValid(); }, false)) return;
        var pos = safe(function () { return b.p.GetPositionWithinWindow(); }, null), w = b.p.actuallayoutwidth;
        if (!pos || !isFinite(pos.x) || !(w > 0)) return;
        while (HBN.pool.length <= used) {
          HBN.pool.push(lbl(L.world, "", { fontSize: "14px", fontWeight: "bold", color: "#ffffff", textAlign: "center", width: "120px",
            textShadow: "0px 0px 3px 3.0 #000000", opacity: "0" }));
        }
        var l = HBN.pool[used++], loc = toLocal(pos.x + w / 2, pos.y);
        l.dhOn = true;
        var ab = hpAbs(b);
        txt(l, ab !== null ? String(Math.round(ab)) : Math.round(hpPct(b)) + "%");
        ss(l, "color", b.enemy ? "#ffb3ad" : "#d8ffd0");
        ss(l, "uiScale", Math.round(k * 100) + "%");
        ss(l, "position", (loc[0] - 60).toFixed(1) + "px " + (loc[1] - 20 * k).toFixed(1) + "px 0px");
        ss(l, "opacity", "1");
      });
    }
    for (var i = used; i < HBN.pool.length; i++) if (HBN.pool[i].dhOn) { HBN.pool[i].dhOn = false; ss(HBN.pool[i], "opacity", "0"); }
    HBN.shown = used;
  }

  // ---------------- метки над героями: «Добей», рамки отладки, свой ТП, таймер Eul ----------------
  // Позиции берём каждый кадр: в кастомках из Entities (Game.WorldToScreenX/Y), в обычном матче —
  // из полосок здоровья игры (если игра рисует их панелями, см. «Главная → Проверка API»).
  function px1080(v) { return v * rootSize()[1] / 1080; }
  // точка мира -> единицы корня; null, если игра не ответила
  function worldToLocal(x, y, z) {
    var sx = safe(function () { return Game.WorldToScreenX(x, y, z); }, -1);
    var sy = safe(function () { return Game.WorldToScreenY(x, y, z); }, -1);
    if (!(sx >= 0) || !(sy >= 0) || !isFinite(sx) || !isFinite(sy)) return null;
    return toLocal(sx, sy);
  }
  // герой из Entities: голова (над ней полоска HP игры) и ноги
  function entScreen(e) {
    var p = safe(function () { return Entities.GetAbsOrigin(e); }, null);
    if (!p) return null;
    var off = safe(function () { return Entities.GetHealthBarOffset(e); }, 0) || 200;
    var head = worldToLocal(p[0], p[1], p[2] + off), feet = worldToLocal(p[0], p[1], p[2]);
    return head && feet ? { head: head, feet: feet, top: head[1] - px1080(24) } : null;
  }
  // герой по полоске игры: низ полоски — над головой, ноги примерно на 60 px ниже (при 1080p)
  function barScreen(b) {
    if (!safe(function () { return b.p.IsValid(); }, false)) return null;
    var pos = safe(function () { return b.p.GetPositionWithinWindow(); }, null), w = b.p.actuallayoutwidth, h = b.p.actuallayoutheight;
    if (!pos || !isFinite(pos.x) || !isFinite(pos.y) || !(w > 0) || !(h > 0)) return null;
    var head = toLocal(pos.x + w / 2, pos.y + h);
    return { head: head, feet: [head[0], head[1] + px1080(60)], top: toLocal(pos.x, pos.y)[1],
      box: [toLocal(pos.x, pos.y), [w / G.sx, h / G.sy]] };
  }
  // HP: проценты и (если полоска игры отдаёт настоящие числа) единицы
  function hpPct(h) { return !(h.hp >= 0) || !(h.hpMax > 0) ? null : (h.hpMax > 1 ? h.hp / h.hpMax * 100 : h.hp * 100); }
  function hpAbs(h) { return h.hp >= 0 && h.hpMax > 150 ? h.hp : null; }

  // Герои на экране сейчас: {key, enemy, local, head, feet, top, hp, hpMax, name, bar}
  function heroesOnScreen() {
    var out = [];
    if (M.clock === null) return out;
    if (M.entMode) {
      var me = myHero();
      (safe(function () { return Entities.GetAllHeroEntities(); }, []) || []).forEach(function (e) {
        if (!isEnt(e) || !safe(function () { return Entities.IsAlive(e); }, false)) return;
        var enemy = !!safe(function () { return Entities.IsEnemy(e); }, false);
        if (enemy && !(E[e] && E[e].seen)) return;            // враг в тумане
        var sc = entScreen(e);
        if (!sc) return;
        out.push({ key: "e" + e, ent: e, enemy: enemy, local: e === me, head: sc.head, feet: sc.feet, top: sc.top,
          hp: safe(function () { return Entities.GetHealth(e); }, null), hpMax: safe(function () { return Entities.GetMaxHealth(e); }, null),
          name: E[e] ? E[e].name : "", bar: null });
      });
      return out;
    }
    HB.bars.forEach(function (b) {
      var sc = barScreen(b);
      if (!sc) return;
      var pl = R.by[b.pid];
      out.push({ key: b.pid >= 0 ? "p" + b.pid : "", enemy: b.enemy, local: b.local, head: sc.head, feet: sc.feet, top: sc.top,
        hp: b.hp, hpMax: b.hpMax, name: pl ? pl.name : "", bar: b, box: sc.box });
    });
    return out;
  }

  // ---- «Добей»: видимый враг с малым HP ----
  // Только то, что игра и так показывает на полоске здоровья врага.
  function isLethal(h) {
    if (!h.enemy) return false;
    var pc = hpPct(h), ab = hpAbs(h);
    if (pc === null || h.hp <= 0) return false;
    return pc <= S.enemies.lethalPct || (S.enemies.lethalHp > 0 && ab !== null && ab <= S.enemies.lethalHp);
  }
  var LET = { pool: [], shown: 0, was: {}, noteAt: {} };
  function letPanel(i) {
    while (LET.pool.length <= i) {
      var o = mk("Panel", L.world, "", { width: "120px", height: "fit-children", flowChildren: "down", opacity: "0" });
      var t = lbl(o, "ДОБЕЙ", { horizontalAlign: "center", fontSize: "15px", fontWeight: "bold", color: "#ff5252", letterSpacing: "2px",
        textShadow: "0px 0px 6px 3.0 #b71c1c" });
      var hp = lbl(o, "", { horizontalAlign: "center", fontSize: "12px", fontWeight: "bold", color: "#ffd0cc",
        textShadow: "0px 0px 3px 3.0 #000000", marginTop: "-2px" });
      var ch = chevron(o, "down", "#ff5252", 8);
      ch.style.horizontalAlign = "center";
      ch.style.marginTop = "-2px";
      LET.pool.push({ o: o, t: t, hp: hp, ch: ch, on: false });
    }
    return LET.pool[i];
  }
  function lethalStep(now, heroes) {
    var used = 0, live = {};
    if (S.enemies.lethal && !M.spectator && L.world) {
      var k = clamp(S.world.size, 40, 200) / 100, pulse = 0.5 + 0.5 * Math.sin(now * 7);
      heroes.forEach(function (h) {
        if (!isLethal(h)) return;
        var q = letPanel(used++), ab = hpAbs(h);
        q.on = true;
        if (h.key) live[h.key] = true;
        txt(q.hp, ab !== null ? Math.round(ab) + " HP" : Math.round(hpPct(h)) + "%");
        ss(q.o, "uiScale", Math.round(k * (100 + 8 * pulse)) + "%");
        ss(q.o, "opacity", (0.65 + 0.35 * pulse).toFixed(2));
        ss(q.o, "position", (h.head[0] - 60).toFixed(1) + "px " + (h.top - 58 * k).toFixed(1) + "px 0px");
        if (h.key && !LET.was[h.key] && S.enemies.lethalNote && M.clock !== null && !(now - (LET.noteAt[h.key] || -99) < 20)) {
          LET.noteAt[h.key] = now;
          note("lethal_" + h.key, "Добей: " + (h.name || "враг"), ab !== null ? Math.round(ab) + " HP" : Math.round(hpPct(h)) + "% HP", "#ff5252", 2.5);
        }
      });
    }
    LET.was = live;
    for (var i = used; i < LET.pool.length; i++) if (LET.pool[i].on) { LET.pool[i].on = false; ss(LET.pool[i].o, "opacity", "0"); }
    LET.shown = used;
  }

  // ---- рамки вокруг полосок игры: что мод видит на экране (для отладки) ----
  var DBG = { pool: [], shown: 0 };
  function debugBarsStep(heroes) {
    var used = 0;
    if (S.enemies.debugBars && L.world && M.clock !== null && !M.entMode) {
      heroes.forEach(function (h) {
        if (!h.bar || !h.box) return;
        while (DBG.pool.length <= used) {
          var o = mk("Panel", L.world, "", { borderRadius: "4px", opacity: "0" });
          var l = lbl(L.world, "", { fontSize: "11px", fontWeight: "bold", color: "#ffffff", backgroundColor: "#000000c0",
            padding: "1px 5px", borderRadius: "4px", opacity: "0" });
          DBG.pool.push({ o: o, l: l, on: false });
        }
        var q = DBG.pool[used++], b = h.bar, xy = h.box[0], wh = h.box[1];
        var col = b.local ? "#69f0ae" : (b.enemy ? (b.pid >= 0 ? "#ff5252" : "#ffd54f") : "#40c4ff");
        q.on = true;
        ss(q.o, "border", "2px solid " + col);
        ss(q.o, "width", wh[0].toFixed(1) + "px");
        ss(q.o, "height", wh[1].toFixed(1) + "px");
        ss(q.o, "position", xy[0].toFixed(1) + "px " + xy[1].toFixed(1) + "px 0px");
        ss(q.o, "opacity", "1");
        var pl = R.by[b.pid];
        txt(q.l, (b.local ? "ты" : (b.enemy ? "враг" : "союзник")) + (b.name ? " «" + b.name + "»" : "") + " → " +
          (pl ? pl.name + " (" + b.how + ")" : "не узнан") + (b.hl ? " · подсвечен" : ""));
        ss(q.l, "color", col);
        ss(q.l, "position", xy[0].toFixed(1) + "px " + (xy[1] - 18).toFixed(1) + "px 0px");
        ss(q.l, "opacity", "1");
      });
    }
    for (var i = used; i < DBG.pool.length; i++) if (DBG.pool[i].on) {
      DBG.pool[i].on = false; ss(DBG.pool[i].o, "opacity", "0"); ss(DBG.pool[i].l, "opacity", "0");
    }
    DBG.shown = used;
  }

  // ---- свой ТП: куда телепортируешься ----
  // Место берём из клика, пока выбрана цель ТП (ячейка ТП подсвечена классом is_active), или,
  // при быстром применении, из положения курсора в момент начала ТП. Клик по миникарте
  // переводим в координаты мира по её калибровке, клик по земле — через GameUI.GetScreenWorldPosition.
  // Время: в кастомках из эффекта modifier_teleporting, в обычном матче — по своей полоске канала
  // (DOTAChannelBar). Куда телепортируются враги, игра моду не сообщает.
  var TPD = { dest: null, destAt: -99, endAt: -99, how: "", down: false, lastAim: -99, cdWas: false, cdAt: -99, active: false,
    start: -99, rem: 0, dur: 3, mk: null, bar: null };
  var CHB = { p: null, at: -99 };
  function channelFrac() {
    var now = wall();
    if (!CHB.p || !safe(function () { return CHB.p.IsValid(); }, false)) {
      CHB.p = null;
      if (now - CHB.at < 3) return null;
      CHB.at = now;
      CHB.p = fct(hud || findHud(), "ChannelBar");
      if (!CHB.p) return null;
    }
    if (hasCls(CHB.p, "Hidden") || safe(function () { return CHB.p.visible; }, true) === false) return null;
    var bar = fct(CHB.p, "ChannelBarProgress"), box = fct(CHB.p, "ChannelProgressContainer");
    var w = bar ? bar.actuallayoutwidth : 0, W = box ? box.actuallayoutwidth : 0;
    return W > 0 ? clamp(w / W, 0, 1) : 0;
  }
  function tpAiming(slot) {
    if (slot && hasCls(slot, "is_active")) return true;
    if (!M.entMode) return false;
    var a = safe(function () { return Abilities.GetLocalPlayerActiveAbility(); }, -1);
    return a > 0 && /tpscroll|travel_boots/.test(String(safe(function () { return Abilities.GetAbilityName(a); }, "") || ""));
  }
  // свой эффект телепорта (кастомки): {rem, dur} или null
  function ownTpBuff() {
    var me = myHero();
    if (!(me > 0)) return null;
    var n = Math.min(64, safe(function () { return Entities.GetNumBuffs(me); }, 0) || 0);
    for (var i = 0; i < n; i++) {
      var b = safe(function () { return Entities.GetBuff(me, i); }, -1);
      if (b === undefined || b === null || b < 0) continue;
      if (safe(function () { return Buffs.GetName(me, b); }, "") !== "modifier_teleporting") continue;
      var rem = safe(function () { return Buffs.GetRemainingTime(me, b); }, 0), dur = safe(function () { return Buffs.GetDuration(me, b); }, 0);
      if (rem > 0) return { rem: rem, dur: dur > 0 ? dur : 3 };
    }
    return null;
  }
  // миникарта (единицы корня внутри неё) -> мир; обратное worldToMinimap
  function minimapToWorld(lx, ly) {
    if (!mm) return null;
    var u = 0.5 + (lx / mm.w - 0.5 - S.map.offX / 100) / (S.map.scaleX / 100);
    var v = 0.5 + (ly / mm.h - 0.5 - S.map.offY / 100) / (S.map.scaleY / 100);
    return [MAPB.minX + u * (MAPB.maxX - MAPB.minX), MAPB.minY + (1 - v) * (MAPB.maxY - MAPB.minY), null];
  }
  function cursorWorld() {
    var c = safe(function () { return GameUI.GetCursorPosition(); }, null);
    if (!c || !isFinite(c[0]) || c[0] < 0 || c[1] < 0) return null;
    var l = toLocal(c[0], c[1]);
    if (mm && l[0] >= mm.x && l[0] <= mm.x + mm.w && l[1] >= mm.y && l[1] <= mm.y + mm.h) {
      var m = minimapToWorld(l[0] - mm.x, l[1] - mm.y);
      if (m) m.push("миникарта");
      return m;
    }
    var w = screenToWorld(c[0], c[1]);
    return w ? [w[0], w[1], isFinite(w[2]) ? w[2] : null, "земля"] : null;
  }
  function tpStep(now) {
    var on = S.world.tpDest && M.clock !== null && !M.spectator;
    var slot = on ? hudPanels().tp : null;
    var down = on && !!safe(function () { return GameUI.IsMouseDown(0); }, false);
    var pressed = down && !TPD.down;
    TPD.down = down;
    if (!on) { TPD.active = false; tpDraw(now); return; }
    var aiming = tpAiming(slot);
    if (aiming) TPD.lastAim = now;
    // клик, пока выбрана цель ТП (игра может снять выбор в тот же кадр, поэтому 0.15 с запаса)
    if (pressed && (aiming || now - TPD.lastAim < 0.15)) {
      var d = cursorWorld();
      if (d) { TPD.dest = d; TPD.destAt = now; TPD.how = "клик"; }
    }
    var cd = slot ? hasCls(slot, "in_cooldown") : false;
    if (cd && !TPD.cdWas) TPD.cdAt = now;
    TPD.cdWas = cd;
    var ent = M.entMode ? ownTpBuff() : null;
    var frac = ent ? null : channelFrac();
    var chan = !!ent || frac !== null;
    if (!TPD.active && chan && (ent || now - TPD.cdAt < 0.7)) {
      TPD.active = true;
      TPD.start = now;
      TPD.dur = ent ? ent.dur : 3;
      // клик был для этого ТП (после прошлого и не раньше 2 с назад)? Иначе быстрое применение: место — где курсор
      if (!(now - TPD.destAt < 2 && TPD.destAt > TPD.endAt)) {
        var c = cursorWorld();
        TPD.dest = c;
        TPD.how = c ? "курсор" : "";
      }
    } else if (TPD.active && !chan) { TPD.active = false; TPD.endAt = now; }
    if (TPD.active) {
      var el = now - TPD.start;
      if (ent) TPD.rem = ent.rem;
      else if (frac !== null && frac > 0.08) TPD.rem = Math.max(0, el / frac - el);
      else TPD.rem = Math.max(0, TPD.dur - el);
      if (ent) TPD.dur = ent.dur; else if (frac > 0.08) TPD.dur = el / frac;
    }
    tpDraw(now);
  }
  function tpDraw(now) {
    var show = TPD.active && !!TPD.dest;
    // миникарта: пульсирующее кольцо и секунды
    if (L.mm) {
      if (!TPD.mk || !safe(function () { return TPD.mk.box.IsValid(); }, false)) {
        var box = mk("Panel", L.mm, "DotaHelperTpDest", { width: "60px", height: "fit-children", flowChildren: "down", opacity: "0" });
        var ring = mk("Panel", box, "", { horizontalAlign: "center", width: "18px", height: "18px", borderRadius: "50%",
          border: "2px solid #4fc3f7", backgroundColor: "#4fc3f730", boxShadow: "#4fc3f7 0px 0px 8px 1px" });
        var t = lbl(box, "", { horizontalAlign: "center", fontSize: "12px", fontWeight: "bold", color: "#e1f5fe",
          textShadow: "0px 0px 3px 3.0 #000000" });
        TPD.mk = { box: box, ring: ring, t: t };
      }
      var m = TPD.mk;
      if (show && mm) {
        var mp = worldToMinimap(TPD.dest[0], TPD.dest[1]), pz = 0.5 + 0.5 * Math.sin(now * 9), rs = 16 + 6 * pz;
        ss(m.ring, "width", rs.toFixed(1) + "px");
        ss(m.ring, "height", rs.toFixed(1) + "px");
        txt(m.t, TPD.rem.toFixed(1));
        ss(m.box, "position", (mp[0] - 30).toFixed(1) + "px " + (mp[1] - rs / 2).toFixed(1) + "px 0px");
        ss(m.box, "opacity", "1");
      } else ss(m.box, "opacity", "0");
    }
    // на земле: полоска с отсчётом, если это место сейчас на экране
    if (!L.world) return;
    if (!TPD.bar || !safe(function () { return TPD.bar.o.IsValid(); }, false)) {
      var o = mk("Panel", L.world, "DotaHelperTpBar", { width: "fit-children", height: "fit-children", opacity: "0" });
      var inner = mk("Panel", o, "", { width: "150px", flowChildren: "down" });
      var top = mk("Panel", inner, "", { width: "100%", flowChildren: "right" });
      var sh = "0px 0px 3px 3.0 #000000";
      var name = lbl(top, "ТП сюда", { fontSize: "15px", fontWeight: "bold", color: "#e1f5fe", textShadow: sh });
      spacer(top);
      var secs = lbl(top, "", { fontSize: "15px", fontWeight: "bold", color: "#ffffff", textShadow: sh });
      var track = mk("Panel", inner, "", { width: "100%", height: "8px", backgroundColor: "#000000c0", borderRadius: "4px",
        border: "1px solid #000000", marginTop: "1px" });
      var fill = mk("Panel", track, "", { width: "100%", height: "100%", borderRadius: "3px", backgroundColor: "#4fc3f7",
        boxShadow: "#4fc3f7 0px 0px 8px 0px" });
      TPD.bar = { o: o, inner: inner, secs: secs, fill: fill };
    }
    var q = TPD.bar, pt = null;
    if (show) {
      var z = TPD.dest[2] !== null && isFinite(TPD.dest[2]) ? TPD.dest[2] : 128;
      pt = worldToLocal(TPD.dest[0], TPD.dest[1], z + 60);
      var rr = rootSize();
      if (pt && (pt[0] < 0 || pt[0] > rr[0] || pt[1] < 0 || pt[1] > rr[1])) pt = null;
    }
    if (!pt) { ss(q.o, "opacity", "0"); return; }
    var k = clamp(S.world.size, 40, 200) / 100;
    ss(q.inner, "uiScale", Math.round(k * 100) + "%");
    ss(q.o, "position", (pt[0] - 75 * k).toFixed(1) + "px " + (pt[1] - 30 * k).toFixed(1) + "px 0px");
    txt(q.secs, TPD.rem.toFixed(1));
    ss(q.fill, "width", (clamp(TPD.dur > 0 ? TPD.rem / TPD.dur : 0, 0, 1) * 100).toFixed(1) + "%");
    ss(q.o, "opacity", "1");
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
    mm = { w: w / G.sx, h: h / G.sy, x: a[0], y: a[1] };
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
      var on = show && !r.seen && !r.dead && r.lastSeenClock !== null && !!r.lastSeenPos;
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
  var SAMPLE_MISS = [["Враг 1", "ур. 7 · река (верх)", "7с", "#ffffff"], ["Враг 2", "ур. 9 · мёртв", "0:35", "#90a4ae"],
    ["Враг 3", "ур. 6 · мид", "1:04", "#ff8a65"]];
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

  // строки окна «Враги»: из списка игроков (работает в любом матче) и записей о видимости
  function enemyRows(clock) {
    var out = [], byPid = {}, used = {};
    for (var k in E) if (E[k].pid >= 0) byPid[E[k].pid] = E[k];
    var src = R.list.filter(function (p) { return p.team !== M.team; });
    src.forEach(function (p) { var r = byPid[p.pid]; if (r) used[r.key] = true; out.push(enemyRow(p, r, clock)); });
    for (var x in E) if (!used[E[x].key]) out.push(enemyRow(null, E[x], clock));
    if (S.enemies.listMode === "missing") {
      out = out.filter(function (o) { return o.dead || o.ago !== null; });
      out.sort(function (a, b) { return (a.dead ? 1e6 + a.resp : a.ago) - (b.dead ? 1e6 + b.resp : b.ago); });
    } else out.sort(function (a, b) { return a.order - b.order; });
    return out;
  }
  function enemyRow(p, r, clock) {
    var dead = !!((p && p.dead) || (r && r.dead));
    var ago = r && !dead && !r.seen && r.lastSeenClock !== null ? clock - r.lastSeenClock : null;
    if (ago !== null && (ago < 1 || ago > S.enemies.forget)) ago = null;
    var lvl = p && p.level > 0 ? "ур. " + p.level : "";
    var where = dead ? "мёртв" : (ago !== null ? (ZONE_RU[r.zone] || "в тумане") : (r && r.seen ? "на виду" : ""));
    var resp = p ? p.respawn : 0;
    return { name: r && r.ent > 0 ? r.name : p.name, icon: r && r.ent > 0 ? r.icon : p.icon, dead: dead, ago: ago, resp: resp,
      sub: [lvl, where].filter(function (t) { return !!t; }).join(" · "),
      time: dead ? (resp > 0 ? fmt(Math.ceil(resp)) : "") : (ago !== null ? fmtAgo(ago) : ""),
      color: dead ? "#90a4ae" : (ago !== null ? agoColor(ago) : T.text),
      order: p ? p.pid : 100 + (Number(r.ent) || 0) };
  }

  function updateMissingWin(clock) {
    var rows = S.enemies.list && !M.spectator && clock !== null ? enemyRows(clock) : [];
    var demo = edit.on && !rows.length;
    var show = elShown("missing") && (rows.length > 0 || edit.on);
    elVis("missing", show);
    if (!show) return;
    if (demo) rows = SAMPLE_MISS.map(function (s) { return { name: s[0], sub: s[1], time: s[2], color: s[3], icon: "", dead: false }; });
    var dead = rows.filter(function (o) { return o.dead; }).length;
    ss(L.mwClose, "visibility", edit.on ? "collapse" : "visible");
    var hint = !demo && !M.entMode && !HB.root ? (AF.alt ? "Alt зажат: видно, кто из врагов на виду" : "Кто на виду и кто ушёл в туман: держи Alt") : "";
    txt(L.mwHint, hint);
    ss(L.mwHint, "visibility", hint ? "visible" : "collapse");
    txt(L.mw.right, dead ? "мертвы " + dead : String(rows.length));
    ss(L.mw.right, "color", dead ? T.green : acc());
    for (var j = 0; j < L.miss.length; j++) {
      var row = L.miss[j], ms = rows[j];
      ss(row.row, "visibility", ms ? "visible" : "collapse");
      if (!ms) continue;
      if (row.icon !== ms.icon) { row.icon = ms.icon; if (ms.icon) safe(function () { row.img.SetImage(ms.icon); }); }
      ss(row.img, "saturation", ms.dead ? "0" : (ms.time ? "0.35" : "1"));
      ss(row.img, "opacity", ms.dead ? "0.45" : "1");
      txt(row.name, ms.name);
      txt(row.zone, ms.sub);
      txt(row.time, ms.time);
      ss(row.time, "color", ms.color);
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
    var k = clamp(S.fx.flashPower, 0, 100) / 100;   // яркость вспышек из настроек
    if (best && k > 0) { setEdges(best.c, a * k); return; }
    if (H.lowHp > 0 && k > 0) { setEdges("#ff1744", (0.45 + 0.4 * (0.5 + 0.5 * Math.sin(now * 6))) * k); return; }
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
    // каждая часть в своём try: ошибка в трейле не должна ломать меню или полоски
    try { chordStep(now); inputStep(now, cur); if (edit.on) editStep(); } catch (e) { logErr("мышь и клавиши", e); }
    try { trailStep(now, dt, cur); partStep(dt); ripplesStep(now, cur); } catch (e) { logErr("трейл", e); }
    try { centerStep(now); edgeStep(now); } catch (e) { logErr("вспышки", e); }
    try { worldStep(now); } catch (e) { logErr("полоски", e); }
    try { hpNumStep(); } catch (e) { logErr("числа HP", e); }
    try {
      var need = (S.enemies.lethal || S.enemies.debugBars) && M.clock !== null;
      var heroes = need ? heroesOnScreen() : [];
      lethalStep(now, heroes);
      debugBarsStep(heroes);
    } catch (e) { logErr("метки над героями", e); }
    try { tpStep(now); } catch (e) { logErr("ТП", e); }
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
    ["ОСНОВНОЕ", [["home", "Главная", "Что мод понимает о матче, пресеты, состояние мода"]]],
    ["ИГРА", [["timers", "Таймеры", "Руны, святилища, отводы и стаки: тайминги встроены, патч 7.42"],
      ["roshan", "Рошан", "Рошан, Аегис и Торментор по правилам 7.42, режим Турбо"],
      ["world", "Над героями", "Полоски над героями: ТП, Eul, BKB и другие эффекты"],
      ["enemies", "Враги", "Последнее место врагов на миникарте"],
      ["hero", "Герой", "Подсказки про твоего героя"]]],
    ["ВИЗУАЛ", [["interface", "Интерфейс", "Цвет, прозрачность, размер и расположение окон"],
      ["alerts", "Оповещения", "Карточки с отсчётом, вспышки и звуки"],
      ["cursor", "Курсор", "Трейл за мышью и круги при клике"]]],
    ["ПРОЧЕЕ", [["accept", "Авто-принятие", "Автоматически принимать найденную игру"],
      ["config", "Конфиг", "Клавиша меню, сохранение настроек, обновление, сброс"]]]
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
      var unit = myHeroUnit();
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
    flushSave(true);
    // один раз за запуск Dota: изменения из меню переживут перезапуск только через код в Minify
    if (store.writes && !shared.codeHinted && !codeSynced()) {
      shared.codeHinted = true;
      note("codehint", "Настройки сохранены до перезапуска Dota", "Чтобы навсегда: Меню → Конфиг → «Скопировать код» и вставь его в Minify", acc(), 7);
    }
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

  // строка «ключ — значение»: ключ слева, значение справа и переносится на новые строки,
  // а не обрезается (раньше длинное значение срезалось слева)
  function kv(g, key, fn) {
    var r = mk("Panel", g, "", { width: "100%", flowChildren: "right", padding: "5px 0px" });
    lbl(r, key, { fontSize: "13px", color: T.sub, width: "46%", verticalAlign: "top" });
    var v = lbl(r, "", { fontSize: "13px", fontWeight: "bold", color: T.text, verticalAlign: "top", textAlign: "right",
      width: "fill-parent-flow(1.0)", marginLeft: "10px" });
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

  // выбор звука: как выпадающий список, но выбранный звук сразу проигрывается
  function sndCb(g, title, path, desc) {
    var r = row(g, title, desc);
    var b = cbc(r.right, ALL_SOUNDS, function () { return getP(path); }, function (v) { setP(path, v); playChoice(v, true); }, cid("DHc_", path), 190);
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
    // длинный список — в две колонки, чтобы влезал на экран
    var cols = options.length > 10 ? 2 : 1, rows = Math.ceil(options.length / cols);
    var box = popAt(anchor, w * cols + 10 * (cols - 1), rows * 30 + 10);
    box.style.flowChildren = cols > 1 ? "right-wrap" : "down";
    var cur = get();
    options.forEach(function (op) {
      var sel = op[0] === cur;
      var it = btn(box, "DHopt_" + op[0], { width: cols > 1 ? "50%" : "100%", height: "30px", borderRadius: "6px", padding: "0px 10px", flowChildren: "right",
        backgroundColor: sel ? al(acc(), 0.15) : "#00000000" }, function () { closePop(); pick(op[0]); },
        { nohover: true, hint: "", hover: function (b, over) { if (!sel) ss(b, "backgroundColor", over ? "#ffffff0d" : "#00000000"); } });
      lbl(it, op[1], { fontSize: "13px", color: sel ? acc() : T.text, fontWeight: sel ? "bold" : "normal", verticalAlign: "center", width: "fill-parent-flow(1.0)",
        textOverflow: "ellipsis", whiteSpace: "nowrap" });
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
      s.world.on = false;
      s.hero.ult = false; s.hero.items = false; s.hero.midas = false; s.hero.skillPoints = false; s.hero.lhGoal = 0;
      keep.ui.watermark = false;
    } else if (id === "all") {
      for (var k in s.timers) s.timers[k].on = true;
      s.fx.trail = "rainbow"; s.fx.trailGlow = true; s.enemies.mia = true;
      s.world.on = true; s.world.self = true;
      keep.ui.watermark = true; keep.ui.timers = true; keep.ui.toasts = true;
    }
    s.menuKey = keep.menuKey; s.ui = keep.ui; s.map = keep.map; s.accept = keep.accept;
    S = s;
    changed();
  }
  function presetGroup(col) {
    var g = group(col, "Пресеты");
    para(g, "Пресет меняет таймеры, эффекты и подсказки. Клавиша меню, тема, расположение окон и авто-принятие остаются как есть.");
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
  function liveText(g, fn) {
    var l = lbl(g, "", { fontSize: "12px", color: T.sub, width: "100%", marginTop: "3px", marginBottom: "6px" });
    var f = function () { var t = String(fn() || ""); txt(l, t); ss(l, "visibility", t ? "visible" : "collapse"); };
    f();
    menu.live.push(f);
    return l;
  }

  // ---------------- вкладки ----------------
  function tabHome(a, b) {
    var g = group(a, "Матч");
    kv(g, "Стадия", function () { return (STAGES[M.state] || ("код " + M.state)) + (M.paused ? " · пауза" : ""); });
    kv(g, "Игровое время", function () { return M.clock === null ? "ещё не идёт" : fmt(M.clock); });
    kv(g, "Режим", modeText);
    kv(g, "Время суток", function () { return safe(function () { return Game.IsDayTime(); }, true) ? "день" : "ночь"; });
    kv(g, "Карта", function () { return M.map || "?"; });
    kv(g, "Игроков в командах", function () { return M.players + (M.bots ? " (ботов " + M.bots + ")" : ""); });
    kv(g, "Таймеры", function () { return timersActive() ? "работают" : "выключены (нестандартная карта)"; });
    var p = group(a, "Ты");
    kv(p, "Сторона", function () { return M.team === 2 ? "Свет (Radiant)" : M.team === 3 ? "Тьма (Dire)" : "нет (зритель)"; });
    kv(p, "Герой", function () {
      var u = myHeroUnit();
      if (!u) return "ещё не выбран";
      return heroDisplayName(u) + (myHero() > 0 ? "" : " (данных героя игра не даёт)");
    });
    var lp = function () { return localPlayer(); };
    kv(p, "Уровень", function () { return safe(function () { return Players.GetLevel(lp()); }, "?"); });
    kv(p, "K / D / A", function () { return safe(function () { return Players.GetKills(lp()) + " / " + Players.GetDeaths(lp()) + " / " + Players.GetAssists(lp()); }, "?"); });
    kv(p, "Ластхиты / денаи", function () { return safe(function () { return Players.GetLastHits(lp()) + " / " + Players.GetDenies(lp()); }, "?"); });
    kv(p, "GPM / XPM", function () {
      return safe(function () { return Math.round(Players.GetGoldPerMin(lp())) + " / " + Math.round(Players.GetXPPerMin(lp())); }, "?");
    });
    var api = group(a, "Проверка API");
    para(api, "Что отвечает игра на запросы мода про тебя, героя, врагов и панели HUD. Если что-то не работает, пришли скриншот этого блока.");
    var pr = { tick: -1, v: [] };
    function prLine(i) {
      return function () {
        if (pr.tick !== DIAG.ticks) { pr.tick = DIAG.ticks; pr.v = safe(function () { return probe().concat(screenProbe()); }, []); }
        return pr.v[i] || "";
      };
    }
    for (var i = 0; i < 11; i++) liveText(api, prLine(i));

    presetGroup(b);
    var s2 = group(b, "Состояние мода");
    kv(s2, "Работает из", function () { return HOST === "hud" ? "главного HUD" : "магазина"; });
    kv(s2, "Настройки", storeText);
    kv(s2, "Номер игрока", function () { return M.lp >= 0 ? M.lp + " · " + lpSrc : "не найден"; });
    kv(s2, "Герой найден через", function () { myHero(); return heroSrc; });
    kv(s2, "Данные героя", function () {
      var sn = H.snap;
      if (!sn) return M.clock === null ? "после начала игры" : "нет";
      return sn.src === "Entities" ? "из Entities (как в кастомке)" : "из нижней панели HUD" + (sn.mine ? "" : " (выбран не твой герой)");
    });
    kv(s2, "Враги видны через", function () {
      if (M.entMode) return "Entities";
      return "список игроков" + (HB.root ? " + полоски над героями" : "") + (R.top && R.top.found ? " + верхняя панель" : "");
    });
    kv(s2, "Режим узнали по", function () { return turboInfo().src; });
    kv(s2, "Класс режима", function () { return M.mode ? M.mode.all + " · " + M.mode.where : "не найден"; });
    kv(s2, "Пассивное золото", passiveText);
    kv(s2, "Ошибки", function () { return DIAG.count ? DIAG.count + ", последняя " + fmtAgo(wall() - DIAG.lastAt) + " назад" : "нет"; });
    liveText(s2, function () { return DIAG.last; });
    kv(s2, "Сбросов состояния", function () { return M.resets + (M.lastReset ? " (" + M.lastReset + ")" : ""); });
    bt(s2, [["Отчёт в консоль", function () { dumpDiag("вручную"); note("diag", "Отчёт записан в консоль", "Открой консоль Dota: строки начинаются с [DotaHelper]", acc(), 5); }, "ghost", "DotaHelperDiag"],
      ["Сбросить состояние матча", function () { resetMatch("вручную"); }, "danger"]]);
    para(s2, "Если мод не видит героя или режим: сделай скриншот этого блока или нажми «Отчёт в консоль», открой консоль Dota и пришли строки, которые начинаются с [DotaHelper].");
  }

  function tabTimers(a, b) {
    var list = DH_TIMER_DEFS.filter(function (d) { return d.id !== "tormentor"; });   // Торментор — во вкладке «Рошан»
    list.forEach(function (d, i) {
      var p = "timers." + d.id;
      var g = group(i % 2 ? b : a, d.label, { color: d.color, path: p + ".on" });
      kv(g, "Когда", function () { return ruleText(d); });
      kv(g, "Следующий раз", function () {
        if (M.clock === null) return "когда начнётся игра";
        var t = nextOccurrence(schedule(d).interval > 0 ? schedule(d) : { at: [schedule(d).start] }, M.clock);
        return t === null ? "больше не будет" : fmt(t);
      });
      if (d.hint) para(g, "Подсказка показывается " + d.hint + ".");
      sw(g, "Звук", p + ".sound", "Звук, когда появляется карточка и в момент события");
    });
    var g = group(list.length % 2 ? b : a, "Общее");
    para(g, "Тайминги встроены и сверены с патчем 7.42. Настраивать их не нужно. О рунах мод предупреждает за " +
      S.runeLead + " с, это значение меняется в Minify (шестерёнка у мода).");
    sw(g, "Таймеры на любых картах", "allMaps", "На кастомных картах таймеры по умолчанию выключены: там свои правила");
  }

  function tabRoshan(a, b) {
    var g = group(a, "Рошан", { color: "#ef5350", path: "roshan.on" });
    para(g, "Таймер запускается сам, когда игра сообщает о смерти Рошана. Если не сработало, нажми «Рошан убит».");
    kv(g, "Правило (7.42)", function () { return isTurbo() ? "4–5,5 мин, дальше быстрее" : "8–11 мин, дальше быстрее"; });
    kv(g, "Убит в этом матче", function () { return roshanKills ? roshanKills + " раз" : "ещё нет"; });
    kv(g, "Следующее окно", function () {
      var w = roshanWindow(roshanKills + 1);
      return minutes(w[0]) + "–" + minutes(w[1]) + " мин";
    });
    bt(g, [["Рошан убит сейчас", function () { roshanKilled(M.clock, true); }, "danger", "DotaHelperRoshanMenu"],
      ["Сбросить", roshanReset, "ghost"]]);
    para(g, "С патча 7.42 каждое следующее убийство Рошана сокращает время возрождения на минуту, но не меньше 5–8 минут.");
    var n = group(a, "Сейчас");
    kv(n, "Рошан", function () { return roshanKilledAt === null ? "не отмечен" : "убит в " + fmt(roshanKilledAt); });
    kv(n, "Окно возрождения", function () {
      return roshanKilledAt === null ? "—" : fmt(roshanKilledAt + roshanWin[0]) + " – " + fmt(roshanKilledAt + roshanWin[1]);
    });
    kv(n, "Аегис", function () { return oneshots.aegis ? "до " + fmt(oneshots.aegis.at[0]) : "—"; });

    var t = group(b, "Торментор", { color: "#7986cb", path: "timers.tormentor.on" });
    kv(t, "Первое появление", function () { return isTurbo() ? "7:30" : "15:00"; });
    kv(t, "Возрождение", function () { return "через " + minutes(tormentorRespawn()) + " мин"; });
    sw(t, "Звук", "timers.tormentor.sound", "Звук перед появлением Торментора");
    bt(t, [["Торментор убит", function () { tormentorKilled(M.clock); }, "ghost"]]);
    var m = group(b, "Режим матча");
    para(m, "В Турбо Рошан и Торментор возвращаются вдвое быстрее, а Торментор появляется в 7:30. Мод определяет режим сам: по классу HUD, а если его нет, по пассивному золоту (в Турбо его вдвое больше, видно к 1:00). Если ошибся, выбери вручную (до конца матча).");
    kv(m, "Сейчас", function () { return isTurbo() ? "Турбо" : "обычный"; });
    kv(m, "Как узнали", function () { return turboInfo().src; });
    var r = row(m, "Режим", "Авто: как определил мод. Выбор сбрасывается в следующем матче");
    cbc(r.right, [["auto", "Авто"], ["normal", "Обычный"], ["turbo", "Турбо"]],
      function () { return M.modeOverride; }, function (v) { M.modeOverride = v; }, "DHc_modeOverride", 130);
    hintCur = "";
  }

  function tabWorld(a, b) {
    var g = group(a, "Полоски над героями", { path: "world.on" });
    para(g, "Над героем появляется полоска с оставшимся временем: телепорт, Eul, BKB и другие эффекты. Она двигается вместе с героем.");
    para(g, "Мод показывает только то, что ты и так видишь: эффекты видимых героев. Враги в тумане не показываются.");
    para(g, "Важно: таймеры эффектов работают, только где игра даёт моду данные юнитов (кастомки, лобби с читами). В обычном матче и Турбо игра их не отдаёт, и полосок ТП/BKB не будет. Там мод может только подписать число HP над полосками игры, если они нарисованы панелями.");
    sw(g, "Враги", "world.enemies", "Полоски над видимыми врагами");
    sw(g, "Союзники", "world.allies", "Полоски над союзниками: видно, кто телепортируется");
    sw(g, "Свой герой", "world.self", "Над своим героем. Обычно не нужно: игра сама показывает это у панели способностей");
    sl(g, "Размер", "world.size", 60, 160, 5, pct, "Масштаб полосок");
    var t = group(b, "Что показывать");
    sw(t, "Телепорт", "world.tp", "Свиток ТП и Boots of Travel: сколько осталось до телепорта");
    sw(t, "Предметы", "world.items", "Eul, Wind Waker, BKB, Aeon Disk, Ghost, Eblade, Hex, Lotus Orb, Blade Mail, Satanic, Glimmer, Nullifier, Orchid, Smoke");
    sw(t, "Руны", "world.runes", "Двойной урон, скорость, невидимость, волшебство, регенерация, щит");
    sw(t, "Число HP над полосками", "world.hpNum", "Обычный матч: число здоровья над полосками игры (если игра рисует их панелями)");
    var eu = group(b, "Eul и телепорт");
    sw(eu, "Таймер Eul на смерче", "world.eulBig", "Eul и Wind Waker: крупный таймер посередине самого смерча, не дёргается вместе с крутящимся героем. Выключено — обычная полоска над героем");
    sw(eu, "Куда ты телепортируешься", "world.tpDest", "Твой ТП: на миникарте и на земле в точке телепорта — кольцо и секунды до телепорта");
    para(eu, "Место ТП мод запоминает по твоему клику (на карте или на земле), а при быстром применении — по курсору. Работает и в обычном матче.");
    para(eu, "Куда телепортируется враг, игра моду не сообщает ни в каком режиме: место вражеского ТП знает только сама игра и показывает его своим значком на миникарте и свечением на земле. Таймер ТП врага мод показывает над самим врагом, где игра даёт данные юнитов.");
    var n = group(b, "Сейчас");
    kv(n, "Твой ТП", function () { return TPD.active ? (TPD.dest ? TPD.rem.toFixed(1) + " с, место: " + TPD.how + " (" + (TPD.dest[3] || "") + ")" : "идёт, место не известно") : "нет"; });
    kv(n, "Данные юнитов", function () { return M.entMode ? "есть (таймеры эффектов работают)" : "игра не даёт (обычный матч)"; });
    kv(n, "Полосок на экране", function () { return String(WB.shown); });
    kv(n, "Эффектов найдено", function () { return String(WB.list.length); });
    kv(n, "Полоски игры", function () { return HB.root ? "найдены, видно " + HB.bars.length + ", с числом HP " + HBN.shown : "не найдены"; });
  }

  function tabEnemies(a, b) {
    var m = group(a, "Окно «Враги»", { path: "enemies.list", hint: "Показывать окно со списком врагов. Его можно скрыть и крестиком в заголовке окна" });
    para(m, "Враги с уровнем и таймером возрождения. Если ты видел врага и он ушёл в туман, рядом время и место. Выключатель справа убирает окно с экрана.");
    cb(m, "Кого показывать", "enemies.listMode", [["all", "Всех врагов"], ["missing", "Мёртвых и пропавших"]], "Все пятеро или только мёртвые и ушедшие в туман");
    var g = group(a, "Последнее место", { path: "enemies.lastSeen" });
    para(g, "Когда враг уходит в туман, на миникарте остаётся его серая иконка и секундомер. Это только то, что ты уже видел.");
    para(g, "В обычном матче игра не говорит моду, видно ли врага, и не даёт координаты героев (это могут только читы, которые лезут в память игры). Мод узнаёт это только из того, что игра показывает тебе на экране:");
    para(g, "• Зажми Alt. Игра показывает по краю экрана значки героев, которых видно (настройка Dota «поиск героев»). Пока Alt зажат, мод видит, кто из врагов на виду и примерно где, и замечает, когда значок пропал — враг ушёл в туман. Тогда на миникарте остаётся его иконка.");
    para(g, "• Полоски здоровья над героями — только если игра рисует их панелями. Обычно она рисует их сама, и мод их не видит (это видно в «Главная → Проверка API»).");
    sw(g, "Секундомер под иконкой", "enemies.counter", "Сколько секунд назад видели врага");
    sl(g, "Убирать иконку через", "enemies.forget", 30, 900, 30, fmt, "После этого место уже неактуально");
    sl(g, "Размер иконки", "enemies.iconSize", 14, 48, 2, px, "Размер иконки героя на миникарте");
    sl(g, "Непрозрачность", "enemies.opacity", 20, 100, 5, pct, "Насколько заметна иконка");
    var ev = group(a, "События");
    para(ev, "Работает в любом матче: мод смотрит, кто мёртв (это видно в верхней панели) и какой у кого уровень.");
    sw(ev, "Перевес в людях", "enemies.advantage", "Карточка, когда мёртвых врагов на 2 больше, чем наших, или наоборот: «Перевес: 5 на 3»");
    sw(ev, "Враг взял 6 уровень", "enemies.lvl6", "У врага появилась ульта");
    sw(ev, "Враг возродился", "enemies.respawnNote", "Карточка, когда мёртвый враг вернулся в игру");
    var l = group(a, "Нет на карте", { path: "enemies.mia" });
    para(l, "Карточка, если враг пропал с линии.");
    sl(l, "Через сколько секунд", "enemies.miaSec", 3, 60, 1, sec, "Сколько секунд врага не видно, прежде чем показать карточку");

    var lt = group(b, "Добей: мало HP", { path: "enemies.lethal", color: "#ff5252", hint: "Метка «ДОБЕЙ» над врагом с малым здоровьем" });
    para(lt, "Над видимым врагом с малым здоровьем появляется красная метка «ДОБЕЙ» и его HP. Мод берёт HP с полоски над врагом — то же, что ты видишь сам.");
    sl(lt, "Порог, % HP", "enemies.lethalPct", 5, 60, 5, pct, "Метка, когда у врага столько процентов здоровья или меньше");
    sl(lt, "Или меньше, HP", "enemies.lethalHp", 0, 1000, 50, function (v) { return v ? String(v) : "выкл"; },
      "Метка, когда здоровья меньше этого числа (если игра показывает точное HP). 0 — только по процентам");
    sw(lt, "Карточка «Добей»", "enemies.lethalNote", "Ещё и короткое оповещение с именем врага (не чаще раза в 20 с на врага)");
    kv(lt, "Сейчас помечено", function () { return String(LET.shown); });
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
    sw(d, "Рамки вокруг полосок", "enemies.debugBars", "Обычный матч: рамка вокруг каждой полоски здоровья, которую видит мод, и чья она. Красная — враг узнан, жёлтая — враг не узнан, голубая — союзник, зелёная — ты");
    para(d, "Если враг ушёл в туман при зажатом Alt, а иконки на миникарте нет: сделай скриншот «Главная → Проверка API», держа Alt, когда сбоку экрана есть значок врага.");
    kv(d, "Источник", function () { return M.entMode ? "Entities" : "список игроков, полоски на экране и значки при Alt"; });
    kv(d, "Отслеживается", function () {
      var n = 0, seen = 0, dead = 0;
      for (var x in E) { n++; if (E[x].seen) seen++; if (E[x].dead) dead++; }
      return n + " · видно " + seen + " · мертвы " + dead;
    });
  }

  function tabHero(a, b) {
    var g = group(a, "Способности и предметы");
    para(g, "В обычном матче мод читает их с нижней панели HUD, когда там выбран твой герой.");
    sw(g, "Ульта готова", "hero.ult", "Карточка, когда ультимейт откатился");
    sw(g, "Предмет откатился", "hero.items", "BKB, Refresher и другие предметы с долгим откатом");
    sl(g, "Откат от", "hero.itemMinCd", 5, 180, 5, sec, "Сообщать только о предметах с таким откатом и дольше");
    sw(g, "Мидас простаивает", "hero.midas", "Напоминание, если Мидас готов дольше 20 секунд");
    var r = group(a, "Напоминания");
    sw(r, "Нет телепорта", "hero.tp", "Напоминать купить ТП, начиная с 1:30");
    sl(r, "Напоминать раз в", "hero.tpEvery", 15, 600, 15, sec, "Как часто повторять напоминание о ТП");
    sw(r, "Очко навыка не вложено", "hero.skillPoints", "Если свободное очко висит дольше 12 секунд");
    sw(r, "Карточка при смерти", "hero.death", "Время возрождения и есть ли байбек");
    var z = group(b, "Звуки");
    para(z, "Звук при твоём убийстве, смерти и возрождении. В каждом списке все звуки; «Свой:» — твои звуки из мода, их громкость — громкость звуков игры. Кнопки внизу проигрывают выбранный звук. Общий выключатель звуков — во вкладке «Оповещения».");
    sndCb(z, "Убийство", "hero.killSound", "Звук, когда ты убил героя. Выбранный звук сразу проигрывается");
    sndCb(z, "Смерть", "hero.deathSound", "Звук, когда ты погиб");
    sndCb(z, "Возрождение", "hero.respawnSound", "Звук, когда ты снова в игре (и после байбека)");
    sw(z, "Карточка «Ты возродился»", "hero.respawnNote", "Короткое оповещение при возрождении");
    bt(z, [["Убийство", function () { playChoice(S.hero.killSound, true); }, "ghost", "DotaHelperSndKill"],
      ["Смерть", function () { playChoice(S.hero.deathSound, true); }, "ghost", "DotaHelperSndDeath"],
      ["Возрождение", function () { playChoice(S.hero.respawnSound, true); }, "ghost", "DotaHelperSndRespawn"]]);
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
    sl(t, "Непрозрачность окон", "ui.winOpacity", 40, 100, 2, pct, "Фон окон таймеров, врагов и водяного знака");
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
    var m = group(b, "Окно «Враги»");
    para(m, "Включается и настраивается во вкладке «Враги».");
    sl(m, "Размер", "ui.size.missing", 60, 150, 5, pct, "Масштаб окна врагов");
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
    sl(e, "Яркость вспышек", "fx.flashPower", 0, 100, 5, function (v) { return v ? v + "%" : "выкл"; },
      "Насколько ярко вспыхивают края экрана: руны, убийства, смерть, уровень, малое HP. 0 — без вспышек");
    sw(e, "Вспышка по краям", "fx.edgeFlash", "Цветная вспышка в момент спавна руны и события");
    sw(e, "Отсчёт 3-2-1 перед руной", "fx.bigCountdown", "Большие цифры по центру экрана");
    sw(e, "Убийство", "fx.killFx", "Золотая вспышка и серии ДВОЙНОЕ, ТРОЙНОЕ…");
    sw(e, "Смерть", "fx.deathFx", "Серая вспышка, когда ты погиб");
    sw(e, "Новый уровень", "fx.levelFx", "Голубая вспышка и надпись УРОВЕНЬ");
    var t = group(b, "Проверить");
    bt(t, [["Вспышка", function () { flash(acc(), 0.9, 1); }, "ghost", "DotaHelperFlashTest"],
      ["Отсчёт", function () { centerFx("3", "#f5c542", 0.9, 120, "руны богатства"); }, "ghost"],
      ["Убийство", function () { onKill(1); }, "ghost"],
      ["Смерть", function () { playChoice(S.hero.deathSound, true); flash("#607d8b", 1.4, 0.9); }, "ghost"],
      ["Возрождение", function () { playChoice(S.hero.respawnSound, true); flash("#69f0ae", 0.9, 0.6); }, "ghost"],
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

  function tabAccept(a, b) {
    var g = group(a, "Авто-принятие", { path: "accept.on" });
    para(g, "Когда игра найдена, мод сам нажмёт «Принять» через заданное время. В окне поиска будет отсчёт и кнопка «Отмена».");
    sl(g, "Задержка", "accept.delay", 0, 30, 1, function (v) { return v ? v + " с" : "сразу"; }, "Сколько секунд ждать перед нажатием");
    var w = group(b, "Важно");
    para(w, "Если ты отошёл от компьютера, а матч принят, за неявку дадут штраф.");
    para(w, "Значение по умолчанию задаётся в Minify: шестерёнка у мода Dota Helper HUD, потом «Пропатчить». Изменённое здесь сохраняется вместе с остальными настройками.");
    para(w, "Если в Minify включён ещё и мод Auto Accept Match, выключи один из двух.");
  }

  // ---------------- обновления ----------------
  // Только по кнопке: мод сам в сеть не ходит. $.AsyncWebRequest есть в API Panorama Dota,
  // но работает ли он вне кастомок, неизвестно, поэтому любой исход показываем в меню.
  var UPD = { state: "idle", remote: "", err: "", gen: 0 };

  function verCmp(a, b) {
    var x = String(a).split("."), y = String(b).split(".");
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  function verOf(r) {
    var t = r;
    if (t && typeof t === "object") t = t.responseText !== undefined ? t.responseText : t.version;
    var m = /(\d+\.\d+(?:\.\d+)?)/.exec(String(t || ""));
    return m ? m[1] : "";
  }

  function checkUpdate() {
    if (UPD.state === "checking") return;
    var gen = ++UPD.gen;
    UPD.err = "";
    if (typeof $.AsyncWebRequest !== "function") { UPD.state = "noapi"; return; }
    UPD.state = "checking";
    var done = function (st, v, err) {
      if (gen !== UPD.gen || UPD.state !== "checking") return;
      UPD.state = st; UPD.remote = v || ""; UPD.err = err || "";
      if (st === "new") note("update", "Есть обновление v" + UPD.remote,
        "Закрой Dota и запусти «Обновить мод.bat» в папке мода", "#7ee787", 8);
    };
    try {
      $.AsyncWebRequest(DH_UPDATE_URL + "?t=" + Date.now(), {
        type: "GET", timeout: 10000,
        success: function (r) {
          var v = verOf(r);
          if (!v) done("error", "", "пустой ответ");
          else done(verCmp(v, DH_VERSION) > 0 ? "new" : "same", v);
        },
        error: function (e) { done("error", "", e && e.status ? "код " + e.status : "нет связи"); }
      });
    } catch (e) { done("error", "", String(e)); }
    $.Schedule(12, function () { done("error", "", "нет ответа"); });
  }

  function updateText() {
    switch (UPD.state) {
      case "checking": return "проверяю…";
      case "new": return "есть v" + UPD.remote;
      case "same": return verCmp(UPD.remote, DH_VERSION) < 0 ? "у тебя новее (там v" + UPD.remote + ")" : "у тебя последняя";
      case "noapi": return "из игры проверить нельзя";
      case "error": return "не удалось: " + UPD.err;
      default: return "не проверяли";
    }
  }

  // поле с кодом настроек: его можно выделить и скопировать (Ctrl+A, Ctrl+C)
  function codeEntry(g) {
    var te = mk("TextEntry", g, "DotaHelperCode", { width: "100%", height: "34px", fontSize: "12px", color: T.text,
      backgroundColor: T.card2, border: "1px solid " + T.line2, borderRadius: "6px", padding: "8px 8px 0px 8px", marginTop: "6px" });
    te.hittest = true;
    safe(function () { te.SetMaxChars(8000); });
    var f = function () { var c = currentCode(); if (te.text !== c) te.text = c; };
    f();
    menu.live.push(f);
    return te;
  }
  // Буфер обмена: в Panorama Dota есть событие CopyStringToClipboard, но сработает ли оно из HUD,
  // не проверено. Поэтому код ещё и выделяется в поле (останется нажать Ctrl+C) и пишется в консоль.
  function copyCode(te) {
    var c = currentCode();
    if (te && te.IsValid()) {
      te.text = c;
      safe(function () { te.SetFocus(); });
      safe(function () { te.SelectAll(); });
    }
    safe(function () { $.DispatchEvent("CopyStringToClipboard", c); });
    shared.codeHinted = true;
    $.Msg("[DotaHelper] код настроек: " + c);
    note("code", "Код настроек скопирован", "Если не вставляется, он выделен в поле: нажми Ctrl+C. Дальше Minify → Настройки → «Код настроек»", acc(), 7);
  }

  function tabConfig(a, b) {
    var g = group(a, "Как открыть меню");
    cb(g, "Клавиша", "menuKey", KEYS, "Клавиша, которая открывает и закрывает это меню", 140);
    sw(g, "Ctrl + Alt (зажать)", "menuChord", "Зажми Ctrl и Alt на полсекунды, и меню откроется. Запасной способ, если клавиша не ловится");
    kv(g, "Сработало", function () { var s = getShared(); return s.keyHow || "ещё ни разу"; });
    kv(g, "Ловля клавиши", function () {
      return (hotkey.global ? "глобально" : "") + (hotkey.global && hotkey.panel ? " + " : "") + (hotkey.panel ? "панель" : "") ||
        "не удалось";
    });
    para(g, "Если клавиша не срабатывает, выбери другую или открывай меню кнопкой «Меню» на экране (включается в «Интерфейс») и через Ctrl+Alt. Ещё можно один раз ввести в консоли Dota команду ниже: привязка сохранится.");
    kv(g, "Команда", function () { return "bind \"" + S.menuKey + "\" \"" + CMD + "\""; });
    var st = group(a, "Сохранить навсегда");
    kv(st, "Сейчас", storeText);
    kv(st, "Код в Minify", codeText);
    para(st, "Dota не даёт модам записывать файлы, поэтому после перезапуска игры изменения из меню пропадают. Навсегда они сохраняются кодом настроек в Minify:");
    para(st, "1. Нажми «Скопировать код». Если не скопировалось само, код уже выделен в поле ниже: нажми Ctrl+C.");
    para(st, "2. Закрой Dota. В Minify открой «Настройки», найди раздел Dota Helper HUD, вставь код в поле «Код настроек» (Ctrl+V) и кликни мимо поля.");
    para(st, "3. Нажми «Пропатчить». После запуска Dota настройки будут на месте.");
    var te = codeEntry(st);
    bt(st, [["Скопировать код", function () { copyCode(te); }, "accent", "DotaHelperCopyCode"]]);
    para(st, "Код — это только отличия от стандартных настроек. Пока Dota открыта, мод помнит изменения и без кода.");
    var u = group(b, "Обновление");
    kv(u, "Версия", function () { return DH_VERSION; });
    kv(u, "На GitHub", updateText);
    bt(u, [["Проверить обновления", checkUpdate, "ghost", "DotaHelperCheckUpdate"]]);
    para(u, "Обновить мод: закрой Dota и запусти «Обновить мод.bat» в папке мода (Minify\\mods\\Dota Helper HUD). Он скачает новую версию, сохранит копию старой и откроет Minify: останется нажать «Пропатчить». Настройки не сбросятся.");
    var i = group(b, "О моде");
    kv(i, "Настройки из Minify", function () { return minifyLoaded ? "загружены" : "не найдены"; });
    para(i, "Мод только показывает подсказки: ничего не нажимает за тебя (кроме «Принять» в окне поиска, если включено) и не отдаёт приказы. Про врагов знает только то, что ты уже видел.");
    para(i, "Valve официально не поддерживает моды интерфейса. За VPK-моды банов не было, но гарантий нет.");
    var r = group(b, "Сброс");
    para(r, "Вернуть все настройки к значениям после установки (с учётом настроек Minify). Если в Minify вставлен код настроек, после перезапуска Dota снова применится он: очисти поле «Код настроек».");
    bt(r, [["Сбросить все настройки", function () { S = loadDefaultsOnly(); changed(); }, "danger", "DotaHelperResetAll", true]]);
  }

  var TABF = { home: tabHome, timers: tabTimers, roshan: tabRoshan, world: tabWorld, enemies: tabEnemies, hero: tabHero,
    interface: tabInterface, alerts: tabAlerts, cursor: tabCursor, accept: tabAccept, config: tabConfig };

  function loadDefaultsOnly() { var s = clone(DH_DEFAULTS); applyMinify(s, readMinify()); return s; }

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
    // команду регистрирует каждый экземпляр (команда умирает вместе с контекстом, который её
    // создал); обработчик всё равно открывает меню текущего владельца через общий объект
    if (!hotkey.cmd) {
      hotkey.cmd = true;
      try { Game.AddCommand(CMD, keyHandler(null, "консоль"), "Dota Helper: открыть или закрыть меню", 0); }
      catch (e) { logErr("AddCommand", e); }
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
  // Скрипт всегда подключён к магазину (dota_hud_shop.xml). С галочкой Minify dh_hud_host
  // он подключается ещё и к самому HUD (hud_reborn.xml): по умолчанию она выключена, потому что
  // в этом файле есть ссылки на видео игры, и компилятор, который скачивает Minify, их не находит
  // (ошибка «File does not exist panorama/videos/healthbar_deaths/...»). Если подключены
  // оба, работает один экземпляр: владелец пишет на панель HUD свой номер и раз в 0.1 с отметку
  // времени. HUD вытесняет магазин; магазин берёт работу, только если владелец молчит больше
  // 2 секунд (например, его панель удалили вместе с контекстом).
  var HOST = isHudPanel(ctx) ? "hud" : "shop";
  var PRIO = HOST === "hud" ? 2 : 1;
  var TOKEN = HOST + "_" + Math.floor(Math.random() * 1e9).toString(36);
  var owning = false, gen = 0, rebuiltAt = -99;
  var geoAt = -1, mmAt = -1, worldAt = -1;

  // запись о владельце лежит в атрибутах панели HUD: у нового матча новый HUD и чистая запись.
  // Если атрибутов нет, запасной путь — общий объект интерфейса.
  function attrsOk() {
    return !!hud && safe(function () { return typeof hud.GetAttributeString === "function" && typeof hud.SetAttributeString === "function"; }, false);
  }
  function reg() {
    if (attrsOk()) {
      return {
        tok: safe(function () { return hud.GetAttributeString("dh_owner", ""); }, "") || "",
        prio: parseFloat(safe(function () { return hud.GetAttributeString("dh_prio", "0"); }, "0")) || 0,
        beat: parseFloat(safe(function () { return hud.GetAttributeString("dh_beat", "0"); }, "0")) || 0
      };
    }
    var o = shared.owner;
    return o ? { tok: o.tok, prio: o.prio, beat: o.beat } : { tok: "", prio: 0, beat: 0 };
  }
  function setReg(tok, prio) {
    var t = String(Date.now());
    safe(function () { hud.SetAttributeString("dh_owner", tok); hud.SetAttributeString("dh_prio", String(prio)); hud.SetAttributeString("dh_beat", t); });
    shared.owner = { tok: tok, prio: prio, beat: Date.now() };
  }
  function beat() {
    safe(function () { hud.SetAttributeString("dh_beat", String(Date.now())); });
    if (shared.owner && shared.owner.tok === TOKEN) shared.owner.beat = Date.now();
  }
  function canOwn() {
    var r = reg();
    if (!r.tok || r.tok === TOKEN) return true;
    if (Date.now() - r.beat > 2000) return true;       // владелец замолчал
    return PRIO > r.prio;                              // основной вытесняет запасного
  }
  function stillOwner() { var r = reg(); return !r.tok || r.tok === TOKEN; }

  function alive() { return ctx.IsValid() && root && root.IsValid(); }

  function stop() {
    flushSave(true);
    if (stillOwner()) {          // освобождаем место сразу, не дожидаясь 2 секунд тишины
      safe(function () { hud.SetAttributeString("dh_owner", ""); });
      if (shared.owner && shared.owner.tok === TOKEN) shared.owner = null;
    }
    if (root && root.IsValid()) root.DeleteAsync(0);
    root = null;
    if (menu.open) menu.open = false;
    subs.forEach(function (h) { try { GameEvents.Unsubscribe(h); } catch (e) { /* уже нет */ } });
    subs = [];
  }

  function part(name, fn) {
    try { fn(); } catch (e) { DIAG.last = name + ": " + e; DIAG.lastAt = wall(); DIAG.count++; logErr(name, e); }
  }

  function step() {
    DIAG.ticks++;
    var now = wall();
    part("матч", updateMatch);
    var clock = M.clock;
    part("геометрия", function () { if (now - geoAt > 0.5) { geoAt = now; updateGeometry(); placeAll(); if (menu.open) placeMenu(); } });
    part("миникарта", function () { if (now - mmAt > 0.5) { mmAt = now; placeMinimap(); detectBounds(); } });
    part("таймеры", function () { if (clock !== null) tickTimers(clock); else prevClock = null; });
    part("игроки", function () { rosterStep(clock); });
    part("экран", function () { cameraStep(); if (clock !== null) readBars(); else HB.bars = []; });
    part("герой", function () { if (clock !== null && !M.spectator) checkHero(clock); else H.lowHp = 0; });
    part("враги", function () {
      // в кастомках враги видны через Entities, в обычном матче — по списку игроков и полоскам на экране
      var ent = myHero() > 0;
      if (ent !== M.entMode) { M.entMode = ent; clearEnemies(); }
      if (clock === null || M.spectator || !(S.enemies.lastSeen || S.enemies.list || S.enemies.mia || S.world.on)) return;
      if (ent) trackEnemies(clock); else trackEnemiesHud(clock);
    });
    part("полоски", function () { scanWorld(clock); });
    part("карточки", function () { updateCards(clock); });
    part("окна", function () { updateWindows(clock); });
    part("миникарта", function () { updateMarkers(clock); });
    if (menu.open) menu.live.concat(menu.always).forEach(function (f) { part("меню", f); });
    part("сохранение", function () { flushSave(false); });
  }

  function loop(g) {
    if (g !== gen || !owning) return;
    if (!ctx.IsValid()) { owning = false; stop(); return; }
    if (!stillOwner()) { yieldOwner(); return; }
    beat();
    if (!root || !root.IsValid()) {               // нашу панель удалили, а мы всё ещё владелец
      if (wall() - rebuiltAt < 1) { $.Schedule(0.1, function () { loop(g); }); return; }
      rebuiltAt = wall();
      build();
    }
    step();
    $.Schedule(0.1, function () { loop(g); });
  }

  function fxLoop(g) {
    if (g !== gen || !owning || !alive()) return;
    try { fxStep(); } catch (e) { logErr("эффекты", e); }
    $.Schedule(0.016, function () { fxLoop(g); });
  }

  function subscribe(name, fn) {
    try { subs.push(GameEvents.Subscribe(name, function (ev) { if (owning) { try { fn(ev); } catch (e) { logErr(name, e); } } })); }
    catch (e) { logErr("Subscribe " + name, e); }
  }

  function start() {
    gen++;
    var g = gen;
    S = loadSettings();
    build();
    registerHotkey();
    subscribe("dota_roshan_kill", function () { roshanKilled(M.clock, false); });
    subscribe("dota_miniboss_kill", function () { tormentorKilled(M.clock); });
    updateGeometry();
    $.Msg("[DotaHelper] загружен v" + DH_VERSION + " · " + (HOST === "hud" ? "главный HUD" : "магазин") +
      " · клавиша " + keyName(S.menuKey) + ": " + (hotkey.global ? "глобально" : (hotkey.panel ? "панель" : "нет")) +
      " · команда " + CMD + ": " + (hotkey.cmd ? "да" : "нет") + " · Ctrl+Alt: " + (S.menuChord ? "да" : "нет") +
      " · Minify: " + (minifyLoaded ? "да" : "нет") + " · настройки: " + (store.from || "по умолчанию"));
    loop(g);
    fxLoop(g);
  }

  function claim() {
    setReg(TOKEN, PRIO);
    owning = true;
    start();
  }

  function yieldOwner() {
    owning = false;
    gen++;
    stop();
    $.Msg("[DotaHelper] работу взял другой экземпляр, этот (" + (HOST === "hud" ? "HUD" : "магазин") + ") ждёт в запасе");
    $.Schedule(0.5, boot);
  }

  function boot() {
    if (owning || !ctx.IsValid()) return;
    hud = findHud();
    if (canOwn()) claim();
    else $.Schedule(0.5, boot);
  }

  return {
    start: boot,
    // для тестов
    _occurrencesBetween: occurrencesBetween, _nextOccurrence: nextOccurrence, _fmt: fmt, _fmtAgo: fmtAgo,
    _zoneOf: zoneOf, _inSafelane: inSafelane, _mapKindOf: mapKindOf, _hsl: hsl,
    _cards: function () { return cards; }, _oneshots: function () { return oneshots; },
    _roshanKilled: roshanKilled, _settings: function () { return S; }, _enemies: function () { return E; },
    _match: function () { return M; }, _menu: function () { return menu; }, _fx: function () { return FX; },
    _toggleMenu: toggleMenu, _bounds: function () { return MAPB; }, _minimap: function () { return mm; },
    _hotkey: function () { return hotkey; }, _edit: function () { return edit; }, _drag: function () { return drag; },
    _el: function () { return L.el; }, _applyPreset: applyPreset, _rootSize: rootSize, _shared: function () { return shared; },
    _owning: function () { return owning; }, _host: HOST, _turbo: turboInfo, _world: function () { return WB; },
    _roshanWindow: roshanWindow, _store: function () { return store; }, _diag: function () { return DIAG; },
    _flush: function () { flushSave(true); }, _upd: function () { return UPD; },
    _encodeCode: encodeCode, _decodeCode: decodeCode, _currentCode: function () { return currentCode(); },
    _code: function () { return code; }, _codeSynced: function () { return codeSynced(); }, _storeText: function () { return storeText(); },
    _passive: function () { return PG; }, _heroSrc: function () { return heroSrc; }, _lpSrc: function () { return lpSrc; },
    _myHero: function () { heroCache.tick = -1; return myHero(); }, _dumpDiag: dumpDiag, _modeText: function () { return modeText(); },
    _roster: function () { return R; }, _hb: function () { return HB; }, _af: function () { return AF; }, _hero: function () { return H; },
    _probe: function () { return probe().concat(screenProbe()); }, _enemyRows: function () { return enemyRows(M.clock); },
    _hpNums: function () { return HBN; }, _onKill: onKill, _myPos: function () { return myPos(); },
    _lethal: function () { return LET; }, _tpd: function () { return TPD; },
    _dbg: function () { return DBG; }, _wb: function () { return WB; }
  };
})();

DH.start();
