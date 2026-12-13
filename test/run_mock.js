// Прогон мода на заглушках Panorama API (Node.js): HUD-скрипт и скрипт авто-принятия.
// Проверяет логику и отсутствие ошибок. Как это выглядит в игре, не проверяет.
//   node ingame-mod/test/run_mock.js
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const SCRIPTS = path.join(__dirname, "..", "Dota Helper HUD", "files_uncompiled", "panorama", "scripts");
const HUD_SRC = fs.readFileSync(path.join(SCRIPTS, "dota_helper.js"), "utf8");
const ACCEPT_SRC = fs.readFileSync(path.join(SCRIPTS, "popups", "dota_helper_accept.js"), "utf8");

// ---------------- общий мир ----------------
let wallNow = 1000;
const scheduled = [];
const msgs = [];
const sounds = [];
const dispatched = [];
const sharedUI = {};                    // GameUI.CustomUIConfig(): общий для всех контекстов
let allPanels = [];

class Panel {
  constructor(type, parent, id) {
    this.type = type; this.id = id || ""; this.children = []; this.parent = parent || null;
    this.style = {}; this.valid = true; this.text = ""; this.events = {};
    this.hittest = true; this.hittestchildren = true;
    this.actualuiscale_x = 1.5; this.actualuiscale_y = 1.5;
    this.pos = { x: 0, y: 0 }; this.w = 0; this.h = 0;
    this.paneltype = type; this.classes = new Set(); this.attrs = {};
    if (parent) parent.children.push(this);
    allPanels.push(this);
  }
  get actuallayoutwidth() { return this.w; }
  get actuallayoutheight() { return this.h; }
  IsValid() { return this.valid; }
  GetParent() { return this.parent; }
  DeleteAsync() { const kill = p => { p.valid = false; p.children.forEach(kill); }; kill(this); }
  RemoveAndDeleteChildren() { this.children.forEach(c => c.DeleteAsync()); this.children = []; }
  Children() { return this.children.filter(c => c.valid); }
  FindChildTraverse(id) {
    for (const c of this.children) { if (c.valid && c.id === id) return c; const f = c.FindChildTraverse(id); if (f) return f; }
    return null;
  }
  SetPanelEvent(ev, fn) { this.events[ev] = fn; }
  SetImage(p) { this.image = p; }
  SetScaling() {}
  GetPositionWithinWindow() { return this.pos; }
  BHasClass(c) { return this.classes.has(c); }
  SetFocus() { this.focused = true; }
  SelectAll() { this.selectedAll = true; }
  SetMaxChars(n) { this.maxChars = n; }
  GetAttributeString(k, d) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : d; }
  FindChildrenWithClassTraverse(c) {
    const out = [];
    const walk = (p) => p.children.forEach(ch => { if (!ch.valid) return; if (ch.classes.has(c)) out.push(ch); walk(ch); });
    walk(this);
    return out;
  }
  SetAttributeString(k, v) { this.attrs[k] = String(v); }
  // MoviePanel: свои звуки мода проигрываются как видео
  SetMovie(u) { this.movie = u; }
  SetRepeat(r) { this.repeat = r; }
  SetPlaybackVolume(v) { this.volume = v; }
  Play() { if (this.type === "MoviePanel") moviesPlayed.push({ url: this.movie, src: this.attrs.src, volume: this.volume, panel: this }); }
}
const moviesPlayed = [];

function runDue() {
  const due = scheduled.filter(s => s.due <= wallNow + 1e-9);
  for (const s of due) { scheduled.splice(scheduled.indexOf(s), 1); s.fn(); }
}

function dollar(ctxPanel) {
  return {
    GetContextPanel: () => ctxPanel,
    CreatePanel: (t, p, id, props) => { const x = new Panel(t, p, id); if (props) Object.assign(x.attrs, props); return x; },
    Schedule: (d, fn) => { scheduled.push({ due: wallNow + d, fn }); return scheduled.length; },
    Msg: (m) => msgs.push(String(m)),
    Localize: (s) => ({ "#npc_dota_hero_axe": "Axe", "#npc_dota_hero_lina": "Lina",
      "#DOTA_Tooltip_ability_item_black_king_bar": "Black King Bar" })[s] || s,
    BImageFileExists: () => true,
    DispatchEvent: (name, arg) => { dispatched.push(name); if (name === "CopyStringToClipboard") clipboard = arg; },
    RegisterKeyBind: (p, key, fn) => panoramaKeys.push({ p, key, fn }),
    get persistentStorage() { return pstoreOn ? pstore : undefined; },
    get AsyncWebRequest() { return webMode ? webRequest : undefined; },
  };
}
// $.AsyncWebRequest: есть ли он в HUD Dota, неизвестно, поэтому проверяем и без него
let webMode = null;
const webCalls = [];
function webRequest(url, o) {
  webCalls.push(url);
  if (webMode === "throw") throw new Error("запрещено");
  const later = (fn) => scheduled.push({ due: wallNow + 0.3, fn });
  if (webMode === "new") later(() => o.success("3.9.0\n", "success", "OK"));
  if (webMode === "same") later(() => o.success({ responseText: webSame, status: 200 }, "success", "OK"));
  if (webMode === "404") later(() => o.error({ status: 404, statusText: "Not Found", responseText: "" }, "error", "Not Found"));
}
let webSame = "";
// $.persistentStorage: в Dota может не быть, поэтому проверяем оба случая
let pstoreOn = true;
const pstore = { data: {}, writes: 0, getItem(k) { return this.data[k] === undefined ? null : this.data[k]; },
  setItem(k, v) { this.data[k] = String(v); this.writes++; } };

// ---------------- игровой мир ----------------
let clock = -20, gameState = 8, paused = false, dayTime = true;
let localTeam = 2;
const cursor = [-1, -1];
const mouse = [false, false];
const mods = { ctrl: false, alt: false };
const panoramaKeys = [];
const me = { kills: 0, deaths: 0, level: 1, lh: 0, abilityPoints: 0, respawn: 0, buyback: true };
const respawnByPid = {};
// герои и уровни игроков (номер 0 — это мы)
const heroByPid = { 0: "npc_dota_hero_juggernaut", 1: "npc_dota_hero_lion", 2: "npc_dota_hero_crystal_maiden", 3: "npc_dota_hero_sniper",
  4: "npc_dota_hero_pudge", 5: "npc_dota_hero_axe", 6: "npc_dota_hero_lina", 7: "npc_dota_hero_zuus", 8: "npc_dota_hero_tinker", 9: "npc_dota_hero_slark" };
const levelByPid = {};
// обычный матч: ульта по Game.GetPlayerUltimateStateOrTime, портрет (выбранный юнит), камера, экран -> мир
let ultState, portraitUnit = null, camPos = [0, 0, 0], screenWorld = false;
let heroListHidesDormant = false;
// "normal": Players.* знают своего игрока; "infoOnly": знает только Game.GetLocalPlayerInfo()
let apiMode = "normal";
// "normal": игра называет героя; "list": только список героев на карте (портрет — крип)
let heroApi = "normal";
// "custom": Game.* отдаёт всё, как в кастомке; "vanilla": как, похоже, в обычном матче —
// GetAllPlayerIDs пуст, GetPlayerInfo и GetLocalPlayerInfo нет, карта «start», IsValidEntity всегда false
let gameApi = "custom";
let heroListEmpty = false, entitiesBroken = false;
// заработанное золото: null — функции нет; иначе пассивное золото в секунду
let passiveRate = null, earnedBonus = 0;
let clipboard = null;
const buffs = {};                       // ent -> [{name, dur, end}]
const ents = {
  5: { unit: "npc_dota_hero_juggernaut", team: 2, x: 2500, y: -6300, alive: true, hp: 900, mp: 300, hpPct: 90, hero: true, vision: 1800, pid: 0 },
  101: { unit: "npc_dota_hero_axe", team: 3, x: 0, y: 0, alive: true, hp: 1000, mp: 300, hpPct: 100, hero: true, vision: 1800, pid: 5 },
  102: { unit: "npc_dota_hero_lina", team: 3, x: 6000, y: 6000, alive: true, hp: 700, mp: 500, hpPct: 100, hero: true, vision: 1800, pid: 6 },
  6: { unit: "npc_dota_hero_lion", team: 2, x: 2400, y: -6200, alive: true, hp: 600, mp: 400, hpPct: 100, hero: true, vision: 1800, pid: 1 },
  201: { unit: "npc_dota_creep_goodguys_melee", team: 2, x: 0, y: -6200, alive: true, hp: 550, mp: 0, creature: true, vision: 750 },
  301: { unit: "npc_dota_goodguys_tower1_bot", team: 2, x: 4900, y: -6100, alive: true, hp: 1800, mp: 0, building: true, tower: true, vision: 1900 },
  302: { unit: "npc_dota_badguys_tower1_top", team: 3, x: -4900, y: 6000, alive: true, hp: 1800, mp: 0, building: true, tower: true, vision: 1900 },
  900: { boundary: true, x: -8200, y: -7700 },
  901: { boundary: true, x: 8200, y: 7900 },
};
const heroEnt = 5;
// предметы: id -> {name, cd}
const items = { 501: { name: "item_hand_of_midas", cd: 0 }, 502: { name: "item_black_king_bar", cd: 0 }, 503: { name: "item_tpscroll", cd: 0, charges: 1 } };
const slots = { 0: 501, 1: 502, 15: 503 };
let ultReady = true;

function E(e) { return ents[e]; }
const Entities = {
  IsValidEntity: (e) => (gameApi === "vanilla" ? false : !!ents[e]),
  IsAlive: (e) => ents[e].alive,
  GetAbsOrigin: (e) => [ents[e].x, ents[e].y, 128],
  GetHealthPercent: (e) => ents[e].hpPct,
  GetHealth: (e) => ents[e].hp,
  GetMaxHealth: (e) => ents[e].maxHp || Math.round(ents[e].hp * 100 / (ents[e].hpPct || 100)),
  GetMana: (e) => ents[e].mp,
  IsEnemy: (e) => ents[e].team !== localTeam,
  IsRealHero: (e) => !!ents[e].hero,
  IsIllusion: () => false,
  IsMoving: (e) => !!ents[e].moving,
  GetUnitName: (e) => (ents[e] ? ents[e].unit : ""),
  GetPlayerOwnerID: (e) => (ents[e].pid === undefined ? -1 : ents[e].pid),
  GetCurrentVisionRange: (e) => ents[e].vision || 0,
  GetAllHeroEntities: () => (heroListEmpty ? [] : Object.keys(ents).map(Number).filter(e => ents[e].hero && !(heroListHidesDormant && ents[e].dormant))),
  GetAllBuildingEntities: () => Object.keys(ents).map(Number).filter(e => ents[e].building),
  GetAllCreatureEntities: () => Object.keys(ents).map(Number).filter(e => ents[e].creature),
  GetAllEntitiesByClassname: (c) => (c === "dota_minimap_boundary" ? [900, 901] : Object.keys(ents).map(Number).filter(e => ents[e].unit === c)),
  IsTower: (e) => !!ents[e].tower,
  IsFort: () => false,
  GetItemInSlot: (e, s) => (e === heroEnt && slots[s] !== undefined ? slots[s] : -1),
  GetAbilityPoints: () => me.abilityPoints,
  GetTeamNumber: (e) => ents[e].team,
  GetHealthBarOffset: () => 200,
  GetNumBuffs: (e) => (buffs[e] || []).length,
  GetBuff: (e, i) => i,
  GetAbility: (e, i) => { if (abilityThrows) throw new Error("тестовая ошибка"); return i === 5 ? 77 : -1; },
};
let abilityThrows = false;
const Buffs = {
  GetName: (e, b) => buffs[e][b].name,
  GetDuration: (e, b) => buffs[e][b].dur,
  GetRemainingTime: (e, b) => Math.max(0, buffs[e][b].end - wallNow),
};
// простая проекция мира на экран 2880x1620
const w2sX = (x, y, z) => (x + 8000) / 16000 * 2880;
const w2sY = (x, y, z) => (8000 - y) / 16000 * 1620 - z * 0.2;
const Abilities = {
  GetAbilityType: () => 1,
  GetLevel: () => 1,
  IsCooldownReady: (ab) => (ab === 77 ? ultReady : items[ab].cd <= 0),
  GetAbilityName: (ab) => (items[ab] ? items[ab].name : "juggernaut_omni_slash"),
  GetCooldownTimeRemaining: (ab) => (items[ab] ? items[ab].cd : 0),
};
const Items = { GetCurrentCharges: (it) => (items[it] && items[it].charges !== undefined ? items[it].charges : 1) };
const commands = {}, keybinds = [], gameSubs = {};

function makeSandbox(ctxPanel) {
  return {
    Date: { now: () => wallNow * 1000 },
    Math, String, Number, parseInt, parseFloat, isFinite, JSON, Object, Array,
    $: dollar(ctxPanel),
    Game: {
      GetState: () => gameState,
      GameStateIs: (s) => s === gameState,
      GetDOTATime: () => clock,
      IsGamePaused: () => paused,
      IsDayTime: () => dayTime,
      IsInToolsMode: () => false,
      GetMapInfo: () => (gameApi === "vanilla" ? { map_name: "maps/start.vpk", map_display_name: "start" } : { map_name: "maps/dota.vpk", map_display_name: "dota" }),
      GetAllPlayerIDs: () => (gameApi === "vanilla" ? [] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
      GetLocalPlayerID: () => (apiMode === "normal" ? 0 : -1),
      GetLocalPlayerInfo: () => (gameApi === "vanilla" ? undefined : { player_id: 0, player_team_id: localTeam, player_selected_hero_entity_index: heroApi === "normal" ? heroEnt : -1, player_is_local: true }),
      WorldToScreenX: w2sX,
      WorldToScreenY: w2sY,
      GetPlayerInfo: (pid) => (gameApi === "vanilla" ? undefined : { player_team_id: pid < 5 ? 2 : 3, player_steamid: pid === 0 ? "76561190000000000" : "0" }),
      GetScreenHeight: () => 1620,
      GetPlayerUltimateStateOrTime: () => ultState,
      GetScreenWidth: () => 2880,
      EmitSound: (n) => { sounds.push(n); return 1; },
      AddCommand: (name, fn) => { commands[name] = fn; },
      CreateCustomKeyBind: (k, c) => keybinds.push([k, c]),
    },
    GameUI: {
      CustomUIConfig: () => sharedUI,
      GetCursorPosition: () => cursor.slice(),
      IsMouseDown: (b) => mouse[b],
      IsControlDown: () => mods.ctrl,
      IsAltDown: () => mods.alt,
      GetCameraLookAtPosition: () => camPos.slice(),
      // обратная к w2sX/w2sY проекция на землю (z = 0)
      GetScreenWorldPosition: (xy) => (screenWorld ? [xy[0] / 2880 * 16000 - 8000, 8000 - xy[1] / 1620 * 16000, 0] : null),
    },
    Players: {
      GetLocalPlayer: () => (apiMode === "normal" ? 0 : -1),
      // у чужих героев свои номера: 3000 + номер игрока
      GetPlayerHeroEntityIndex: (pid) => (apiMode === "normal" && heroApi === "normal" ? (pid > 0 ? 3000 + pid : heroEnt) : -1),
      GetLocalPlayerPortraitUnit: () => (portraitUnit !== null ? portraitUnit : heroApi === "normal" ? heroEnt : 201),
      GetPlayerName: (pid) => ({ 5: "AxePlayer", 6: "LinaPlayer" })[pid] || "Player" + pid,
      GetPlayerSelectedHero: (pid) => heroByPid[pid] || "",
      GetSelectedHeroID: () => 8,
      IsValidPlayerID: (pid) => pid >= 0 && pid < 10,
      GetMaxPlayers: () => 24,
      get GetTotalEarnedGold() {
        return passiveRate === null ? undefined : (pid) => Math.floor(600 + passiveRate * Math.max(0, clock) + (pid === 0 ? earnedBonus : 0));
      },
      GetTeam: (pid) => (pid === 0 ? (apiMode === "normal" ? localTeam : 0) : pid < 5 ? 2 : 3),
      IsSpectator: () => false,
      GetKills: () => me.kills, GetDeaths: () => me.deaths, GetAssists: () => 0, GetLevel: (pid) => (pid === 0 || !levelByPid[pid] ? me.level : levelByPid[pid]),
      GetLastHits: (pid) => (pid === 0 ? me.lh : 0), GetDenies: () => 0, GetGoldPerMin: () => 400, GetXPPerMin: () => 500, GetGold: () => 600,
      GetRespawnSeconds: (pid) => (pid === 0 ? me.respawn : (respawnByPid[pid] || 0)),
      CanPlayerBuyback: () => me.buyback,
    },
    Entities, Abilities, Items, Buffs,
    GameEvents: { Subscribe: (name, fn) => { gameSubs[name] = fn; return name; }, Unsubscribe: () => {} },
  };
}

// ---------------- контекст HUD ----------------
// Окно -> HUD (DOTAHud, основной хост) -> HUDElements (метка Minify) и магазин (запасной хост)
const DEFAULTS_TEXT = "trail=neon;runelead=12;lastseen=True;accept=True;acceptdelay=5;key=DEL;flash=70";
function makeHud() {
  const win = new Panel("Panel", null, "DotaHud");
  const hud = new Panel("DOTAHud", win, "Hud");
  const elements = new Panel("Panel", hud, "HUDElements");
  const defaults = new Panel("Label", elements, "DotaHelperDefaults");
  defaults.text = DEFAULTS_TEXT;
  const shop = new Panel("DOTAHUDShop", hud, "shop");
  const minimap = new Panel("Panel", hud, "minimap");
  minimap.pos = { x: 30, y: 1290 }; minimap.w = 300; minimap.h = 300;   // экранные пиксели, масштаб 1.5
  return { win, hud, elements, defaults, shop, minimap };
}
function startInstance(ctxPanel) {
  const box = makeSandbox(ctxPanel);
  vm.createContext(box);
  vm.runInContext(HUD_SRC + "\nthis.DH = DH;", box, { filename: "dota_helper.js" });
  return box.DH;
}
const W = makeHud();
const hud = W.hud, shop = W.shop;
// запасной экземпляр (магазин) грузится первым и берёт работу, потом основной (HUD) её забирает
const DHshop = startInstance(shop);
assert.ok(DHshop._owning() && DHshop._host === "shop", "запасной экземпляр начал работу, пока основного нет");
const DH = startInstance(hud);
const S = () => DH._settings();

const seenCards = new Set(), centerTexts = [];
let maxEdge = 0;
function stepOnce(onStep) {
  wallNow += 0.05;
  if ((gameState === 10 || gameState === 8) && !paused) clock += 0.05;
  if (clock >= 0 && gameState === 8) gameState = 10;
  if (onStep) onStep();
  runDue();
  DH._cards().forEach(c => seenCards.add(c.key));
  const center = hud.FindChildTraverse("DotaHelperCenter");
  if (center && parseFloat(center.style.opacity || 0) > 0.5 && centerTexts[centerTexts.length - 1] !== center.text) centerTexts.push(center.text);
  const op = Math.max(0, ...allPanels.filter(p => p.dhDir && p.valid).map(p => parseFloat(p.style.opacity || 0)));
  maxEdge = Math.max(maxEdge, op);
}
function run(untilClock, onStep) { while (clock < untilClock) stepOnce(onStep); }
function runWall(sec, onStep) { const end = wallNow + sec; while (wallNow < end) stepOnce(onStep); }
const label = (p) => p && p.children.find(c => c.type === "Label");
function findButton(rootPanel, text) {
  return allPanels.find(p => p.valid && p.type === "Button" && p.dhLabel && p.dhLabel.text === text && isInside(p, rootPanel));
}
function isInside(p, r) { while (p) { if (p === r) return true; p = p.parent; } return false; }
const posOf = (p) => p.style.position.split(" ").map(parseFloat);

// ---------------- чистые функции ----------------
assert.deepStrictEqual(Array.from(DH._occurrencesBetween({ start: 360, interval: 120 }, 350, 600)), [360, 480, 600]);
assert.deepStrictEqual(Array.from(DH._occurrencesBetween({ start: 120, interval: 120, until: 240 }, 0, 1000)), [120, 240]);
assert.strictEqual(DH._nextOccurrence({ at: [120, 240] }, 130), 240);
assert.strictEqual(DH._fmt(-15), "-0:15");
assert.strictEqual(DH._fmt(3725), "1:02:05");
assert.strictEqual(DH._fmtAgo(7.9), "7с");
assert.strictEqual(DH._fmtAgo(75), "1:15");
assert.strictEqual(DH._zoneOf(2500, -6300), "bot");
assert.ok(DH._inSafelane(2500, -6300, 2));
assert.strictEqual(DH._mapKindOf("dota"), "dota");
assert.strictEqual(DH._mapKindOf("maps/dota.vpk"), "dota");
assert.strictEqual(DH._mapKindOf("overthrow"), "custom");
assert.strictEqual(DH._mapKindOf("hero_demo_main"), "demo");
assert.match(DH._hsl(200, 1, 0.6), /^#[0-9a-f]{6}$/);

// ---------------- запуск ----------------
runWall(0.3);
assert.ok(DH._owning() && DH._host === "hud", "основной экземпляр (HUD) работает");
assert.ok(!DHshop._owning(), "запасной уступил основному");
assert.strictEqual(hud.Children().filter(p => p.id === "DotaHelperRoot").length, 1, "на экране один корень мода");
assert.strictEqual(S().fx.trail, "neon", "трейл из настроек Minify");
assert.strictEqual(S().runeLead, 12, "упреждение рун из настроек Minify");
assert.strictEqual(S().fx.flashPower, 70, "яркость вспышек из настроек Minify");
assert.ok(typeof commands.dota_helper_menu === "function", "консольная команда зарегистрирована");
assert.deepStrictEqual(keybinds[0], ["DEL", "dota_helper_menu"], "клавиша Delete привязана");
const keyFns = (code) => panoramaKeys.filter(k => k.key === code);
assert.ok(keyFns("key_delete").some(k => k.p === "") && keyFns("key_delete").some(k => k.p && k.p.id),
  "RegisterKeyBind: глобально и на панели: " + panoramaKeys.map(k => k.key + "@" + (k.p === "" ? "''" : k.p.id)).join(", "));
assert.ok(msgs.some(m => m.indexOf("[DotaHelper] загружен v") === 0 && /· главный HUD ·/.test(m)), "сообщение о загрузке: " + msgs.join(" | "));
assert.ok(msgs.some(m => /^\[DotaHelper\] матч: Подготовка .* игрок 0 · команда 2 · герой npc_dota_hero_juggernaut/.test(m)),
  "в консоли видно, что мод понял о матче: " + msgs.join(" | "));

// руны и большой отсчёт
run(1);
assert.ok(seenCards.has("bounty@0"), "руна богатства 0:00");
for (const t of ["3", "2", "1", "РУНА!"]) assert.ok(centerTexts.includes(t), "большой отсчёт: " + t + " (было " + centerTexts.join(",") + ")");
assert.ok(maxEdge > 0.5, "вспышка по краям на спавне руны");
assert.strictEqual(DH._bounds().src, "из карты", "границы миникарты взяты из dota_minimap_boundary");

// ---------------- враги: последнее место ----------------
// Axe идёт рядом с нашим героем (в обзоре), Lina бегает далеко вне обзора.
function moveAxe() {
  const a = ents[101];
  if (clock < 40) { a.x = 1500 + (clock - 20) * 10; a.y = -6000; a.moving = true; a.dormant = false; }
}
function moveLina() { const l = ents[102]; l.x = 6000 + Math.sin(clock) * 300; l.y = 6000; l.moving = true; }
run(20, moveLina);
run(40, () => { moveAxe(); moveLina(); });
const axe = () => DH._enemies()[101], lina = () => DH._enemies()[102];
assert.ok(axe().seen, "Axe виден, пока его данные обновляются в обзоре союзников: " + axe().why + " " + JSON.stringify(axe().pos));
assert.ok(lina().lastSeenClock === null, "Lina вне обзора союзников: место не записывается");

// Axe ушёл в туман: данные замерли, а флаг движения остался
ents[101].dormant = true;
run(45, moveLina);
assert.ok(!axe().seen, "Axe пропал: " + axe().why);
assert.ok(Math.abs(axe().lastSeenClock - 40) < 0.3, "последний раз видели в 0:40, а не " + axe().lastSeenClock);
const mk = axe().mk;
assert.ok(mk && mk.box.style.visibility === "visible", "серая иконка Axe на миникарте");
assert.strictEqual(mk.label.text, "4с", "секундомер под иконкой");
assert.strictEqual(mk.img.image, "file://{images}/heroes/icons/npc_dota_hero_axe.png");
const [mx, my] = mk.box.style.position.split(" ").map(parseFloat);
assert.ok(mx > 0 && mx < 200 && my > 0 && my < 200, "иконка внутри миникарты: " + mk.box.style.position);
assert.ok(!lina().mk || lina().mk.box.style.visibility !== "visible", "Lina на миникарте не показана");
const missWin = hud.FindChildTraverse("DotaHelperMissing");
const missText = allPanels.filter(p => p.valid && p.type === "Label" && isInside(p, missWin)).map(p => p.text);
assert.ok(missText.includes("Axe"), "Axe в окне пропавших: " + missText.join("|"));
assert.strictEqual(DH._el().missing.style.visibility, "visible", "окно пропавших видно");
run(70, moveLina);
assert.strictEqual(axe().mk.label.text, "29с");

// Axe снова появился и стоит в обзоре: иконки нет
ents[101].dormant = false; ents[101].x = 2000; ents[101].y = -6200; ents[101].moving = false;
run(72, moveLina);
assert.ok(axe().seen, "Axe стоит в обзоре: виден (" + axe().why + ")");
assert.strictEqual(axe().mk.box.style.visibility, "collapse", "иконка убрана, пока Axe на виду");

// Axe умер: иконки нет
ents[101].dormant = true; ents[101].moving = true;
run(76, moveLina);
assert.ok(!axe().seen);
respawnByPid[5] = 30;
run(78, moveLina);
assert.ok(axe().dead && axe().mk.box.style.visibility === "collapse", "мёртвого врага не показываем");
respawnByPid[5] = 0;

// если игра убирает невидимых героев из списка, это тоже «пропал»
heroListHidesDormant = true;
ents[101].dormant = false; ents[101].x = 2100; ents[101].moving = true;
run(80, () => { ents[101].x += 5; moveLina(); });
assert.ok(axe().seen);
ents[101].dormant = true;
run(83, moveLina);
assert.ok(!axe().seen && axe().why === "нет в списке");
heroListHidesDormant = false;

// ---------------- таймеры и герой ----------------
run(98, moveLina);
assert.ok(seenCards.has("pull@75"), "отвод 1:15 (герой на лёгкой линии)");
gameSubs.dota_roshan_kill({ teamnumber: 2, gold: 150 });
run(100);
assert.ok([...seenCards].some(k => k.startsWith("roshan@")), "карточка «Рошан убит»");
assert.ok(Math.abs(DH._oneshots().roshan_min.at[0] - (98 + 480)) < 0.2, "окно Рошана");
hud.FindChildTraverse("DotaHelperRoshanBtn").events.onactivate();
stepOnce();
assert.ok([...seenCards].some(k => k.startsWith("roshan_dup@")), "повторная отметка Рошана не сбивает таймер");
gameSubs.dota_miniboss_kill({ teamnumber: 2 });
run(101);
assert.ok([...seenCards].some(k => k.startsWith("tormentor_kill@")), "Торментор убит");

// убийства, уровень, смерть
me.kills = 1; run(102);
me.kills = 2; run(103);
assert.ok(centerTexts.includes("УБИЙСТВО") && centerTexts.includes("ДВОЙНОЕ!"), "серия убийств: " + centerTexts.join(","));
me.level = 2; run(104);
assert.ok(centerTexts.includes("УРОВЕНЬ 2"), "новый уровень");
ents[5].hpPct = 20; maxEdge = 0; run(106); ents[5].hpPct = 90;
assert.ok(maxEdge > 0.4, "красная пульсация при малом HP");

// предметы: BKB откатился, Мидас простаивает, нет ТП, очко навыка
items[502].cd = 60;
run(114, () => { items[502].cd = Math.max(0, 60 - (clock - 106) * 10); });
assert.ok([...seenCards].some(k => k.startsWith("item502@")), "карточка «Готов: Black King Bar»");
assert.ok([...seenCards].some(k => k.startsWith("midas@")), "Мидас простаивает");
items[503].charges = 0; me.abilityPoints = 1;
run(130);
assert.ok([...seenCards].some(k => k.startsWith("tp@")), "нет телепорта");
assert.ok([...seenCards].some(k => k.startsWith("sp@")), "очко навыка не вложено");
ultReady = false; run(132); ultReady = true; run(133);
assert.ok([...seenCards].some(k => k.startsWith("ult@")), "ульта готова");
me.deaths = 1; me.respawn = 25; ents[5].alive = false; run(134);
const death = DH._cards().find(c => c.key.startsWith("death@"));
assert.ok(death && /байбек доступен/.test(death.sub), "карточка смерти с байбеком");
ents[5].alive = true; me.respawn = 0;

// уход с лёгкой линии: отводов нет
ents[5].x = 0; ents[5].y = 0;
run(200);
assert.ok(!seenCards.has("pull@195"), "нет отвода, когда герой на миде");

// Рошан по правилам 7.42: каждое следующее убийство на минуту быстрее, минимум 5–8 минут
assert.deepStrictEqual(Array.from(DH._roshanWindow(1)), [480, 660]);
assert.deepStrictEqual(Array.from(DH._roshanWindow(2)), [420, 600]);
assert.deepStrictEqual(Array.from(DH._roshanWindow(4)), [300, 480]);
assert.deepStrictEqual(Array.from(DH._roshanWindow(7)), [300, 480]);

// ---------------- полоски над героями ----------------
const worldPanel = hud.FindChildTraverse("DotaHelperWorld");
const barsShown = () => DH._world().pool.filter(q => q.on);
// союзник телепортируется; у Axe BKB, но Axe в тумане
buffs[6] = [{ name: "modifier_teleporting", dur: 3, end: wallNow + 3 }, { name: "modifier_item_phase_boots_active", dur: 3, end: wallNow + 3 }];
buffs[101] = [{ name: "modifier_black_king_bar_immune", dur: 9, end: wallNow + 9 }];
runWall(0.5);
let bars = barsShown();
assert.strictEqual(bars.length, 1, "одна полоска: ТП союзника (Axe в тумане, фазы не отслеживаем): " + bars.map(q => q.name.text));
assert.strictEqual(bars[0].name.text, "ТП");
const [bx, by] = posOf(bars[0].o);
const expX = w2sX(2400, -6200, 328) / 1.5 - 58, expY = w2sY(2400, -6200, 328) / 1.5 - 44;
assert.ok(Math.abs(bx - expX) < 1 && Math.abs(by - expY) < 1, "полоска над союзником: " + bars[0].o.style.position + " ожидали " + expX + " " + expY);
assert.ok(parseFloat(bars[0].fill.style.width) < 90 && parseFloat(bars[0].fill.style.width) > 60, "полоска убывает: " + bars[0].fill.style.width);
// союзник идёт: полоска едет вместе с ним
ents[6].x += 600; stepOnce();
assert.ok(posOf(barsShown()[0].o)[0] > bx + 50, "полоска двигается вместе с героем");
// Axe вышел из тумана рядом с нами
heroListHidesDormant = false;
ents[101].dormant = false; ents[101].x = 300; ents[101].y = 200; ents[101].moving = true;
runWall(0.6, () => { ents[101].x += 3; });
bars = barsShown();
assert.deepStrictEqual([...bars.map(q => q.name.text)].sort(), ["BKB", "ТП"], "видимый враг с BKB: " + bars.map(q => q.name.text));
// ТП закончился (Axe всё ещё на виду и двигается)
runWall(3, () => { ents[101].x += 3; });
assert.deepStrictEqual([...barsShown().map(q => q.name.text)], ["BKB"], "полоска ТП исчезла, когда ТП закончился");
// Eul на Axe: крупный таймер посередине смерча, стоит на месте, хотя Axe двигается
const eulX0 = ents[101].x;
buffs[101].push({ name: "modifier_eul_cyclone", dur: 2.5, end: wallNow + 2.5 });
runWall(0.3, () => { ents[101].x += 3; });
const eulShown = () => DH._world().eul.filter(q => q.on);
assert.strictEqual(eulShown().length, 1, "таймер Eul на экране");
assert.ok(!barsShown().some(q => q.name.text === "Eul"), "Eul не дублируется обычной полоской над героем");
const ep = eulShown()[0];
assert.strictEqual(ep.name.text, "Eul");
assert.ok(/^\d\.\d$/.test(ep.secs.text) && parseFloat(ep.secs.text) <= 2.5 && parseFloat(ep.secs.text) > 1.8, "секунды Eul: " + ep.secs.text);
assert.strictEqual(ep.inner.style.uiScale, "130%", "Eul крупнее");
assert.strictEqual(ep.secs.style.fontSize, "26px", "секунды крупные");
const eul1 = posOf(ep.o);
// центр таймера — середина смерча: где Axe подняло, земля (128) + 170 по высоте
const cX = eul1[0] + 120 * 1.3 / 2, cY = eul1[1] + 30 * 1.3;
assert.ok(Math.abs(cX - w2sX(eulX0, 0, 0) / 1.5) < 15, "Eul по центру смерча по горизонтали: " + cX + " / " + w2sX(eulX0, 0, 0) / 1.5);
assert.ok(Math.abs(cY - w2sY(0, ents[101].y, 128 + 170) / 1.5) < 1, "Eul на середине высоты смерча: " + cY);
runWall(0.5, () => { ents[101].x += 40; });
assert.deepStrictEqual(posOf(eulShown()[0].o), eul1, "Eul не двигается вместе с героем");
assert.ok(!("eulPos" in S().world), "варианта «по центру экрана» больше нет");
S().world.eulBig = false; runWall(0.2, () => { ents[101].x += 3; });
const eulBar = () => barsShown().find(q => q.name.text === "Eul");
assert.ok(eulBar() && eulShown().length === 0, "без таймера на смерче — обычная полоска над героем");
assert.strictEqual(eulBar().inner.style.uiScale, "100%");
const eul3 = posOf(eulBar().o)[0];
runWall(0.2, () => { ents[101].x += 40; });
assert.ok(posOf(eulBar().o)[0] > eul3 + 20, "обычная полоска едет с героем");
S().world.eulBig = true;
buffs[101] = buffs[101].filter(b => b.name !== "modifier_eul_cyclone");
// «Добей» в кастомке: HP из Entities
ents[101].maxHp = 1000; ents[101].hp = 120;
runWall(0.3, () => { ents[101].x += 3; });
assert.strictEqual(DH._lethal().shown, 1, "Axe со 120 HP помечен");
ents[101].hp = 1000;
runWall(0.3, () => { ents[101].x += 3; });
assert.strictEqual(DH._lethal().shown, 0);
// свой ТП в кастомке: место — по курсору в момент начала, над своим героем полоски ТП нет
S().world.self = true; screenWorld = true;
cursor[0] = 2160; cursor[1] = 405;
buffs[5] = [{ name: "modifier_teleporting", dur: 3, end: wallNow + 3 }];
runWall(0.3, () => { ents[101].x += 3; });
assert.ok(DH._tpd().active && DH._tpd().how === "курсор", "свой ТП в кастомке: " + JSON.stringify(DH._tpd().dest));
assert.ok(!barsShown().some(q => q.name.text === "ТП"), "над своим героем ТП не показываем: он в точке телепорта");
assert.ok(hud.FindChildTraverse("DotaHelperTpBar").style.opacity === "1", "полоска «ТП сюда» на экране");
assert.ok(DH._tpd().rem > 2 && DH._tpd().rem <= 3, "время из эффекта: " + DH._tpd().rem);
buffs[5] = []; cursor[0] = -1; cursor[1] = -1; S().world.self = false; screenWorld = false;
runWall(0.2);
assert.ok(!DH._tpd().active, "ТП закончился");
S().world.on = false; stepOnce();
assert.strictEqual(barsShown().length, 0, "полоски выключаются");
S().world.on = true;
buffs[6] = []; buffs[101] = [];
ents[101].dormant = true; ents[101].moving = true;

// ---------------- ошибка в одной части не ломает остальное ----------------
abilityThrows = true;
const twRight = () => DH._el().timers.FindChildTraverse("DotaHelperPanelHead").children.filter(c => c.type === "Label").pop().text;
const before = twRight();
runWall(1.2);
abilityThrows = false;
assert.ok(DH._diag().count > 0 && /герой/.test(DH._diag().last), "ошибка записана: " + DH._diag().last);
assert.notStrictEqual(twRight(), before, "окно таймеров продолжает обновляться при ошибке в другой части");

// ---------------- мышь ----------------
// экранные пиксели -> единицы корня: масштаб 1.5, корень в (0,0)
const SC = 1.5;
const toScreen = (x, y) => [x * SC, y * SC];
function moveCursor(x, y) { cursor[0] = x; cursor[1] = y; }

for (let i = 0; i < 12; i++) { moveCursor(600 + i * 20, 500 + i * 6); stepOnce(); }
const fx = DH._fx();
assert.ok(fx.pts.length > 3, "точки трейла: " + fx.pts.length);
const dot = fx.dots.find(d => parseFloat(d.style.opacity) > 0.1);
assert.ok(dot && /px/.test(dot.style.position) && /^#/.test(dot.style.boxShadow), "неоновая точка трейла");
mouse[1] = true; stepOnce(); mouse[1] = false; stepOnce();
assert.ok(fx.rings.some(r => r.on), "круг при клике");

// все виды трейлов отрабатывают без ошибок
const trailSeen = {};
for (const mode of ["comet", "ribbon", "rainbow", "spring", "ring", "fairy", "bubbles", "snow", "sparks", "neon"]) {
  S().fx.trail = mode;
  for (let i = 0; i < 20; i++) { moveCursor(800 + Math.cos(i / 3) * 200, 600 + Math.sin(i / 3) * 120); stepOnce(); }
  const visible = [...fx.dots, ...fx.segs, ...fx.parts.map(p => p.p), ...(fx.ring ? [fx.ring.o] : [])]
    .filter(p => parseFloat(p.style.opacity) > 0.05).length;
  trailSeen[mode] = visible;
  assert.ok(visible > 0, "трейл " + mode + " что-то рисует");
}
assert.ok(fx.segs.some(s => /rotateZ/.test(s.style.transform || "")), "лента из повёрнутых отрезков");
assert.ok(fx.parts.length > 0 && fx.parts.length <= 110, "пул частиц ограничен: " + fx.parts.length);
S().fx.trail = "rainbow";
for (let i = 0; i < 8; i++) { moveCursor(700 + i * 25, 400); stepOnce(); }
assert.ok(fx.segs.some(s => /gradient/.test(s.style.backgroundColor || "")), "радужная лента из полос");

// ---------------- окна на экране ----------------
const el = DH._el();
const [tx0, ty0] = posOf(el.timers);
assert.ok(Math.abs(tx0 - 16) < 0.5 && Math.abs(ty0 - Math.round(1080 * 0.27)) < 0.5, "окно таймеров слева: " + el.timers.style.position);
const [ox, oy] = posOf(el.toasts);
assert.ok(Math.abs(ox - (1920 - 340 - 24)) < 0.5, "оповещения справа: " + el.toasts.style.position);
assert.strictEqual(el.watermark.style.visibility, "visible", "водяной знак виден");
const wmText = allPanels.filter(p => p.valid && p.type === "Label" && isInside(p, el.watermark)).map(p => p.text).join(" ");
assert.ok(/DOTA HELPER/.test(wmText) && /\d+:\d\d/.test(wmText), "водяной знак: " + wmText);
const rowsText = allPanels.filter(p => p.valid && p.type === "Label" && isInside(p, el.timers) && p.parent.style.visibility !== "collapse").map(p => p.text);
assert.ok(rowsText.includes("Руны богатства") || rowsText.includes("Силовая руна"), "таймеры в окне: " + rowsText.join("|"));

// не больше toastMax карточек
for (let i = 0; i < 9; i++) gameSubs.dota_miniboss_kill({});
stepOnce();
assert.ok(DH._cards().filter(c => !c.leaving).length <= S().ui.toastMax, "карточек не больше " + S().ui.toastMax);

// ---------------- как открыть меню ----------------
const labelsIn = (r) => allPanels.filter(p => p.valid && p.type === "Label" && isInside(p, r)).map(p => p.text).join("\n");
const byId = (id) => hud.FindChildTraverse(id);
const menuWin = hud.FindChildTraverse("DotaHelperMenu");
// клавиша через RegisterKeyBind: одно нажатие приходит по нескольким путям, меню переключается один раз
keyFns("key_delete").forEach(k => k.fn("keyboard", 1, k.p));
runWall(0.1);
assert.ok(DH._menu().open, "Delete (RegisterKeyBind) открыл меню");
assert.strictEqual(DH._shared().keyHow, "Delete", "запомнено, что сработала клавиша");
runWall(0.4);
keyFns("key_delete")[0].fn("keyboard", 1, keyFns("key_delete")[0].p);
runWall(0.1);
assert.ok(!DH._menu().open, "второе нажатие закрыло меню");
// Ctrl+Alt: зажать на 0.3 с
runWall(0.4);
mods.ctrl = true; mods.alt = true;
runWall(0.2);
assert.ok(!DH._menu().open, "Ctrl+Alt меньше 0.3 с не открывает меню");
runWall(0.2);
assert.ok(DH._menu().open && DH._shared().keyHow === "Ctrl+Alt", "Ctrl+Alt открыл меню");
runWall(1);
assert.ok(DH._menu().open, "удержание Ctrl+Alt не переключает меню повторно");
mods.ctrl = false; mods.alt = false;
runWall(0.1);
// кнопка «Меню» на экране
const gearOuter = DH._el().gear;
assert.ok(gearOuter.dhVis, "кнопка «Меню» видна, даже когда окно таймеров включено");
assert.ok(labelsIn(gearOuter).indexOf("МЕНЮ") >= 0 && labelsIn(gearOuter).indexOf("Delete") >= 0, "на кнопке подпись и клавиша: " + labelsIn(gearOuter));
assert.ok(posOf(gearOuter)[1] < posOf(el.timers)[1], "кнопка над окном таймеров");
byId("DotaHelperGear").events.onactivate();
runWall(0.1);
assert.ok(!DH._menu().open, "кнопка «Меню» закрыла меню");
runWall(0.4);

// ---------------- меню ----------------
commands.dota_helper_menu();
runWall(0.1);
assert.ok(DH._menu().open && menuWin.style.visibility === "visible" && menuWin.style.opacity === "1", "меню открылось по команде");
const [mx0, my0] = posOf(menuWin);
assert.ok(Math.abs(mx0 - (1920 - 920) / 2) < 0.5 && Math.abs(my0 - (1080 - 640) / 2) < 0.5, "меню по центру: " + menuWin.style.position);
const content = () => hud.FindChildTraverse("DotaHelperMenuContent");
const descendants = (p) => p.children.filter(c => c.valid).reduce((n, c) => n + 1 + descendants(c), 0);
const TABS = ["home", "timers", "roshan", "world", "enemies", "hero", "interface", "alerts", "cursor", "accept", "config"];
const ctlTabs = {};
for (const tab of TABS) {
  hud.FindChildTraverse("DotaHelperTab_" + tab).events.onactivate();
  runWall(0.15);
  assert.ok(descendants(content()) > 15, "вкладка " + tab + " заполнена: " + descendants(content()));
  assert.strictEqual(DH._menu().tab, tab);
  allPanels.filter(p => p.valid && isInside(p, content()) && /^(DHc_|DHs_|DotaHelperPreset_)/.test(p.id))
    .forEach(p => { (ctlTabs[p.id] = ctlTabs[p.id] || new Set()).add(tab); });
}
assert.ok(!hud.FindChildTraverse("DotaHelperTab_match"), "вкладки «Матч» больше нет: она внутри «Главной»");
const dup = Object.entries(ctlTabs).filter(([, t]) => t.size > 1).map(([id, t]) => id + ": " + [...t].join(", "));
assert.deepStrictEqual(dup, [], "одна и та же настройка в нескольких вкладках");
assert.deepStrictEqual([...ctlTabs.DotaHelperPreset_min], ["home"], "пресеты только на «Главной»");
// в таймерах больше нет ползунков времени
hud.FindChildTraverse("DotaHelperTab_timers").events.onactivate();
assert.ok(!allPanels.some(p => p.valid && isInside(p, content()) && /^DHs_timers/.test(p.id)), "нет ползунков таймингов");
assert.ok(/каждые 4 минуты/.test(labelsIn(content())) && /Святилища мудрости/i.test(labelsIn(content())), "тайминги описаны в меню");

// подсказка внизу меню при наведении
hud.FindChildTraverse("DotaHelperTab_cursor").events.onactivate();
byId("DHc_fx_trailGlow").events.onmouseover();
assert.ok(/ореол/.test(DH._menu().hint.text), "подсказка: " + DH._menu().hint.text);

// переключатель
const glowBefore = S().fx.trailGlow;
byId("DHc_fx_trailGlow").events.onactivate();
assert.strictEqual(S().fx.trailGlow, !glowBefore, "переключатель меняет настройку");
assert.strictEqual(sharedUI.DotaHelper.settings.fx.trailGlow, !glowBefore, "настройка сохранена в общем хранилище");

// фишки и выпадающий список
findButton(menuWin, "Радужная лента").events.onactivate();
assert.strictEqual(S().fx.trail, "rainbow", "фишка «Радужная лента»");
byId("DHc_fx_trail").events.onactivate();
assert.ok(byId("DotaHelperPopBox"), "список открылся");
byId("DHopt_spring").events.onactivate();
assert.strictEqual(S().fx.trail, "spring", "выбор из списка");
assert.ok(!byId("DotaHelperPopBox"), "список закрылся");
assert.strictEqual(byId("DHc_fx_trail").dhLabel.text, "Пружинка", "в списке видно выбранное");

// ползунок: клик по дорожке
const track = byId("DHs_fx_trailLen");
track.pos = { x: 1000, y: 500 }; track.w = 300; track.h = 27;
moveCursor(1000 + 7 * SC + (300 - 14 * SC) * 0.5, 505);
track.events.onactivate();
assert.strictEqual(S().fx.trailLen, 22, "клик по середине ползунка: " + S().fx.trailLen);
// ползунок: зажать и тянуть
track.events.onmouseover();
mouse[0] = true; stepOnce();
moveCursor(1400, 505); stepOnce();
assert.strictEqual(S().fx.trailLen, 40, "перетаскивание ползунка до конца");
moveCursor(900, 505); stepOnce();
assert.strictEqual(S().fx.trailLen, 4, "перетаскивание ползунка в начало");
mouse[0] = false; stepOnce();
track.events.onmouseout();
assert.ok(!DH._drag(), "перетаскивание закончилось");
byId("DHp_fx_trailLen").events.onactivate();
assert.strictEqual(S().fx.trailLen, 5, "стрелка ползунка");

// цвет
hud.FindChildTraverse("DotaHelperTab_interface").events.onactivate();
byId("DHc_ui_accent").events.onactivate();
byId("DHcol_ff5468").events.onactivate();
assert.strictEqual(S().ui.accent, "#ff5468", "акцентный цвет из палитры");
const wmMark = hud.FindChildTraverse("DotaHelperWatermark").children[0];
assert.strictEqual(wmMark.style.backgroundColor, "#ff5468", "водяной знак перекрасился");
assert.strictEqual(DH._menu().tabs.interface.dhBar.style.backgroundColor, "#ff5468", "меню перекрасилось");

// размер элемента
byId("DHp_ui_size_timers").events.onactivate();
assert.strictEqual(el.timers.children[0].style.uiScale, "105%", "размер окна таймеров");

hud.FindChildTraverse("DotaHelperTab_home").events.onactivate();
runWall(0.2);
const matchText = labelsIn(menuWin);
assert.ok(/Игра идёт/.test(matchText) && /Свет/.test(matchText) && /ботов 9/.test(matchText) && /Juggernaut|juggernaut/.test(matchText),
  "«Главная» показывает матч:\n" + matchText);
assert.ok(/главного HUD/.test(matchText), "видно, откуда работает мод");

// яркость вспышек
hud.FindChildTraverse("DotaHelperTab_alerts").events.onactivate();
S().fx.flashPower = 0; maxEdge = 0;
byId("DotaHelperFlashTest").events.onactivate(); runWall(0.3);
assert.strictEqual(maxEdge, 0, "яркость 0: вспышки нет");
S().fx.flashPower = 40; maxEdge = 0;
byId("DotaHelperFlashTest").events.onactivate(); runWall(0.3);
assert.ok(maxEdge > 0.3 && maxEdge <= 0.4 + 1e-9, "яркость 40%: вспышка слабее: " + maxEdge);
S().fx.flashPower = 70;

hud.FindChildTraverse("DotaHelperTab_hero").events.onactivate();
byId("DHm_hero_lowHp").events.onactivate();
assert.strictEqual(S().hero.lowHp, 25, "стрелка ползунка HP уменьшила порог");

hud.FindChildTraverse("DotaHelperTab_config").events.onactivate();
byId("DHc_menuKey").events.onactivate();
byId("DHopt_INS").events.onactivate();
assert.deepStrictEqual(keybinds[keybinds.length - 1], ["INS", "dota_helper_menu"], "клавиша меню сменилась");
assert.ok(keyFns("key_insert").some(k => k.p === ""), "Insert привязан через RegisterKeyBind");
runWall(0.4);
keyFns("key_delete").forEach(k => k.fn("keyboard", 1, k.p));
assert.ok(DH._menu().open, "старая клавиша Delete больше не закрывает меню");
assert.ok(labelsIn(DH._el().gear).indexOf("Insert") >= 0, "на кнопке «Меню» новая клавиша");

// проверка обновлений: только по кнопке, из игры мод лишь сверяет номер версии
const MOD_DIR = path.join(__dirname, "..", "Dota Helper HUD");
// hud_reborn.xml Minify трогает только с галочкой dh_hud_host (по умолчанию выключена):
// без неё компилятор собирает те же файлы, что и в v3.1
{
  const xmlCfg = JSON.parse(fs.readFileSync(path.join(MOD_DIR, "xml.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(MOD_DIR, "manifest.json"), "utf8"));
  assert.ok(xmlCfg["panorama/layout/hud/hud_reborn.xml"].every(m => m.if === "dh_hud_host"), "hud_reborn.xml только с галочкой");
  assert.ok(xmlCfg["panorama/layout/hud/dota_hud_shop.xml"].every(m => !m.if), "магазин всегда");
  const hh = manifest.settings.find(x => x.key === "dh_hud_host");
  assert.ok(hh && hh.type === "checkbox" && hh.default === false, "галочка dh_hud_host выключена по умолчанию");
  // код настроек: поле в Minify и cfg=<&dh_config> во всех трёх метках
  const dc = manifest.settings.find(x => x.key === "dh_config");
  assert.ok(dc && dc.type === "inputbox" && dc.default === "", "поле «Код настроек» в Minify, по умолчанию пустое");
  const labels = Object.values(xmlCfg).flat().filter(m => m.xml && /DotaHelper(Defaults|AcceptCfg)/.test(m.xml));
  assert.strictEqual(labels.length, 3);
  assert.ok(labels.every(m => /;cfg=<&dh_config>' \/>$/.test(m.xml)), "код настроек передаётся во все метки");
}
const jsVersion = /DH_VERSION = "([^"]+)"/.exec(fs.readFileSync(path.join(MOD_DIR, "files_uncompiled/panorama/scripts/dota_helper.js"), "utf8"))[1];
assert.strictEqual(fs.readFileSync(path.join(MOD_DIR, "version.txt"), "utf8").trim(), jsVersion, "version.txt совпадает с DH_VERSION");
assert.ok(fs.existsSync(path.join(MOD_DIR, "Обновить мод.bat")) && fs.existsSync(path.join(MOD_DIR, "update.ps1")), "обновлятор лежит в папке мода");
assert.ok(/не проверяли/.test(labelsIn(content())), "сам мод в сеть не ходит");
assert.deepStrictEqual(webCalls, [], "без кнопки запросов нет");
const updState = () => DH._upd().state;
byId("DotaHelperCheckUpdate").events.onactivate(); runWall(0.3);
assert.strictEqual(updState(), "noapi");
assert.ok(/из игры проверить нельзя/.test(labelsIn(content())), "нет API: так и пишем");
webMode = "new";
byId("DotaHelperCheckUpdate").events.onactivate(); runWall(0.1);
assert.ok(/проверяю/.test(labelsIn(content())), "идёт проверка");
runWall(0.5);
assert.strictEqual(updState(), "new");
assert.ok(/есть v3\.9\.0/.test(labelsIn(content())), "нашлась новая версия");
assert.ok(webCalls[0].indexOf("https://raw.githubusercontent.com/Astaral-graf/dota2/main/Dota%20Helper%20HUD/version.txt") === 0, webCalls[0]);
assert.ok(DH._cards().some(c => c.key === "update"), "карточка про обновление");
webMode = "same"; webSame = jsVersion + "\n";
byId("DotaHelperCheckUpdate").events.onactivate(); runWall(0.6);
assert.ok(/у тебя последняя/.test(labelsIn(content())), "та же версия");
webSame = "3.0.1";
byId("DotaHelperCheckUpdate").events.onactivate(); runWall(0.6);
assert.ok(/у тебя новее/.test(labelsIn(content())), "на GitHub старее");
webMode = "404";
byId("DotaHelperCheckUpdate").events.onactivate(); runWall(0.6);
assert.ok(/не удалось: код 404/.test(labelsIn(content())), "ошибка сервера");
webMode = "silent";
byId("DotaHelperCheckUpdate").events.onactivate(); runWall(5);
assert.strictEqual(updState(), "checking");
runWall(8);
assert.ok(/не удалось: нет ответа/.test(labelsIn(content())), "сервер молчит");
webMode = "throw";
byId("DotaHelperCheckUpdate").events.onactivate(); runWall(0.3);
assert.strictEqual(updState(), "error");
webMode = null;

// пресеты (на «Главной»)
hud.FindChildTraverse("DotaHelperTab_home").events.onactivate();
byId("DotaHelperPreset_min").events.onactivate();
assert.ok(S().fx.trail === "off" && !S().timers.pull.on && S().timers.bounty.on && !S().world.on && S().menuKey === "INS" && S().ui.accent === "#ff5468",
  "пресет «Минимум» не трогает клавишу и тему");
byId("DotaHelperPreset_all").events.onactivate();
assert.ok(S().fx.trail === "rainbow" && S().timers.lotus.on && S().world.on && S().ui.watermark, "пресет «Всё включено»");

// перетаскивание меню за заголовок
const head = byId("DotaHelperMenuHead");
head.events.onmouseover();
moveCursor(...toScreen(mx0 + 300, my0 + 20));
mouse[0] = true; stepOnce();
moveCursor(...toScreen(mx0 + 300 - 200, my0 + 20 + 50)); stepOnce();
mouse[0] = false; stepOnce();
head.events.onmouseout();
const [mx1, my1] = posOf(menuWin);
assert.ok(Math.abs(mx1 - (mx0 - 200)) < 0.6 && Math.abs(my1 - (my0 + 50)) < 0.6, "меню передвинулось: " + menuWin.style.position);
assert.ok(S().ui.pos.menu && S().ui.pos.menu.length === 2, "позиция меню сохранена");

// ---------------- режим расположения ----------------
byId("DotaHelperMenuLayout").events.onactivate();
stepOnce();
assert.ok(DH._edit().on && !DH._menu().open, "режим расположения, меню скрыто");
assert.strictEqual(byId("DHh_timers").style.visibility, "visible", "рамка окна таймеров");
assert.strictEqual(byId("DotaHelperEditDim").style.visibility, "visible", "затемнение");

// зажать и тянуть окно таймеров
const ht = byId("DHh_timers");
const [tx1, ty1] = posOf(el.timers);
ht.events.onmouseover();
moveCursor(...toScreen(tx1 + 20, ty1 + 10));
mouse[0] = true; stepOnce();
for (let i = 1; i <= 5; i++) { moveCursor(...toScreen(tx1 + 20 + i * 60, ty1 + 10 + i * 30)); stepOnce(); }
mouse[0] = false; stepOnce();
ht.events.onactivate();                     // клик после отпускания не должен снова схватить окно
stepOnce();
ht.events.onmouseout();
assert.ok(!DH._drag(), "окно отпущено");
const [tx2, ty2] = posOf(el.timers);
assert.ok(Math.abs(tx2 - (tx1 + 300)) < 0.6 && Math.abs(ty2 - (ty1 + 150)) < 0.6, "окно таймеров передвинулось: " + el.timers.style.position);
assert.ok(Math.abs(S().ui.pos.timers[0] - (tx1 + 300) / 1920) < 0.001, "позиция в долях экрана: " + S().ui.pos.timers);
const [hx, hy] = posOf(ht);
assert.ok(Math.abs(hx - (tx2 - 5)) < 0.6 && Math.abs(hy - (ty2 - 5)) < 0.6, "рамка следует за окном");

// кликнуть, вести, кликнуть: водяной знак (если опрос мыши над интерфейсом не работает)
const hw = byId("DHh_watermark");
const [wx1, wy1] = posOf(el.watermark);
moveCursor(...toScreen(wx1 + 10, wy1 + 10));
hw.events.onactivate();
assert.ok(DH._drag() && DH._drag().sticky, "окно взято кликом");
runWall(0.2);
moveCursor(...toScreen(wx1 + 10 - 400, wy1 + 10 + 200)); stepOnce();
runWall(0.5);
hw.events.onactivate();
assert.ok(!DH._drag(), "окно поставлено вторым кликом");
const [wx2, wy2] = posOf(el.watermark);
assert.ok(Math.abs(wx2 - (wx1 - 400)) < 0.6 && Math.abs(wy2 - (wy1 + 200)) < 0.6, "водяной знак передвинулся: " + el.watermark.style.position);

// за край экрана не уезжает
moveCursor(...toScreen(wx2 + 10, wy2 + 10));
hw.events.onactivate();
moveCursor(5000, 5000); stepOnce();
runWall(0.5);
hw.events.onactivate();
const [wx3, wy3] = posOf(el.watermark);
assert.ok(wx3 <= 1920 - 330 + 0.6 && wy3 <= 1080 - 32 + 0.6, "окно осталось на экране: " + el.watermark.style.position);

byId("DotaHelperEditDone").events.onactivate();
assert.ok(!DH._edit().on && DH._menu().open, "режим расположения закрыт, меню снова открыто");
assert.strictEqual(byId("DHh_timers").style.visibility, "collapse", "рамки скрыты");
hud.FindChildTraverse("DotaHelperTab_interface").events.onactivate();
findButton(menuWin, "Сбросить расположение").events.onactivate();
stepOnce();
assert.ok(Object.values(S().ui.pos).every(v => v === null), "расположение сброшено");
assert.strictEqual(el.timers.style.position, tx0.toFixed(1) + "px " + ty0.toFixed(1) + "px 0px", "окно таймеров вернулось на место");

hud.FindChildTraverse("DotaHelperMenuClose").events.onactivate();
assert.ok(!DH._menu().open && menuWin.style.visibility === "collapse", "меню закрыто");

// ---------------- новый матч, зритель ----------------
const resetsBefore = DH._match().resets;
clock = -60; gameState = 8;
runWall(0.3);
assert.strictEqual(DH._match().resets, resetsBefore + 1, "новый матч распознан");
assert.strictEqual(Object.keys(DH._oneshots()).length, 0, "таймеры Рошана сброшены");
assert.ok(Object.values(DH._enemies()).every(r => r.lastSeenClock === null || r.lastSeenClock >= -60), "враги сброшены: старых мест нет");
localTeam = 1;
run(-50);
assert.ok(DH._match().spectator, "зритель распознан");
assert.strictEqual(Object.keys(DH._enemies()).length, 0, "в режиме зрителя врагов не отслеживаем");
localTeam = 2;
run(-40);
assert.ok(!DH._match().spectator, "снова игрок");

// ---------------- Турбо ----------------
assert.ok(!DH._turbo().on, "обычный матч");
hud.classes.add("DOTA_GAMEMODE_TURBO");
runWall(2.5);
assert.ok(DH._turbo().on && /класс/.test(DH._turbo().src), "Турбо по классу HUD: " + JSON.stringify(DH._turbo()));
assert.deepStrictEqual(Array.from(DH._roshanWindow(1)), [240, 330], "в Турбо Рошан вдвое быстрее");
clock = 410; gameState = 10;
run(452);
assert.ok(seenCards.has("tormentor@450"), "в Турбо Торментор в 7:30");
gameSubs.dota_miniboss_kill({});
stepOnce();
const tb = Object.values(DH._oneshots()).find(o => /^tormentor_back/.test(o.id));
assert.ok(tb && tb.period === 300, "в Турбо Торментор возвращается через 5 минут: " + (tb && tb.period));
hud.classes.delete("DOTA_GAMEMODE_TURBO");

// ---------------- настройки переживают новый матч ----------------
DH._flush();
const mySettings = JSON.parse(JSON.stringify(S()));
assert.ok(pstore.data.dota_helper_settings_v3, "настройки записаны в постоянное хранилище");
assert.ok(sharedUI.DotaHelper.saved, "и в общий объект Dota");
// новый матч в той же Dota, постоянного хранилища нет: старый HUD удалён, создан новый
pstoreOn = false;
W.win.DeleteAsync();
runWall(0.3);
const W2 = makeHud();
const DH2 = startInstance(W2.hud);
runWall(0.3);
assert.ok(DH2._owning(), "новый HUD: мод запустился");
assert.strictEqual(DH2._settings().ui.accent, mySettings.ui.accent, "акцентный цвет сохранился");
assert.strictEqual(DH2._settings().fx.trail, mySettings.fx.trail, "трейл сохранился");
assert.strictEqual(DH2._settings().menuKey, "INS", "клавиша сохранилась");
assert.strictEqual(DH2._store().from, "память Dota");
// перезапуск Dota: общего объекта нет, есть постоянное хранилище; в Minify поменяли трейл
pstoreOn = true;
W2.win.DeleteAsync();
runWall(0.3);
for (const k of Object.keys(sharedUI)) delete sharedUI[k];
const W3 = makeHud();
W3.defaults.text = DEFAULTS_TEXT.replace("trail=neon", "trail=comet");
apiMode = "infoOnly";                   // и Players.* молчат: герой и команда из GetLocalPlayerInfo
const DH3 = startInstance(W3.hud);
runWall(0.5);
assert.strictEqual(DH3._store().from, "постоянное хранилище");
assert.strictEqual(DH3._settings().ui.accent, mySettings.ui.accent, "после перезапуска цвет из хранилища");
assert.strictEqual(DH3._settings().fx.trail, "comet", "изменённое в Minify значение главнее сохранённого");
assert.strictEqual(DH3._settings().runeLead, mySettings.runeLead, "неизменённое в Minify не перетирает сохранённое");
assert.ok(DH3._match().hero === heroEnt && DH3._match().team === 2 && !DH3._match().spectator,
  "герой и команда найдены запасным способом: " + JSON.stringify({ hero: DH3._match().hero, team: DH3._match().team }));
apiMode = "normal";

// запасной хост забирает работу, если основной замолчал, и отдаёт, когда тот вернулся
const DH3shop = startInstance(W3.shop);
runWall(0.6);
assert.ok(DH3._owning() && !DH3shop._owning(), "запасной ждёт, пока основной работает");
W3.hud.SetAttributeString("dh_owner", "hud_dead"); W3.hud.SetAttributeString("dh_beat", String(wallNow * 1000 - 5000));
runWall(0.3);
assert.ok(!DH3._owning(), "основной увидел чужого владельца и уступил");
runWall(3);
assert.ok(DH3shop._owning() || DH3._owning(), "кто-то из экземпляров снова работает");
runWall(1);
assert.ok(DH3._owning() && !DH3shop._owning(), "в итоге работает основной");
assert.strictEqual(W3.hud.Children().filter(p => p.id === "DotaHelperRoot" && p.valid).length, 1, "один корень мода");


const known = /^\[DotaHelper\] (загружен|сброс состояния|границы миникарты|матч:|работу взял другой экземпляр|отчёт|· |код настроек:)/;
const errors = msgs.filter(m => !known.test(m) && !/тестовая ошибка/.test(m));
assert.deepStrictEqual(errors, [], "ошибки в HUD-скрипте: " + errors.join("; "));

// ---------------- авто-принятие ----------------
let lastPopup = null;
function acceptRun(cfgText, sharedAccept, saved) {
  if (lastPopup) lastPopup.DeleteAsync();          // прошлое окно закрыто
  const popup = lastPopup = new Panel("Panel", null, "PopupAcceptMatch");
  if (cfgText !== null) { const l = new Panel("Label", popup, "DotaHelperAcceptCfg"); l.text = cfgText; }
  if (!sharedUI.DotaHelper) sharedUI.DotaHelper = {};
  pstoreOn = !!saved;
  if (saved) pstore.data.dota_helper_settings_v3 = JSON.stringify(saved); else delete pstore.data.dota_helper_settings_v3;
  delete sharedUI.DotaHelper.saved;
  if (sharedAccept) sharedUI.DotaHelper.settings = { accept: sharedAccept }; else delete sharedUI.DotaHelper.settings;
  const box = makeSandbox(popup);
  vm.createContext(box);
  dispatched.length = 0;
  vm.runInContext(ACCEPT_SRC + "\nthis.A = DotaHelperAccept;", box, { filename: "dota_helper_accept.js" });
  return { popup, A: box.A };
}
let r = acceptRun("on=True;delay=2", null);
runWall(1.5);
assert.deepStrictEqual(dispatched, [], "раньше задержки не принимает");
assert.ok(/через 1 с/.test(r.A._state().label.text), "отсчёт в окне: " + r.A._state().label.text);
runWall(0.7);
assert.deepStrictEqual(dispatched, ["DOTAPlayAcceptMatch"], "принял через 2 с");

r = acceptRun("on=True;delay=2", null);
r.popup.FindChildTraverse("DotaHelperAcceptCancel").events.onactivate();
runWall(3);
assert.deepStrictEqual(dispatched, [], "отмена работает");

r = acceptRun("on=False;delay=0", null);
runWall(1);
assert.deepStrictEqual(dispatched, [], "выключено в Minify");

r = acceptRun(null, { on: true, delay: 0 });
runWall(0.2);
assert.deepStrictEqual(dispatched, ["DOTAPlayAcceptMatch"], "настройка из меню мода в этой сессии");

r = acceptRun("on=True;delay=<&dh_auto_accept_delay>", null);
assert.strictEqual(r.A._state().cfg.delay, 3, "неподставленное значение Minify игнорируется");

// сохранённое в меню (постоянное хранилище) главнее Minify, пока в Minify ничего не меняли
const savedOff = { base: "trail=neon;accept=True;acceptdelay=2", s: { accept: { on: false, delay: 2 } } };
r = acceptRun("on=True;delay=2", null, savedOff);
runWall(3);
assert.deepStrictEqual(dispatched, [], "выключено в меню мода и сохранено");
assert.strictEqual(r.A._state().cfg.from, "меню мода");
r = acceptRun("on=True;delay=1", null, savedOff);
runWall(1.3);
assert.deepStrictEqual(dispatched, ["DOTAPlayAcceptMatch"], "в Minify поменяли задержку: главнее Minify");
pstoreOn = false;

// ---------------- код настроек ----------------
W3.win.DeleteAsync();
runWall(0.3);
{
  const enc = DH3._encodeCode, dec = DH3._decodeCode;
  const base = { trail: "neon", runelead: "12", lastseen: "True", accept: "True", acceptdelay: "5", key: "DEL", flash: "70" };
  const X = JSON.parse(JSON.stringify(DH3._settings()));
  X.ui.accent = "#ff00aa"; X.fx.trail = "comet"; X.ui.pos.timers = [0.1234567, 0.5]; X.hero.lowHp = 45; X.accept.delay = 9;
  const c1 = enc(X, base);
  assert.match(c1, /^DH1[A-Za-z0-9_-]+$/, "код из латиницы, цифр, - и _: " + c1);
  const d1 = dec(c1);
  assert.strictEqual(d1.s.ui.accent, "#ff00aa");
  assert.deepStrictEqual(Array.from(d1.s.ui.pos.timers), [0.1235, 0.5], "координаты округлены");
  assert.strictEqual(d1.b.trail, "neon", "в коде запомнены настройки Minify");
  assert.strictEqual(dec("  '" + c1 + "' \n").s.hero.lowHp, 45, "пробелы и кавычки вокруг кода не мешают");
  const bad = c1.substr(0, 10) + (c1.charAt(10) === "A" ? "B" : "A") + c1.substr(11);
  assert.strictEqual(dec(bad).err, "код обрезан или с опечаткой");
  assert.strictEqual(dec(c1.substr(0, c1.length - 5)).err, "код обрезан или с опечаткой");
  assert.strictEqual(dec("hello world").err, "это не код Dota Helper");
  assert.strictEqual(dec(""), null);
  const Y = JSON.parse(JSON.stringify(X)); Y.fx.trail = "ёж";
  assert.strictEqual(dec(enc(Y, {})).s.fx.trail, "ёж", "не-латиница переживает кодирование");
  const c0 = enc(JSON.parse(JSON.stringify(X)), base);
  assert.strictEqual(c0, c1, "один и тот же код для одних и тех же настроек");

  // перезапуск Dota: ничего не запомнено, в Minify вставлен код
  pstoreOn = false;
  for (const k of Object.keys(sharedUI)) delete sharedUI[k];
  const W4 = makeHud();
  W4.defaults.text = DEFAULTS_TEXT + ";cfg=" + c1;
  const DH4 = startInstance(W4.hud);
  runWall(0.5);
  const S4 = DH4._settings();
  assert.strictEqual(S4.ui.accent, "#ff00aa", "цвет из кода");
  assert.strictEqual(S4.fx.trail, "comet", "трейл из кода: в Minify он с тех пор не менялся");
  assert.strictEqual(S4.hero.lowHp, 45);
  assert.deepStrictEqual(Array.from(S4.ui.pos.timers), [0.1235, 0.5]);
  assert.strictEqual(S4.runeLead, 12, "остальное из Minify");
  assert.strictEqual(DH4._store().from, "код из Minify");
  assert.ok(DH4._code().ok && DH4._code().n >= 5, "код применён: " + JSON.stringify(DH4._code()));
  assert.ok(DH4._codeSynced(), "сразу после запуска код совпадает с меню");

  // в меню: поле с кодом и кнопка «Скопировать код»
  DH4._toggleMenu();
  W4.hud.FindChildTraverse("DotaHelperTab_config").events.onactivate();
  const te = W4.hud.FindChildTraverse("DotaHelperCode");
  assert.ok(te && te.type === "TextEntry", "поле с кодом есть");
  assert.strictEqual(te.text, DH4._currentCode(), "в поле текущий код");
  W4.hud.FindChildTraverse("DotaHelperCopyCode").events.onactivate();
  assert.strictEqual(clipboard, DH4._currentCode(), "код отправлен в буфер обмена");
  assert.ok(te.selectedAll && te.focused, "и выделен в поле");
  assert.ok(msgs.some(m => m === "[DotaHelper] код настроек: " + DH4._currentCode()), "и записан в консоль");
  DH4._toggleMenu();

  // поменяли настройки в меню: код в Minify устарел, при закрытии меню подсказка
  delete sharedUI.DotaHelper.codeHinted;
  DH4._toggleMenu();
  DH4._applyPreset("all");
  DH4._flush();
  assert.ok(!DH4._codeSynced(), "после изменений код в Minify устарел");
  assert.match(DH4._storeText(), /перенеси код в Minify/);
  DH4._toggleMenu();
  runWall(0.2);
  assert.ok(DH4._cards().some(c => c.key === "codehint"), "подсказка перенести код");
  const c2 = DH4._currentCode();
  assert.notStrictEqual(c2, c1);

  // новый матч в той же Dota: запомненное в сессии главнее того же кода
  const savedTrail = DH4._settings().fx.trail;
  W4.win.DeleteAsync(); runWall(0.3);
  const W5 = makeHud();
  W5.defaults.text = DEFAULTS_TEXT + ";cfg=" + c1;
  const DH5 = startInstance(W5.hud);
  runWall(0.5);
  assert.strictEqual(DH5._settings().fx.trail, savedTrail, "в той же сессии: изменения из меню");
  assert.strictEqual(DH5._store().from, "память Dota");

  // перезапуск Dota с новым кодом: всё как в меню; в Minify потом поменяли трейл — главнее Minify
  W5.win.DeleteAsync(); runWall(0.3);
  for (const k of Object.keys(sharedUI)) delete sharedUI[k];
  const W6 = makeHud();
  W6.defaults.text = DEFAULTS_TEXT.replace("trail=neon", "trail=snow") + ";cfg=" + c2;
  const DH6 = startInstance(W6.hud);
  runWall(0.5);
  assert.strictEqual(DH6._settings().fx.trail, "snow", "трейл поменяли в Minify после копирования кода");
  assert.strictEqual(DH6._settings().ui.accent, "#ff00aa", "остальное из кода");
  assert.strictEqual(DH6._settings().timers.lotus.on, true, "пресет «всё» из кода");

  // испорченный код: стандартные настройки + Minify, в меню видно, что не так
  W6.win.DeleteAsync(); runWall(0.3);
  for (const k of Object.keys(sharedUI)) delete sharedUI[k];
  const W7 = makeHud();
  W7.defaults.text = DEFAULTS_TEXT + ";cfg=" + bad;
  const DH7 = startInstance(W7.hud);
  runWall(0.5);
  assert.strictEqual(DH7._settings().ui.accent, "#5b8cff", "плохой код не применён");
  assert.strictEqual(DH7._code().err, "код обрезан или с опечаткой");
  assert.match(DH7._storeText(), /код не подошёл/);
  W7.win.DeleteAsync(); runWall(0.3);

  // авто-принятие тоже читает код: выключено в коде, в Minify включено и не менялось
  const Z = JSON.parse(JSON.stringify(X)); Z.accept = { on: false, delay: 9 };
  const cz = enc(Z, base);
  let ra = acceptRun("on=True;delay=5;cfg=" + cz, null);
  assert.strictEqual(ra.A._state().cfg.on, false, "авто-принятие выключено кодом");
  assert.strictEqual(ra.A._state().cfg.from, "код настроек");
  Z.accept.on = true;
  ra = acceptRun("on=True;delay=5;cfg=" + enc(Z, base), null);
  assert.strictEqual(ra.A._state().cfg.delay, 9, "задержка из кода");
  ra = acceptRun("on=True;delay=1;cfg=" + enc(Z, base), null);
  assert.strictEqual(ra.A._state().cfg.delay, 1, "задержку поменяли в Minify после кода: главнее Minify");
  ra = acceptRun("on=True;delay=5;cfg=DH1oops", null);
  assert.strictEqual(ra.A._state().cfg.delay, 5, "плохой код не ломает авто-принятие");
  if (lastPopup) { lastPopup.DeleteAsync(); lastPopup = null; }
  dispatched.length = 0;
}

// ---------------- режим и герой ----------------
{
  for (const k of Object.keys(sharedUI)) delete sharedUI[k];
  const W8 = makeHud();
  const DH8 = startInstance(W8.hud);
  runWall(0.5);
  // класс Турбо на окне выше HUD, класс All Pick на ребёнке HUD: Турбо главнее
  W8.win.classes.add("DOTA_GAMEMODE_TURBO");
  W8.elements.classes.add("DOTA_GAMEMODE_ALL_DRAFT");
  runWall(2.5);
  assert.strictEqual(DH8._match().mode.id, "TURBO", "Турбо найден: " + JSON.stringify(DH8._match().mode));
  assert.strictEqual(DH8._match().mode.where, "DotaHud");
  assert.ok(DH8._turbo().on && DH8._turbo().src === "класс HUD");
  W8.win.classes.delete("DOTA_GAMEMODE_TURBO");
  runWall(2.5);
  assert.strictEqual(DH8._match().mode.id, "ALL_DRAFT", "класс на ребёнке HUD тоже находится");
  assert.ok(!DH8._turbo().on);

  // класс говорит All Pick, а пассивного золота вдвое больше: Турбо
  passiveRate = 3;
  gameState = 10; clock = 0.5;
  runWall(0.2);
  run(50);
  assert.ok(DH8._passive().rates.length >= 3, "замеры золота: " + JSON.stringify(DH8._passive()));
  assert.ok(DH8._turbo().on, "Турбо по золоту: " + DH8._turbo().src);
  assert.match(DH8._turbo().src, /пассивное золото ×2 \(класс HUD: All Pick\)/);
  assert.strictEqual(DH8._modeText(), "Турбо");

  // класса нет, золото обычное (1,5 в секунду), а в одном отрезке игрок подобрал руну
  W8.elements.classes.delete("DOTA_GAMEMODE_ALL_DRAFT");
  passiveRate = 1.5;
  clock = 0.5;                                   // часы назад: новый матч
  runWall(2.5);
  run(25);
  earnedBonus = 300;                             // руна богатства
  run(55);
  assert.ok(DH8._match().mode === null, "классов режима нет");
  assert.ok(!DH8._turbo().on && DH8._turbo().src === "пассивное золото", "обычная игра по золоту: " + DH8._turbo().src);
  assert.ok(Math.abs(DH8._passive().est - 1.5) < 0.15, "оценка близка к пассивному золоту: " + DH8._passive().est);

  // класса нет, золото Турбо, ластхиты не мешают
  passiveRate = 3; earnedBonus = 0;
  clock = 0.5;
  runWall(2.5);
  run(70, () => { if (Math.abs(clock % 7) < 0.05) { me.lh++; earnedBonus += 40; } });
  assert.ok(DH8._turbo().on && DH8._turbo().src === "пассивное золото ×2", "Турбо по золоту: " + DH8._turbo().src);
  passiveRate = null; earnedBonus = 0;

  // герой: игра его не называет, портрет показывает крипа — находим в списке героев
  heroApi = "list";
  assert.strictEqual(DH8._myHero(), heroEnt, "герой из списка героев");
  assert.strictEqual(DH8._heroSrc(), "список героев");
  // и даже без Entities.IsValidEntity
  const isValid = Entities.IsValidEntity;
  Entities.IsValidEntity = undefined;
  assert.strictEqual(DH8._myHero(), heroEnt, "герой найден без IsValidEntity");
  Entities.IsValidEntity = isValid;
  heroApi = "normal";
  assert.strictEqual(DH8._myHero(), heroEnt);
  assert.strictEqual(DH8._heroSrc(), "HeroEntityIndex");


  // ---- как в обычном матче: Game.* про игроков пуст, карта «start», IsValidEntity всегда «нет» ----
  gameApi = "vanilla";
  clock = 0.5; gameState = 10;
  runWall(2.5);
  run(20);
  assert.strictEqual(DH8._myHero(), heroEnt, "герой найден, хотя IsValidEntity отвечает «нет»: " + DH8._heroSrc());
  assert.strictEqual(DH8._heroSrc(), "HeroEntityIndex");
  assert.strictEqual(DH8._match().players, 10, "игроки посчитаны через Players.IsValidPlayerID");
  assert.strictEqual(DH8._match().mapKind, "dota", "карта «start» — не кастомка");
  assert.strictEqual(DH8._match().team, 2);
  assert.ok(DH8._enemies()[101] && DH8._enemies()[102], "враги в списке, хотя IsValidEntity отвечает «нет»");
  // игра не называет сущность героя и список героев пуст: находим по имени выбранного героя
  heroApi = "list"; heroListEmpty = true;
  assert.strictEqual(DH8._myHero(), heroEnt, "герой по имени: " + DH8._heroSrc());
  assert.strictEqual(DH8._heroSrc(), "по имени героя");
  // Entities не отвечают совсем: сущности нет, но кто ты — видно по выбору героя
  const saveEnt = Object.assign({}, Entities);
  for (const k of Object.keys(Entities)) Entities[k] = () => { throw new Error("нет доступа"); };
  assert.strictEqual(DH8._myHero(), -1);
  assert.strictEqual(DH8._heroSrc(), "выбран, но сущность не найдена");
  DH8._toggleMenu();
  W8.hud.FindChildTraverse("DotaHelperTab_home").events.onactivate();
  runWall(0.3);
  const homeText = allPanels.filter(p => p.valid && p.type === "Label" && isInside(p, W8.hud)).map(p => p.text).join("\n");
  assert.ok(/juggernaut \(данных героя игра не даёт\)/.test(homeText), "на главной видно выбранного героя");
  assert.ok(/выбран: npc_dota_hero_juggernaut · id 8 · команда 2/.test(homeText), "проверка API на экране:\n" + homeText.split("\n").filter(t => /^(игрок|выбран|HeroEntity|портрет|героев|игроки):/.test(t) || /^HeroEntity/.test(t)).join("\n"));
  assert.ok(/HeroEntityIndex -1 · IsValidEntity ошибка/.test(homeText), "видно, что Entities не отвечает");
  assert.ok(/игроки: GetAllPlayerIDs 0 шт · IsValidPlayerID 10 · PlayerInfo нет · карта ошибка|игроки: GetAllPlayerIDs 0 шт · IsValidPlayerID 10 · PlayerInfo нет · карта start/.test(homeText), "игроки в проверке API");
  DH8._toggleMenu();
  Object.assign(Entities, saveEnt);
  heroApi = "normal"; heroListEmpty = false; gameApi = "custom";
  // отчёт в консоль
  const before = msgs.length;
  DH8._dumpDiag("тест");
  const rep = msgs.slice(before);
  assert.ok(/^\[DotaHelper\] отчёт \(тест\) · v/.test(rep[0]) && rep.some(m => /^\[DotaHelper\] · герой: HeroEntityIndex=5 npc_dota_hero_juggernaut/.test(m)),
    "отчёт: " + rep.join(" | "));
  W8.win.DeleteAsync(); runWall(0.3);
}


// ---------------- как на скриншоте из обычного матча ----------------
// Entities.* молчат совсем (IsValidEntity «нет», имени нет, героев на карте 0), работают Players.*
// и панели HUD: нижняя панель своего героя, верхняя панель с таймерами возрождения и полоски
// здоровья над героями (DOTAHUDHeroHealthBars).
{
  const W9 = makeHud();
  // нижняя панель
  const lower = new Panel("Panel", W9.hud, "lower_hud");
  function abilityPanel(parent, id, name, cls, item) {
    const p = new Panel("DOTAAbilityPanel", parent, id);
    const btn = new Panel("DOTAAbilityButton", p, "AbilityButton");
    const img = new Panel(item ? "DOTAItemImage" : "DOTAAbilityImage", btn, item ? "ItemImage" : "AbilityImage");
    if (item) img.itemname = name; else img.abilityname = name;
    const cdp = new Panel("Panel", btn, "Cooldown");
    const timer = new Panel("Label", cdp, "CooldownTimer");
    const charges = new Panel("Label", p, "ItemCharges");
    (cls || []).forEach(c => p.classes.add(c));
    return { p, img, timer, charges };
  }
  const abil = new Panel("DOTAAbilityList", lower, "abilities");
  abilityPanel(abil, "Ability0", "juggernaut_blade_fury", ["AbilityMaxLevel4"]);
  const ward = abilityPanel(abil, "Ability1", "juggernaut_healing_ward", ["AbilityMaxLevel4", "no_level"]);
  abilityPanel(abil, "Ability2", "juggernaut_blade_dance", ["AbilityMaxLevel4", "is_passive"]);
  const omni = abilityPanel(abil, "Ability3", "juggernaut_omni_slash", ["AbilityMaxLevel3"]);
  const inv = new Panel("DOTAInventory", lower, "inventory");
  const list1 = new Panel("Panel", inv, "inventory_list"), list2 = new Panel("Panel", inv, "inventory_list2");
  const midasP = abilityPanel(list1, "inventory_slot_0", "item_hand_of_midas", [], true);
  const bkbP = abilityPanel(list1, "inventory_slot_1", "item_black_king_bar", [], true);
  abilityPanel(list1, "inventory_slot_2", "", ["no_item"], true);
  for (let i = 3; i < 6; i++) abilityPanel(list2, "inventory_slot_" + i, "", ["no_item"], true);
  const tpP = abilityPanel(lower, "inventory_tpscroll_slot", "item_tpscroll", [], true);
  tpP.charges.text = "2";
  abilityPanel(lower, "inventory_neutral_slot", "", ["no_item"], true);
  // своя полоска канала (ТП, заклинания): скрыта, пока канала нет
  const chanBar = new Panel("DOTAChannelBar", W9.hud, "ChannelBar");
  chanBar.classes.add("Hidden");
  const chanBox = new Panel("Panel", chanBar, "ChannelProgressContainer"); chanBox.w = 300;
  const chanFill = new Panel("Panel", chanBox, "ChannelBarProgress"); chanFill.w = 0;
  const hm = new Panel("DOTAHealthMana", lower, "health_mana");
  const hpLabel = new Panel("Label", hm, "HealthLabel");
  hpLabel.text = "640 / 1000";
  // верхняя панель
  const topRad = new Panel("Panel", W9.hud, "TopBarRadiantPlayersContainer"), topDire = new Panel("Panel", W9.hud, "TopBarDirePlayersContainer");
  const slot = {};
  for (let pid = 0; pid < 10; pid++) {
    const sl = new Panel("DOTATopBarPlayer", pid < 5 ? topRad : topDire, (pid < 5 ? "RadiantPlayer" : "DirePlayer") + pid);
    // у одного слота портрет лежит глубже, в обёртке (как SlantedContainerPanel в игре)
    const wrap = pid === 9 ? new Panel("Panel", sl, "SlantedContainerPanel") : sl;
    const img = new Panel("DOTAHeroImage", wrap, "HeroImage");
    img.heroname = heroByPid[pid].replace("npc_dota_hero_", pid === 9 ? "" : "npc_dota_hero_");
    const rt = new Panel("Panel", sl, "RespawnTimer");
    slot[pid] = { sl, wrap, label: new Panel("Label", rt, "RespawnTimerLabel") };
  }
  // полоски здоровья над героями: где-то в окне, не в HUD, и за тысячами других панелей
  // (раньше поиск останавливался на 6000 панелях)
  const filler = new Panel("Panel", W9.win, "DashboardMock");
  for (let i = 0; i < 70; i++) { const f = new Panel("Panel", filler, ""); for (let j = 0; j < 100; j++) new Panel("Label", f, ""); }
  const hbRoot = new Panel("DOTAHUDHeroHealthBars", new Panel("Panel", new Panel("Panel", W9.win, "Overlay"), ""), "");
  function healthBar(name, cls, x, y, hp, max) {
    const b = new Panel("Panel", hbRoot, "");
    ["HeroHealthBar"].concat(cls).forEach(c => b.classes.add(c));
    const bg = new Panel("Panel", b, "HealthBarBG");
    const nl = new Panel("Label", bg, "NameLabel"); nl.text = name;
    const fg = new Panel("Panel", b, "HealthBarFG"), cont = new Panel("Panel", fg, "HPBarContainer");
    const hpb = new Panel("ProgressBar", cont, "HPBar"); hpb.value = hp; hpb.max = max;
    b.pos = { x, y }; b.w = 210; b.h = 105;
    return b;
  }
  const myBar = healthBar("", ["FriendlyTeam", "LocalPlayer"], 2100, 1180, 640, 1000);
  const axeBar = healthBar("AxePlayer", ["EnemyTeam"], 1300, 700, 820, 1300);
  const linaBar = healthBar("LinaPlayer", ["EnemyTeam", "Hidden"], 40, 600, 500, 700);

  // Entities слепые
  const saveEnt9 = Object.assign({}, Entities);
  for (const k of Object.keys(Entities)) Entities[k] = () => undefined;
  Object.assign(Entities, { IsValidEntity: () => false, GetUnitName: () => "", GetAllHeroEntities: () => [],
    GetAllEntitiesByClassname: () => [], GetAllBuildingEntities: () => [], GetAllCreatureEntities: () => [], GetPlayerOwnerID: () => -1 });
  gameApi = "custom"; clock = 0.5; gameState = 10; screenWorld = true; ultState = 40;
  for (const k of Object.keys(respawnByPid)) delete respawnByPid[k];
  levelByPid[5] = 5; me.respawn = 0;
  const DH9 = startInstance(W9.hud);
  const S9 = DH9._settings();
  Object.assign(S9.hero, { lowHp: 30, ult: true, items: true, itemMinCd: 25, midas: true, tp: true, tpEvery: 60, skillPoints: true, death: true,
    killSound: "coins", deathSound: "stinger", respawnSound: "ready" });
  Object.assign(S9.enemies, { list: true, listMode: "all", lastSeen: true, advantage: true, lvl6: true, forget: 180 });
  Object.assign(S9.world, { on: true, enemies: true, allies: true, self: false, hpNum: true });
  S9.timers.lotus.on = true; S9.sound = true;
  W9.win.classes.add("DOTA_GAMEMODE_TURBO");
  runWall(0.5, () => {});
  const cards9 = new Set();
  const step9 = (until, fn) => run(until, () => { if (fn) fn(); DH9._cards().forEach(c => cards9.add(c.key + " " + c.title)); });
  const has9 = (re) => [...cards9].some(k => re.test(k));
  step9(3);
  // карта «dota» -> «start» с идущими часами: это не новый матч
  gameApi = "vanilla";
  step9(6);
  assert.notStrictEqual(DH9._match().lastReset, "другая карта", "смена «dota» на «start» не сбрасывает матч");
  assert.strictEqual(DH9._myHero(), -1, "Entities слепые: сущности героя нет");
  assert.strictEqual(DH9._hero().snap.src, "HUD", "данные героя из нижней панели HUD");
  assert.ok(DH9._match().mode && DH9._match().mode.id === "TURBO");

  // список игроков и окно «Враги»
  const R9 = DH9._roster();
  assert.strictEqual(R9.list.length, 10, "10 игроков в списке");
  assert.strictEqual(R9.by[5].name, "Axe");
  assert.strictEqual(R9.by[5].level, 5);
  assert.ok(R9.top.found && R9.top.slots === 10, "верхняя панель найдена: " + JSON.stringify(R9.top && R9.top.slots));
  const rows = () => DH9._enemyRows();
  assert.deepStrictEqual(Array.from(rows().map(r => r.name)), ["Axe", "Lina", "zuus", "tinker", "slark"], "в окне все враги по порядку");
  const enemyWin = W9.hud.FindChildTraverse("DotaHelperMissing");
  const winText = () => allPanels.filter(p => p.valid && p.type === "Label" && isInside(p, enemyWin) && p.parent.style.visibility !== "collapse").map(p => p.text);
  assert.ok(winText().includes("Axe") && winText().includes("ур. 5 · на виду"), "окно «Враги»: " + winText().join("|"));
  assert.strictEqual(enemyWin.children[0].children.find(c => c.type === "Label").text, "ВРАГИ");

  // полоски над героями: Axe на экране, своя позиция из своей полоски
  const hb = DH9._hb();
  assert.ok(hb.root === hbRoot, "панель полосок найдена");
  assert.ok(hb.scanned > 7000, "поиск прошёл больше 7000 панелей: " + hb.scanned);
  assert.strictEqual(hb.bars.length, 2, "видно 2 полоски (Lina скрыта): " + hb.bars.length);
  assert.strictEqual(hb.bars.find(b => b.enemy).pid, 5, "полоска врага сопоставлена с Axe по имени игрока");
  const ax = () => DH9._enemies().p5;
  assert.ok(ax().seen && ax().zone === "mid", "Axe виден на миде: " + JSON.stringify({ seen: ax().seen, zone: ax().zone, why: ax().why }));
  assert.ok(DH9._myPos(), "своя позиция из своей полоски");
  assert.ok(DH9._hpNums().shown >= 1, "число HP над полоской врага");
  assert.ok(allPanels.some(p => p.valid && p.type === "Label" && p.text === "820" && isInside(p, W9.hud)), "над Axe число 820");

  // Axe ушёл в туман посреди экрана: серая иконка на миникарте и секундомер в окне
  axeBar.classes.add("Hidden");
  step9(11);
  assert.ok(!ax().seen && ax().why === "ушёл в туман", "Axe в тумане: " + ax().why);
  assert.ok(ax().mk && ax().mk.box.style.visibility === "visible", "серая иконка Axe на миникарте");
  assert.ok(/^[45]с$/.test(rows()[0].time) && rows()[0].sub === "ур. 5 · мид", "строка Axe: " + JSON.stringify(rows()[0]));
  // Lina показалась у края экрана и ушла за край: метки нет
  linaBar.classes.delete("Hidden");
  step9(12);
  assert.ok(DH9._enemies().p6.seen, "Lina у края экрана видна");
  linaBar.classes.add("Hidden");
  step9(14);
  assert.ok(DH9._enemies().p6.why === "ушёл с экрана" && DH9._enemies().p6.lastSeenClock === null, "ушла за край экрана: места нет");
  // Axe снова на экране, камеру перебросили кликом по миникарте: это не туман
  axeBar.classes.delete("Hidden");
  step9(15);
  camPos = [5000, 5000, 0];
  axeBar.classes.add("Hidden");
  step9(16);
  assert.strictEqual(ax().why, "ушёл с экрана", "прыжок камеры — не туман");
  camPos = [0, 0, 0];

  // «Добей»: у видимого Axe мало HP — красная метка с числом HP и карточка
  const axeHp = axeBar.FindChildTraverse("HPBar");
  const shownText = (t) => allPanels.some(p => p.valid && p.type === "Label" && p.text === t && isInside(p, W9.hud) &&
    p.parent.style.opacity !== "0" && p.style.opacity !== "0");
  axeBar.classes.delete("Hidden");
  S9.enemies.lethalNote = true;
  axeHp.value = 180;
  step9(16.3);
  assert.strictEqual(DH9._lethal().shown, 1, "Axe с 180 HP помечен");
  assert.ok(shownText("ДОБЕЙ") && shownText("180 HP"), "метка «ДОБЕЙ» и HP");
  assert.ok(has9(/^lethal_p5 Добей: Axe$/), "карточка «Добей»: " + [...cards9].filter(k => /lethal/.test(k)).join("|"));
  axeHp.value = 820;
  step9(16.5);
  assert.strictEqual(DH9._lethal().shown, 0, "HP выше порога — метки нет");
  // порог в процентах: 300 из 1300 — это 23 %
  S9.enemies.lethalHp = 0; axeHp.value = 300;
  step9(16.7);
  assert.strictEqual(DH9._lethal().shown, 1, "23 % ≤ 25 %");
  S9.enemies.lethalPct = 20;
  step9(16.9);
  assert.strictEqual(DH9._lethal().shown, 0, "23 % > 20 %");
  S9.enemies.lethal = false; S9.enemies.lethalPct = 5;
  step9(17.0);
  assert.strictEqual(DH9._lethal().shown, 0, "выключено");
  Object.assign(S9.enemies, { lethal: true, lethalPct: 25, lethalHp: 250, lethalNote: false });
  axeHp.value = 820;

  // рамки вокруг полосок: видно, чья полоска и как её узнали
  S9.enemies.debugBars = true;
  step9(17.2);
  const dbgText = () => allPanels.filter(p => p.valid && p.type === "Label" && /→/.test(p.text) && isInside(p, W9.hud) && p.style.opacity === "1").map(p => p.text);
  assert.ok(dbgText().includes("враг «AxePlayer» → Axe (ник)"), "рамка Axe: " + dbgText().join(" | "));
  assert.ok(dbgText().some(t => /^ты → .+ \(твоя\)$/.test(t)), "рамка своей полоски: " + dbgText().join(" | "));
  // ник с другим регистром, пробелами и невидимым символом — всё равно Lina
  const linaName = linaBar.FindChildTraverse("NameLabel");
  linaName.text = "  linaplayer\u200b ";
  linaBar.classes.delete("Hidden");
  step9(17.4);
  assert.strictEqual(DH9._hb().bars.find(b => b.name === "linaplayer\u200b").pid, 6, "ник без регистра и пробелов");
  linaBar.classes.add("Hidden"); linaName.text = "LinaPlayer";
  // полоска без ника: узнаём, когда ты выделил этого врага (портрет показывает его героя)
  const zuusBar = healthBar("", ["EnemyTeam"], 1600, 650, 400, 900);
  step9(17.6);
  const zb = () => DH9._hb().bars.find(b => b.p === zuusBar);
  assert.strictEqual(zb().pid, -1, "без ника и выделения полоска не узнана");
  assert.ok(dbgText().includes("враг → не узнан"), "рамка неузнанной полоски: " + dbgText().join(" | "));
  portraitUnit = 3007;
  step9(17.8);
  assert.strictEqual(zb().pid, 7, "узнали по выделению");
  assert.strictEqual(zb().how, "выделение");
  portraitUnit = null;
  step9(18.0);
  assert.strictEqual(zb().pid, 7, "полоску запомнили");
  assert.ok(DH9._enemies().p7.seen, "Zeus виден по своей полоске");
  zuusBar.classes.add("Hidden");
  S9.enemies.debugBars = false;
  // Axe снова уходит с экрана прыжком камеры, как было до этих проверок
  camPos = [5000, 5000, 0];
  axeBar.classes.add("Hidden");
  step9(18.2);
  camPos = [0, 0, 0];
  assert.strictEqual(ax().why, "ушёл с экрана");
  assert.strictEqual(DH9._dbg().shown, 0, "рамки выключены");

  // эффекта вокруг своего героя больше нет (убран по просьбе)
  assert.ok(!("aura" in S9.hero) && !("auraColor" in S9.hero), "настроек эффекта героя нет");
  [18.3, 18.4, 18.5, 18.6, 18.7, 18.8].forEach(t => step9(t));
  assert.ok(!W9.hud.FindChildTraverse("DHc_hero_aura"), "в меню нет выбора эффекта");

  // свой ТП: выбрал цель (у ячейки ТП класс is_active) и кликнул по земле; потом пошёл канал
  const T9 = () => DH9._tpd();
  const tpVis = (id) => { const p = W9.hud.FindChildTraverse(id); return !!p && p.style.opacity === "1"; };
  tpP.p.classes.add("is_active");
  cursor[0] = 2160; cursor[1] = 405;                         // правый верх экрана
  step9(18.9);
  mouse[0] = true; step9(19.0); mouse[0] = false;
  tpP.p.classes.delete("is_active");
  assert.ok(T9().dest && T9().how === "клик" && T9().dest[3] === "земля", "место ТП по клику: " + JSON.stringify(T9().dest));
  assert.ok(Math.abs(T9().dest[0] - 4000) < 1 && Math.abs(T9().dest[1] - 4000) < 1, "клик в точке мира 4000 4000");
  tpP.p.classes.add("in_cooldown"); chanBar.classes.delete("Hidden"); chanFill.w = 30;
  step9(19.3);
  assert.ok(T9().active, "ТП идёт");
  assert.ok(tpVis("DotaHelperTpDest"), "кольцо на миникарте");
  assert.ok(tpVis("DotaHelperTpBar"), "полоска «ТП сюда» на земле");
  chanFill.w = 150;
  step9(19.6);
  assert.ok(T9().rem > 0 && T9().rem < 3, "осталось меньше 3 с: " + T9().rem);
  chanBar.classes.add("Hidden");
  step9(19.7);
  assert.ok(!T9().active && !tpVis("DotaHelperTpDest") && !tpVis("DotaHelperTpBar"), "ТП закончился — меток нет");
  tpP.p.classes.delete("in_cooldown");
  // быстрое применение: клика нет, курсор на миникарте в момент начала ТП
  cursor[0] = 30 + 150; cursor[1] = 1290 + 150;              // центр миникарты
  step9(19.8);
  tpP.p.classes.add("in_cooldown"); chanBar.classes.delete("Hidden"); chanFill.w = 10;
  step9(19.9);
  assert.ok(T9().active && T9().how === "курсор" && T9().dest[3] === "миникарта", "место ТП по курсору на миникарте: " + JSON.stringify(T9().dest));
  const b9 = DH9._bounds();
  assert.ok(Math.abs(T9().dest[0] - (b9.minX + b9.maxX) / 2) < 50 && Math.abs(T9().dest[1] - (b9.minY + b9.maxY) / 2) < 50, "центр миникарты — центр карты");
  chanBar.classes.add("Hidden"); tpP.p.classes.delete("in_cooldown");
  cursor[0] = -1; cursor[1] = -1;
  step9(19.95);

  // свой герой по нижней панели: ульта (API), BKB откатился, Мидас, ТП, очко навыка, малое HP
  step9(20);
  ultState = 0;
  step9(21);
  assert.ok(has9(/^ult@/), "ульта готова по GetPlayerUltimateStateOrTime");
  bkbP.p.classes.add("in_cooldown"); bkbP.timer.text = "60";
  step9(24);
  bkbP.timer.text = "57";
  step9(26);
  bkbP.p.classes.delete("in_cooldown"); bkbP.timer.text = "";
  step9(27);
  assert.ok(has9(/^itemh:item_black_king_bar@\d+ Готов: Black King Bar$/), "BKB откатился: " + [...cards9].join(" | "));
  assert.ok(has9(/^midas@/), "Мидас простаивает");
  hpLabel.text = "100 / 1000";
  step9(28);
  assert.strictEqual(DH9._hero().lowHp, 10, "малое HP из подписи HealthLabel");
  hpLabel.text = "640 / 1000";
  ward.p.classes.add("could_level_up");
  step9(42);
  assert.ok(has9(/^sp@\d+ Очко навыка не вложено/), "очко навыка по классу could_level_up");
  ward.p.classes.delete("could_level_up");
  // ульта по панели, когда API молчит
  ultState = undefined;
  omni.p.classes.add("in_cooldown");
  step9(44);
  omni.p.classes.delete("in_cooldown");
  step9(46);
  assert.strictEqual([...cards9].filter(k => /^ult@/.test(k)).length, 2, "ульта по панели способностей");
  // выбран курьер: панель показывает не героя, события предметов не срабатывают
  portraitUnit = 777;
  bkbP.p.classes.add("in_cooldown"); bkbP.timer.text = "80";
  hpLabel.text = "50 / 1000";                                  // это HP курьера, не героя
  step9(48);
  assert.strictEqual(DH9._hero().lowHp, 0, "HP выбранного курьера не включает красную рамку");
  hpLabel.text = "640 / 1000";
  bkbP.p.classes.delete("in_cooldown");
  step9(50);
  assert.strictEqual([...cards9].filter(k => /^itemh:/.test(k)).length, 1, "панель курьера не путается с героем");
  assert.strictEqual(DH9._hero().snap.mine, false);
  portraitUnit = null;
  // ТП кончился
  tpP.p.classes.add("no_item"); tpP.img.itemname = "";
  step9(100);
  assert.ok(has9(/^tp@/), "нет телепорта по пустому слоту ТП");
  // игра не отдаёт имена предметов: про ТП ничего не известно, ложного «Нет телепорта» нет
  tpP.p.classes.delete("no_item");
  const savedNames = [midasP, bkbP].map(x => x.img.itemname);
  midasP.img.itemname = ""; bkbP.img.itemname = "";
  step9(101);
  assert.strictEqual(DH9._hero().snap.tp, null, "без имён предметов ТП неизвестен");
  midasP.img.itemname = savedNames[0]; bkbP.img.itemname = savedNames[1];
  // Турбо: лотосы каждые 1,5 минуты
  assert.ok(has9(/^lotus@90 /), "лотос в 1:30 в Турбо: " + [...cards9].filter(k => /lotus/.test(k)).join(","));

  // убийство, смерть и возрождение: звуки
  sounds.length = 0;
  me.kills += 1;
  step9(102);
  assert.ok(sounds.includes("General.Coins"), "звук убийства: " + sounds.join(","));
  me.deaths += 1; me.respawn = 20;
  step9(104);
  assert.ok(sounds.includes("ui.death_stinger"), "звук смерти: " + sounds.join(","));
  assert.ok(has9(/^death@/), "карточка смерти");
  me.respawn = 0;
  step9(105);
  assert.ok(sounds.includes("Stinger.MatchReady"), "звук возрождения: " + sounds.join(","));
  S9.hero.respawnSound = "off"; me.respawn = 5; step9(106); me.respawn = 0; sounds.length = 0; step9(106.5);
  assert.ok(!sounds.includes("Stinger.MatchReady"), "звук возрождения выключается");

  // враги: 6 уровень, двое мертвы (один — только по верхней панели), перевес 5 на 3
  levelByPid[5] = 6;
  step9(107);
  assert.ok(has9(/^elvl6_5 У врага 6 уровень: Axe$/), "6 уровень у врага");
  respawnByPid[7] = 30;
  slot[8].sl.classes.add("Dead"); slot[8].label.text = "25";
  step9(108);
  assert.ok(R9.by[8].dead && R9.by[8].respawn === 25, "мёртв по верхней панели: " + JSON.stringify(R9.by[8]));
  assert.ok(has9(/^adv@\d+ Перевес: 5 на 3$/), "перевес: " + [...cards9].filter(k => /adv|dis/.test(k)).join(","));
  const tinker = rows().find(r => r.name === "tinker");
  assert.ok(tinker.dead && tinker.time === "0:25" && /мёртв/.test(tinker.sub), "Tinker мёртв, таймер возрождения: " + JSON.stringify(tinker));
  delete respawnByPid[7]; slot[8].sl.classes.delete("Dead"); slot[8].label.text = "";
  step9(109);
  // режим окна «только мёртвые и пропавшие»
  // (у Slark класс Dead на обёртке портрета, имя героя в слоте без префикса npc_dota_hero_)
  S9.enemies.listMode = "missing";
  slot[9].wrap.classes.add("Dead"); slot[9].label.text = "12";
  step9(110);
  assert.deepStrictEqual(Array.from(rows().map(r => r.name)), ["slark"], "только мёртвые и пропавшие: " + rows().map(r => r.name));
  assert.strictEqual(rows()[0].time, "0:12");
  slot[9].wrap.classes.delete("Dead"); slot[9].label.text = ""; S9.enemies.listMode = "all";

  // обычный матч: кто из врагов на виду — по значкам героев, которые игра показывает при зажатом Alt
  const heroInd = new Panel("DOTAHUDHeroIndicators", W9.hud, "HeroIndicators");
  heroInd.pos = { x: 390, y: 135 }; heroInd.w = 2100; heroInd.h = 1200;   // 1400x800 при масштабе 1.5, центр 1440 735
  const indIcon = (hero, cls, dx, dy) => {
    const c = new Panel("DOTAHeroImage", heroInd, ""); c.classes.add(cls); c.heroname = hero; c.w = 48; c.h = 48;
    c.pos = { x: 1440 + dx * 1050 - 24, y: 735 + dy * 600 - 24 };
    return c;
  };
  const li = () => DH9._enemies().p6;
  const linaInd = indIcon("npc_dota_hero_lina", "enemy", 0.8, 0);   // справа, середина круга значков
  indIcon("npc_dota_hero_pudge", "ally", -0.7, 0);
  camPos = [0, 0, 0];
  step9(111);
  assert.ok(!li().seen, "без Alt значки не читаются");
  const altHint9 = allPanels.find(p => p.valid && p.type === "Label" && isInside(p, W9.hud) && /держи Alt|Alt зажат/.test(p.text));
  assert.ok(!altHint9 || altHint9.style.visibility === "collapse", "полоски игры работают — подсказки про Alt в окне нет");
  mods.alt = true;
  step9(111.5);
  assert.ok(li().seen && li().why === "значок при Alt", "Lina на виду по значку: " + li().why);
  assert.ok(Math.abs(li().lastSeenPos[0] - 2500) < 30 && Math.abs(li().lastSeenPos[1]) < 30, "примерное место Lina: 2500 вправо от центра экрана: " + li().lastSeenPos);
  assert.strictEqual(DH9._af().icons.length, 2, "значков два, союзник не считается врагом");
  linaInd.DeleteAsync();
  step9(112);
  assert.ok(!li().seen && li().why === "ушёл в туман (Alt)" && li().lastSeenClock !== null, "значок пропал при Alt — Lina в тумане: " + li().why);
  step9(113);
  assert.ok(li().mk && li().mk.box.style.visibility === "visible", "иконка Lina на миникарте");
  // значок у самого края круга (враг подошёл к экрану) пропал — это не туман
  const linaNear = indIcon("npc_dota_hero_lina", "enemy", 0.6, 0);
  step9(113.5);
  assert.ok(li().seen);
  linaNear.DeleteAsync();
  step9(114);
  assert.ok(li().why === "значок пропал" && li().lastSeenClock === null, "у края круга — просто не знаем: " + li().why);
  // Alt отпустили — тоже не туман
  const linaAgain = indIcon("npc_dota_hero_lina", "enemy", 0.8, 0.3);
  step9(114.5);
  assert.ok(li().seen);
  mods.alt = false;
  step9(115);
  assert.ok(li().why === "Alt отпущен" && li().lastSeenClock === null, "Alt отпущен: " + li().why);
  linaAgain.DeleteAsync();

  // проверка API на главной
  DH9._toggleMenu();
  W9.hud.FindChildTraverse("DotaHelperTab_home").events.onactivate();
  runWall(0.3);
  const home9 = allPanels.filter(p => p.valid && p.type === "Label" && isInside(p, W9.hud)).map(p => p.text).join("\n");
  assert.ok(/враги: 5 шт · уровни 6,\d,\d,\d,\d · мертвы 0/.test(home9), "строка про врагов:\n" + home9.split("\n").filter(t => /^враги/.test(t)).join("\n"));
  assert.ok(/верхняя панель: слотов 10 · мёртвых 0 · ульта \(API\) нет/.test(home9), "строка про верхнюю панель");
  assert.ok(/нижняя панель: способностей 4 \(ульта juggernaut_omni_slash\) · предметов 2 · ТП нет · HP 640\/1000/.test(home9),
    "строка про нижнюю панель:\n" + home9.split("\n").filter(t => /^нижняя/.test(t)).join("\n"));
  assert.ok(/полоски над героями: панель найдена · всего \d+ · видно 1 \(врагов 0\)/.test(home9), "строка про полоски: " + home9.split("\n").filter(t => /^полоски/.test(t)).join(""));
  assert.ok(/из нижней панели HUD/.test(home9), "«Данные героя» на главной");
  assert.ok(/значки при Alt: панель есть · Alt не зажат · значков 0/.test(home9), "строка про значки Alt: " + home9.split("\n").filter(t => /^значки/.test(t)).join(""));
  // значения справа не обрезаются: ширина по остатку строки, перенос строк
  const kvVal = allPanels.find(p => p.valid && p.type === "Label" && p.text === "из нижней панели HUD" && isInside(p, W9.hud));
  assert.strictEqual(kvVal.style.width, "fill-parent-flow(1.0)");
  assert.strictEqual(kvVal.parent.children[0].style.width, "46%");
  // выбор звука в меню сразу проигрывает его
  W9.hud.FindChildTraverse("DotaHelperTab_hero").events.onactivate();
  runWall(0.2);
  sounds.length = 0;
  W9.hud.FindChildTraverse("DHc_hero_killSound").events.onactivate();
  runWall(0.1);
  W9.hud.FindChildTraverse("DHopt_trophy").events.onactivate();
  runWall(0.1);
  assert.strictEqual(S9.hero.killSound, "trophy");
  assert.ok(sounds.includes("ui.trophy_levelup"), "выбранный звук проигран: " + sounds.join(","));
  sounds.length = 0;
  W9.hud.FindChildTraverse("DotaHelperSndDeath").events.onactivate();
  assert.ok(sounds.includes("ui.death_stinger"), "кнопка «Смерть» проигрывает звук смерти");
  // любой звук в любом списке: свой звук мода на смерть — событие старого звука игры, собранного из WAV мода
  W9.hud.FindChildTraverse("DHc_hero_deathSound").events.onactivate();
  runWall(0.1);
  const optIds = ["off", "old_god", "subo", "eaolw", "coins", "stinger", "ready", "bell"];
  optIds.forEach(id => assert.ok(W9.hud.FindChildTraverse("DHopt_" + id), "в списке смерти есть " + id));
  assert.strictEqual(W9.hud.FindChildTraverse("DHopt_old_god").style.width, "50%", "длинный список в две колонки");
  sounds.length = 0;
  W9.hud.FindChildTraverse("DHopt_old_god").events.onactivate();
  runWall(0.1);
  assert.strictEqual(S9.hero.deathSound, "old_god");
  assert.deepStrictEqual(sounds.filter(n => n !== "General.ButtonClick"), ["ui.crafting_pulse"], "свой звук «старый бог» — событие ui.crafting_pulse");
  assert.ok(!W9.hud.FindChildTraverse("DotaHelperSound0"), "видео-панелей для звука больше нет");
  sounds.length = 0;
  W9.hud.FindChildTraverse("DotaHelperSndDeath").events.onactivate();
  assert.deepStrictEqual(sounds.filter(n => n !== "General.ButtonClick"), ["ui.crafting_pulse"], "кнопка «Смерть» играет свой звук");
  // убийство тоже может звучать своим звуком
  S9.hero.killSound = "subo"; sounds.length = 0;
  DH9._onKill(1);
  assert.deepStrictEqual(sounds, ["versus_screen.towers_callout"], "звук убийства свой (субо)");
  S9.hero.killSound = "eaolw"; sounds.length = 0;
  DH9._onKill(2);
  assert.deepStrictEqual(sounds, ["ui.crafting_mech"], "третий свой звук");
  assert.ok(!W9.hud.FindChildTraverse("DHs_hero_soundVol"), "ползунка громкости своих звуков нет: громкость как у игры");
  // окно «Враги» можно выключить: крестиком в заголовке и выключателем во вкладке «Враги»
  const missOuter = () => W9.hud.FindChildTraverse("DotaHelperEl_missing");
  DH9._toggleMenu();
  runWall(0.2);
  assert.strictEqual(missOuter().style.visibility, "visible", "окно «Враги» на экране");
  W9.hud.FindChildTraverse("DotaHelperMissingClose").events.onactivate();
  runWall(0.3);
  assert.strictEqual(S9.enemies.list, false, "крестик выключает окно");
  assert.strictEqual(missOuter().style.visibility, "collapse", "окно скрыто");
  assert.ok(DH9._cards().some(c => c.key === "misshide"), "карточка, как вернуть окно");
  DH9._toggleMenu();
  W9.hud.FindChildTraverse("DotaHelperTab_enemies").events.onactivate();
  runWall(0.2);
  W9.hud.FindChildTraverse("DHc_enemies_list").events.onactivate();
  runWall(0.3);
  assert.strictEqual(S9.enemies.list, true, "выключатель во вкладке «Враги» возвращает окно");
  DH9._toggleMenu();
  runWall(0.3);
  assert.strictEqual(missOuter().style.visibility, "visible");
  DH9._toggleMenu();

  Object.assign(Entities, saveEnt9);
  gameApi = "custom"; screenWorld = false; ultState = undefined;
  W9.win.DeleteAsync(); runWall(0.3);
}

const errors2 = msgs.filter(m => !known.test(m) && !/тестовая ошибка/.test(m) && !/авто-принятие|матч принят/.test(m));
assert.deepStrictEqual(errors2, [], "ошибки: " + errors2.join("; "));

console.log("OK: карточек", seenCards.size, "| звуков", sounds.length, "| большой отсчёт:", centerTexts.join(" "));
console.log("трейлы (видимых панелей):", JSON.stringify(trailSeen));
console.log("карточки:", [...seenCards].join(", "));
