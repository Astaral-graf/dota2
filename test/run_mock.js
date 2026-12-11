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
}

function runDue() {
  const due = scheduled.filter(s => s.due <= wallNow + 1e-9);
  for (const s of due) { scheduled.splice(scheduled.indexOf(s), 1); s.fn(); }
}

function dollar(ctxPanel) {
  return {
    GetContextPanel: () => ctxPanel,
    CreatePanel: (t, p, id) => new Panel(t, p, id),
    Schedule: (d, fn) => { scheduled.push({ due: wallNow + d, fn }); return scheduled.length; },
    Msg: (m) => msgs.push(String(m)),
    Localize: (s) => ({ "#npc_dota_hero_axe": "Axe", "#npc_dota_hero_lina": "Lina",
      "#DOTA_Tooltip_ability_item_black_king_bar": "Black King Bar" })[s] || s,
    BImageFileExists: () => true,
    DispatchEvent: (name) => dispatched.push(name),
    RegisterKeyBind: (p, key, fn) => panoramaKeys.push({ p, key, fn }),
  };
}

// ---------------- игровой мир ----------------
let clock = -20, gameState = 8, paused = false, dayTime = true;
let localTeam = 2;
const cursor = [-1, -1];
const mouse = [false, false];
const mods = { ctrl: false, alt: false };
const panoramaKeys = [];
const me = { kills: 0, deaths: 0, level: 1, lh: 0, abilityPoints: 0, respawn: 0, buyback: true };
const respawnByPid = {};
let heroListHidesDormant = false;
const ents = {
  5: { unit: "npc_dota_hero_juggernaut", team: 2, x: 2500, y: -6300, alive: true, hp: 900, mp: 300, hpPct: 90, hero: true, vision: 1800, pid: 0 },
  101: { unit: "npc_dota_hero_axe", team: 3, x: 0, y: 0, alive: true, hp: 1000, mp: 300, hpPct: 100, hero: true, vision: 1800, pid: 5 },
  102: { unit: "npc_dota_hero_lina", team: 3, x: 6000, y: 6000, alive: true, hp: 700, mp: 500, hpPct: 100, hero: true, vision: 1800, pid: 6 },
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
  IsValidEntity: (e) => !!ents[e],
  IsAlive: (e) => ents[e].alive,
  GetAbsOrigin: (e) => [ents[e].x, ents[e].y, 128],
  GetHealthPercent: (e) => ents[e].hpPct,
  GetHealth: (e) => ents[e].hp,
  GetMana: (e) => ents[e].mp,
  GetAbility: (e, i) => (i === 5 ? 77 : -1),
  IsEnemy: (e) => ents[e].team !== localTeam,
  IsRealHero: (e) => !!ents[e].hero,
  IsIllusion: () => false,
  IsMoving: (e) => !!ents[e].moving,
  GetUnitName: (e) => ents[e].unit,
  GetPlayerOwnerID: (e) => (ents[e].pid === undefined ? -1 : ents[e].pid),
  GetCurrentVisionRange: (e) => ents[e].vision || 0,
  GetAllHeroEntities: () => Object.keys(ents).map(Number).filter(e => ents[e].hero && !(heroListHidesDormant && ents[e].dormant)),
  GetAllBuildingEntities: () => Object.keys(ents).map(Number).filter(e => ents[e].building),
  GetAllCreatureEntities: () => Object.keys(ents).map(Number).filter(e => ents[e].creature),
  GetAllEntitiesByClassname: (c) => (c === "dota_minimap_boundary" ? [900, 901] : []),
  IsTower: (e) => !!ents[e].tower,
  IsFort: () => false,
  GetItemInSlot: (e, s) => (e === heroEnt && slots[s] !== undefined ? slots[s] : -1),
  GetAbilityPoints: () => me.abilityPoints,
};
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
      GetMapInfo: () => ({ map_name: "maps/dota.vpk", map_display_name: "dota" }),
      GetAllPlayerIDs: () => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      GetPlayerInfo: (pid) => ({ player_team_id: pid < 5 ? 2 : 3, player_steamid: pid === 0 ? "76561190000000000" : "0" }),
      GetScreenHeight: () => 1620,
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
    },
    Players: {
      GetLocalPlayer: () => 0,
      GetPlayerHeroEntityIndex: () => heroEnt,
      GetTeam: (pid) => (pid === 0 ? localTeam : 3),
      IsSpectator: () => false,
      GetKills: () => me.kills, GetDeaths: () => me.deaths, GetAssists: () => 0, GetLevel: () => me.level,
      GetLastHits: () => me.lh, GetDenies: () => 0, GetGoldPerMin: () => 400, GetXPPerMin: () => 500, GetGold: () => 600,
      GetRespawnSeconds: (pid) => (pid === 0 ? me.respawn : (respawnByPid[pid] || 0)),
      CanPlayerBuyback: () => me.buyback,
    },
    Entities, Abilities, Items,
    GameEvents: { Subscribe: (name, fn) => { gameSubs[name] = fn; return name; }, Unsubscribe: () => {} },
  };
}

// ---------------- контекст HUD ----------------
const hud = new Panel("Panel", null, "Hud");
const shop = new Panel("Panel", hud, "shop");
const defaults = new Panel("Label", shop, "DotaHelperDefaults");
defaults.text = "trail=neon;runelead=12;lastseen=True;accept=True;acceptdelay=5;key=DEL";
const minimap = new Panel("Panel", hud, "minimap");
minimap.pos = { x: 30, y: 1290 }; minimap.w = 300; minimap.h = 300;   // экранные пиксели, масштаб 1.5

const hudBox = makeSandbox(shop);
vm.createContext(hudBox);
vm.runInContext(HUD_SRC + "\nthis.DH = DH;", hudBox, { filename: "dota_helper.js" });
const DH = hudBox.DH;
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
assert.ok(hud.FindChildTraverse("DotaHelperRoot"), "корневая панель создана");
assert.strictEqual(S().fx.trail, "neon", "трейл из настроек Minify");
assert.strictEqual(S().timers.bounty.lead, 12, "упреждение рун из настроек Minify");
assert.ok(typeof commands.dota_helper_menu === "function", "консольная команда зарегистрирована");
assert.deepStrictEqual(keybinds[0], ["DEL", "dota_helper_menu"], "клавиша Delete привязана");
const keyFns = (code) => panoramaKeys.filter(k => k.key === code);
assert.ok(keyFns("key_delete").some(k => k.p === "") && keyFns("key_delete").some(k => k.p && k.p.id),
  "RegisterKeyBind: глобально и на панели: " + panoramaKeys.map(k => k.key + "@" + (k.p === "" ? "''" : k.p.id)).join(", "));
assert.ok(msgs[0].indexOf("[DotaHelper] загружен") === 0, "сообщение о загрузке: " + msgs[0]);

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
assert.ok([...seenCards].some(k => k.startsWith("tormentor@")), "Торментор убит");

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

// ---------------- мышь ----------------
// экранные пиксели -> единицы корня: масштаб 1.5, корень в (0,0)
const SC = 1.5;
const toScreen = (x, y) => [x * SC, y * SC];
const posOf = (p) => p.style.position.split(" ").map(parseFloat);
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
const TABS = ["home", "timers", "roshan", "enemies", "hero", "interface", "alerts", "cursor", "match", "accept", "config"];
for (const tab of TABS) {
  hud.FindChildTraverse("DotaHelperTab_" + tab).events.onactivate();
  runWall(0.15);
  assert.ok(descendants(content()) > 15, "вкладка " + tab + " заполнена: " + descendants(content()));
  assert.strictEqual(DH._menu().tab, tab);
}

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

hud.FindChildTraverse("DotaHelperTab_match").events.onactivate();
runWall(0.2);
const matchText = labelsIn(menuWin);
assert.ok(/Игра идёт/.test(matchText) && /Свет/.test(matchText) && /ботов 9/.test(matchText), "вкладка «Матч»:\n" + matchText);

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

// пресеты
byId("DotaHelperPreset_min").events.onactivate();
assert.ok(S().fx.trail === "off" && !S().timers.pull.on && S().timers.bounty.on && S().menuKey === "INS" && S().ui.accent === "#ff5468",
  "пресет «Минимум» не трогает клавишу и тему");
byId("DotaHelperPreset_all").events.onactivate();
assert.ok(S().fx.trail === "rainbow" && S().timers.lotus.on && S().ui.watermark, "пресет «Всё включено»");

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

const known = /^\[DotaHelper\] (загружен|сброс состояния|границы миникарты)/;
const errors = msgs.filter(m => !known.test(m));
assert.deepStrictEqual(errors, [], "ошибки в HUD-скрипте: " + errors.join("; "));

// ---------------- авто-принятие ----------------
function acceptRun(cfgText, sharedAccept) {
  const popup = new Panel("Panel", null, "PopupAcceptMatch");
  if (cfgText !== null) { const l = new Panel("Label", popup, "DotaHelperAcceptCfg"); l.text = cfgText; }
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

const errors2 = msgs.filter(m => !known.test(m) && !/авто-принятие|матч принят/.test(m));
assert.deepStrictEqual(errors2, [], "ошибки: " + errors2.join("; "));

console.log("OK: карточек", seenCards.size, "| звуков", sounds.length, "| большой отсчёт:", centerTexts.join(" "));
console.log("трейлы (видимых панелей):", JSON.stringify(trailSeen));
console.log("карточки:", [...seenCards].join(", "));
