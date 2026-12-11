// Прогон dota_helper.js на заглушках Panorama API (Node.js).
// Проверяет логику и отсутствие ошибок; как это выглядит в игре, не проверяет.
//   node ingame-mod/test/run_mock.js
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");

const SRC = path.join(__dirname, "..", "Dota Helper HUD", "files_uncompiled", "panorama", "scripts", "dota_helper.js");

let wallNow = 1000, clock = -30, gameState = 8;
const scheduled = [], msgs = [], sounds = [], subs = {};
let allPanels = [];

class Panel {
  constructor(type, parent, id) {
    this.type = type; this.id = id || ""; this.children = []; this.parent = parent || null;
    this.style = {}; this.valid = true; this.text = ""; this.events = {};
    if (parent) parent.children.push(this);
    allPanels.push(this);
  }
  IsValid() { return this.valid; }
  GetParent() { return this.parent; }
  DeleteAsync() { const kill = p => { p.valid = false; p.children.forEach(kill); }; kill(this); }
  FindChildTraverse(id) {
    for (const c of this.children) { if (c.valid && c.id === id) return c; const f = c.FindChildTraverse(id); if (f) return f; }
    return null;
  }
  SetPanelEvent(ev, fn) { this.events[ev] = fn; }
}

const hud = new Panel("Panel", null, "Hud");
const shop = new Panel("Panel", hud, "shop");
const hero = { ent: 5, x: 2500, y: -6300, alive: true, hp: 90, ultReady: true };

const sandbox = {
  Date: { now: () => wallNow * 1000 },
  Math, String, parseInt, JSON,
  $: {
    GetContextPanel: () => shop,
    CreatePanel: (t, p, id) => new Panel(t, p, id),
    Schedule: (d, fn) => scheduled.push({ due: wallNow + d, fn }),
    Msg: (m) => msgs.push(String(m)),
  },
  Game: {
    GameStateIs: (s) => s === gameState,
    GetDOTATime: () => clock,
    EmitSound: (n) => { sounds.push(n); return 1; },
  },
  Players: {
    GetLocalPlayer: () => 0,
    GetPlayerHeroEntityIndex: () => hero.ent,
    GetTeam: () => 2,
  },
  Entities: {
    IsValidEntity: () => true,
    IsAlive: () => hero.alive,
    GetAbsOrigin: () => [hero.x, hero.y, 128],
    GetHealthPercent: () => hero.hp,
    GetAbility: (e, i) => (i === 5 ? 77 : -1),
  },
  Abilities: {
    GetAbilityType: () => 1,
    GetLevel: () => 1,
    IsCooldownReady: () => hero.ultReady,
  },
  GameEvents: { Subscribe: (name, fn) => { subs[name] = fn; return 1; } },
};
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(SRC, "utf8") + "\nthis.DH = DH;", sandbox, { filename: "dota_helper.js" });
const DH = sandbox.DH;

const seenCards = new Set();
function run(untilClock, onStep) {
  while (clock < untilClock) {
    wallNow += 0.05;
    if (gameState === 10 || gameState === 8) clock += 0.05;
    if (clock >= 0) gameState = 10;
    if (onStep) onStep();
    const due = scheduled.filter(s => s.due <= wallNow + 1e-9);
    for (const s of due) { scheduled.splice(scheduled.indexOf(s), 1); s.fn(); }
    DH._cards().forEach(c => seenCards.add(c.key));
  }
}

// --- чистые функции ---
assert.deepStrictEqual(Array.from(DH._occurrencesBetween({ start: 360, interval: 120 }, 350, 600)), [360, 480, 600]);
assert.strictEqual(DH._nextOccurrence({ at: [120, 240] }, 130), 240);
assert.strictEqual(DH._fmt(-15), "-0:15");
assert.strictEqual(DH._zoneOf(2500, -6300), "bot");
assert.ok(DH._inSafelane(2500, -6300, 2));

// --- симуляция матча ---
const root = hud.FindChildTraverse("DotaHelperRoot");
assert.ok(root, "корневая панель создана");

let maxEdgeOpacity = 0;
run(98);
assert.ok(seenCards.has("bounty@0"), "руна богатства 0:00");
assert.ok(seenCards.has("pull@75"), "отвод 1:15 (герой на лёгкой линии)");
assert.ok(!seenCards.has("water@120"), "водяные руны ещё рано");

subs["dota_roshan_kill"]({ teamnumber: 2, gold: 150 });   // игра прислала событие
run(140, () => {
  if (clock > 120 && clock < 121) hero.hp = 20;
  if (clock > 130) hero.hp = 90;
  const op = Math.max(...allPanels.filter(p => p.dhDir && p.valid).map(p => parseFloat(p.style.opacity || 0)));
  maxEdgeOpacity = Math.max(maxEdgeOpacity, op);
});
assert.ok([...seenCards].some(k => k.startsWith("roshan@")), "карточка «Рошан убит»");
assert.ok(Math.abs(DH._oneshots().roshan_min.at[0] - (98 + 480)) < 0.2, "окно Рошана от 8:00 после убийства");
assert.ok(Math.abs(DH._oneshots().aegis.at[0] - (98 + 300)) < 0.2, "таймер Аегиса");
assert.ok(seenCards.has("water@120"), "водяные руны 2:00");
assert.ok(maxEdgeOpacity > 0.4, "красная рамка при малом HP (" + maxEdgeOpacity + ")");

// кнопка «Рошан убит» не дублирует отметку
const before = DH._oneshots().roshan_min.at[0];
hud.FindChildTraverse("DotaHelperRoshanBtn").events.onactivate();
assert.strictEqual(DH._oneshots().roshan_min.at[0], before);

// ульта откатилась
hero.ultReady = false; run(150); hero.ultReady = true; run(152);
assert.ok([...seenCards].some(k => k.startsWith("ult@")), "ульта готова");

// уход с лёгкой линии: отводов нет
hero.x = 0; hero.y = 0;
run(200);
assert.ok(!seenCards.has("pull@195"), "нет отвода, когда герой на миде");

const errors = msgs.filter(m => m !== "[DotaHelper] загружен");
assert.deepStrictEqual(errors, [], "ошибки в скрипте: " + errors.join("; "));

// панель показывает ближайшие таймеры
const labels = allPanels.filter(p => p.valid && p.type === "Label").map(p => p.text);
assert.ok(labels.includes("Силовая руна"), "в панели есть силовая руна");

console.log("OK: карточек показано", seenCards.size, "| звуков", sounds.length, "| панелей", allPanels.filter(p => p.valid).length);
console.log("карточки:", [...seenCards].join(", "));
