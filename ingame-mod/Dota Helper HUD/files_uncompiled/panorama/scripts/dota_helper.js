"use strict";
// Dota Helper HUD: таймеры рун, отводов, стаков и Рошана прямо в интерфейсе матча.
// Скрипт только показывает информацию. Он не нажимает клавиши и не отдаёт приказы,
// а данные о врагах не читает вообще.

// ===================== НАСТРОЙКИ =====================
var DH_CFG = {
  // Время в секундах игровых часов. lead: за сколько секунд предупредить.
  TIMERS: [
    { id: "bounty", label: "Руны богатства", start: 0, interval: 240, lead: 15, color: "#f5c542", sound: "rune", flash: true },
    { id: "water", label: "Водяные руны", at: [120, 240], lead: 15, color: "#4fc3f7", sound: "rune", flash: true },
    { id: "power", label: "Силовая руна", start: 360, interval: 120, lead: 20, color: "#b388ff", sound: "rune", flash: true },
    { id: "wisdom", label: "Руны мудрости", start: 420, interval: 420, lead: 30, color: "#80cbc4", sound: "rune", flash: true },
    { id: "pull", label: "Отвод", start: 75, interval: 30, until: 720, lead: 6, color: "#81c784", sound: "pull", zone: "safelane", panel: false },
    { id: "stack", label: "Стак", start: 113, interval: 60, until: 1500, lead: 6, color: "#ffb74d", sound: "pull", zone: "own_jungle", panel: false },
    { id: "lotus", label: "Лотосы", start: 180, interval: 180, lead: 10, color: "#f48fb1", sound: "soft", enabled: false }
  ],
  ROSHAN_MIN: 480,   // возрождение Рошана: от
  ROSHAN_MAX: 660,   // до
  AEGIS: 300,        // время жизни Аегиса
  LOW_HP: 30,        // порог красной рамки, % (0 = выключить)
  ULT_READY: true,   // карточка «Ульта готова»
  // Названия звуковых событий Dota. Если звука нет, поменяй на другое
  // (список есть в soundevents/game_sounds_ui.vsndevts) или поставь "".
  SOUNDS: { rune: "General.ButtonClick", pull: "General.ButtonClick", roshan: "General.ButtonClick", soft: "General.ButtonClick", now: "General.ButtonClick" },
  PANEL_TOP: "30%",
  CARDS_TOP: "17%",
  SHOW_PANEL: true,
  PANEL_ROWS: 6,
  TICK: 0.05
};
// =====================================================

var DH = (function () {
  var PRE_GAME = (typeof DOTA_GameState !== "undefined") ? DOTA_GameState.DOTA_GAMERULES_STATE_PRE_GAME : 8;
  var IN_PROGRESS = (typeof DOTA_GameState !== "undefined") ? DOTA_GameState.DOTA_GAMERULES_STATE_GAME_IN_PROGRESS : 10;
  var ULTIMATE = 1;
  var MAX_STEP = 3;

  // ---------- таймеры ----------
  function occurrencesBetween(rule, a, b) {
    var out = [];
    (rule.at || []).forEach(function (t) { if (t > a && t <= b) out.push(t); });
    if (rule.start !== undefined && rule.interval) {
      var k = Math.max(0, Math.floor((a - rule.start) / rule.interval) + 1);
      var t = rule.start + k * rule.interval;
      while (t <= b) {
        if (t > a && (rule.until === undefined || t <= rule.until)) out.push(t);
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
      if ((rule.until === undefined || t <= rule.until) && (best === null || t < best)) best = t;
    }
    return best;
  }

  function fmt(sec) {
    var neg = sec < 0;
    var s = Math.floor(Math.abs(sec));
    var m = Math.floor(s / 60);
    s = s % 60;
    return (neg ? "-" : "") + m + ":" + (s < 10 ? "0" : "") + s;
  }

  // ---------- зоны карты (только для своего героя) ----------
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

  function inSafelane(x, y, team) {
    var z = zoneOf(x, y);
    return team === 2 ? (z === "bot" || z === "jungle_radiant_bot") : (z === "top" || z === "jungle_dire_top");
  }

  function inOwnJungle(x, y, team) {
    return zoneOf(x, y).indexOf("jungle_" + (team === 2 ? "radiant" : "dire")) === 0 || inSafelane(x, y, team);
  }

  // ---------- состояние ----------
  var ctx = $.GetContextPanel();
  var root = null, cardsBox = null, panel = null, rows = [], panelHint = null, roshanBtnLabel = null;
  var edges = [];
  var cards = [];
  var oneshots = {};          // Рошан, Аегис
  var prevClock = null;
  var flash = null;           // {t0, color}
  var ultWasOnCd = {};
  var roshanKilledAt = null;
  var roshanManual = false;

  function wall() { return Date.now() / 1000; }

  function sound(kind) {
    var name = DH_CFG.SOUNDS[kind];
    if (name) { try { Game.EmitSound(name); } catch (e) { $.Msg("[DotaHelper] sound: " + e); } }
  }

  function myHero() {
    var pid = Players.GetLocalPlayer();
    var ent = Players.GetPlayerHeroEntityIndex(pid);
    return (ent > 0 && Entities.IsValidEntity(ent)) ? ent : -1;
  }

  function myTeam() { return Players.GetTeam(Players.GetLocalPlayer()); }

  function zoneOk(zone) {
    var hero = myHero();
    if (hero < 0) return true;
    if (!Entities.IsAlive(hero)) return false;
    var p = Entities.GetAbsOrigin(hero);
    if (!p) return true;
    if (zone === "safelane") return inSafelane(p[0], p[1], myTeam());
    if (zone === "own_jungle") return inOwnJungle(p[0], p[1], myTeam());
    return true;
  }

  // ---------- построение интерфейса ----------
  function mk(type, parent, id, style) {
    var p = $.CreatePanel(type, parent, id || "");
    p.hittest = false;
    for (var k in style) p.style[k] = style[k];
    return p;
  }

  function findHudRoot() {
    var p = ctx, top = ctx;
    while (p) {
      if (p.id === "Hud") return p;
      top = p;
      p = p.GetParent();
    }
    return top;
  }

  function build() {
    var hud = findHudRoot();
    var old = hud.FindChildTraverse("DotaHelperRoot");
    if (old) old.DeleteAsync(0);

    root = mk("Panel", hud, "DotaHelperRoot", { width: "100%", height: "100%", zIndex: "50" });
    root.hittestchildren = true;

    // края экрана: вспышка на спавне руны и красная рамка при малом HP
    var defs = [
      { verticalAlign: "top", width: "100%", height: "110px", dir: "0% 0%, 0% 100%" },
      { verticalAlign: "bottom", width: "100%", height: "110px", dir: "0% 100%, 0% 0%" },
      { horizontalAlign: "left", width: "110px", height: "100%", dir: "0% 0%, 100% 0%" },
      { horizontalAlign: "right", width: "110px", height: "100%", dir: "100% 0%, 0% 0%" }
    ];
    edges = defs.map(function (d) {
      var e = mk("Panel", root, "", { width: d.width, height: d.height, opacity: "0" });
      if (d.verticalAlign) e.style.verticalAlign = d.verticalAlign;
      if (d.horizontalAlign) e.style.horizontalAlign = d.horizontalAlign;
      e.dhDir = d.dir;
      return e;
    });

    cardsBox = mk("Panel", root, "DotaHelperCards", {
      width: "360px", height: "fit-children", horizontalAlign: "right",
      marginRight: "24px", marginTop: DH_CFG.CARDS_TOP, flowChildren: "down"
    });

    if (DH_CFG.SHOW_PANEL) buildPanel();
  }

  function buildPanel() {
    panel = mk("Panel", root, "DotaHelperPanel", {
      width: "270px", height: "fit-children", horizontalAlign: "left",
      marginLeft: "16px", marginTop: DH_CFG.PANEL_TOP, flowChildren: "down",
      backgroundColor: "#0e1116dd", borderRadius: "4px", padding: "8px 10px 10px 10px",
      border: "1px solid #2a2f3a"
    });
    mk("Label", panel, "", { fontSize: "14px", color: "#9aa3b2", fontWeight: "bold", letterSpacing: "1px", marginBottom: "4px" })
      .text = "DOTA HELPER";
    for (var i = 0; i < DH_CFG.PANEL_ROWS; i++) {
      var row = mk("Panel", panel, "", { width: "100%", height: "24px" });
      var dot = mk("Panel", row, "", { width: "8px", height: "8px", borderRadius: "4px", verticalAlign: "center" });
      var name = mk("Label", row, "", { fontSize: "16px", color: "#f2f4f8", marginLeft: "14px", verticalAlign: "center" });
      var time = mk("Label", row, "", { fontSize: "17px", fontWeight: "bold", horizontalAlign: "right", verticalAlign: "center" });
      rows.push({ row: row, dot: dot, name: name, time: time });
    }
    panelHint = mk("Label", panel, "", { fontSize: "13px", color: "#757575", marginTop: "4px" });

    // кнопка «Рошан убит»: на случай, если игра не пришлёт событие
    var btn = $.CreatePanel("Button", panel, "DotaHelperRoshanBtn");
    btn.style.marginTop = "6px";
    btn.style.padding = "4px 8px";
    btn.style.backgroundColor = "#3a1c1ccc";
    btn.style.borderRadius = "3px";
    btn.SetPanelEvent("onactivate", function () { roshanKilled(clockNow(), true); });
    roshanBtnLabel = mk("Label", btn, "", { fontSize: "13px", color: "#ef9a9a" });
    roshanBtnLabel.text = "Рошан убит (нажми)";
  }

  // ---------- карточки ----------
  function addCard(o) {
    // o: {key,title,sub,color,deadline|null,lead,hold,sound,flash}
    for (var i = 0; i < cards.length; i++) if (cards[i].key === o.key) return;
    var c = mk("Panel", cardsBox, "", {
      width: "100%", height: "68px", marginBottom: "8px",
      backgroundColor: "#12151bee", border: "1px solid #2a2f3a", borderRadius: "3px",
      transform: "translateX(420px)", opacity: "0",
      transitionProperty: "transform, opacity", transitionDuration: "0.25s",
      transitionTimingFunction: "ease-out"
    });
    mk("Panel", c, "", { width: "6px", height: "100%", backgroundColor: o.color });
    var title = mk("Label", c, "", { fontSize: "20px", fontWeight: "bold", color: "#f2f4f8", marginLeft: "18px", marginTop: "8px" });
    title.text = o.title;
    var sub = mk("Label", c, "", { fontSize: "15px", color: "#9aa3b2", marginLeft: "18px", marginTop: "38px" });
    sub.text = o.sub || "";
    var count = mk("Label", c, "", { fontSize: "30px", fontWeight: "bold", color: o.color, horizontalAlign: "right", verticalAlign: "center", marginRight: "16px" });
    var bar = mk("Panel", c, "", { height: "4px", width: "0%", verticalAlign: "bottom", marginLeft: "6px", backgroundColor: o.color });
    o.panel = c; o.count = count; o.bar = bar; o.created = wall(); o.leaving = false;
    cards.push(o);
    $.Schedule(0.02, function () { if (c.IsValid()) { c.style.transform = "translateX(0px)"; c.style.opacity = "1"; } });
    sound(o.sound);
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
          if (c.flash && !c.flashed) { c.flashed = true; flash = { t0: now, color: c.color }; sound("now"); }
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
        c.panel.style.transform = "translateX(420px)";
        c.panel.style.opacity = "0";
        c.panel.DeleteAsync(0.3);
        cards.splice(i, 1);
      }
    }
  }

  // ---------- эффекты по краям ----------
  function mixHex(a, b, k) {
    k = Math.max(0, Math.min(1, k));
    function p(h, i) { return parseInt(h.substr(1 + i * 2, 2), 16); }
    var r = [0, 1, 2].map(function (i) { return Math.round(p(a, i) + (p(b, i) - p(a, i)) * k); });
    return "#" + r.map(function (v) { return (v < 16 ? "0" : "") + v.toString(16); }).join("");
  }

  function setEdges(color, opacity) {
    edges.forEach(function (e) {
      e.style.backgroundColor = "gradient( linear, " + e.dhDir + ", from( " + color + "cc ), to( " + color + "00 ) )";
      e.style.opacity = opacity.toFixed(2);
    });
  }

  function updateEdges() {
    var now = wall();
    if (flash && now - flash.t0 < 0.9) {
      setEdges(flash.color, 1 - (now - flash.t0) / 0.9);
      return;
    }
    flash = null;
    var hero = myHero();
    if (DH_CFG.LOW_HP > 0 && hero > 0 && Entities.IsAlive(hero)) {
      var hp = Entities.GetHealthPercent(hero);
      if (hp > 0 && hp <= DH_CFG.LOW_HP) {
        setEdges("#ff1744", 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(now * 6)));
        return;
      }
    }
    setEdges("#000000", 0);
  }

  // ---------- Рошан, Аегис, ульта ----------
  function roshanKilled(t, manual) {
    if (t === null) return;
    // Рошан ещё точно мёртв: новая отметка не нужна. Исключение: событие от игры
    // заменяет ручную отметку (она могла быть неточной).
    if (roshanKilledAt !== null && t - roshanKilledAt < DH_CFG.ROSHAN_MIN && (manual || !roshanManual)) {
      if (manual) addCard({ key: "roshan_dup@" + Math.round(t), title: "Рошан уже отмечен", sub: "убит в " + fmt(roshanKilledAt), color: "#9e9e9e", deadline: null, lead: 0, hold: 2, sound: "" });
      return;
    }
    roshanKilledAt = t;
    roshanManual = !!manual;
    var lo = t + DH_CFG.ROSHAN_MIN, hi = t + DH_CFG.ROSHAN_MAX;
    oneshots.roshan_min = { id: "roshan_min", label: "Рошан может ожить", at: [lo], lead: 60, color: "#ef5350", sound: "roshan", flash: true, sub: "окно " + fmt(lo) + " – " + fmt(hi) };
    oneshots.roshan_max = { id: "roshan_max", label: "Рошан точно жив", at: [hi], lead: 0.01, color: "#ef5350", sound: "roshan", panel: false };
    oneshots.aegis = { id: "aegis", label: "Аегис исчезнет", at: [t + DH_CFG.AEGIS], lead: 30, color: "#ffd54f", sound: "soft" };
    addCard({ key: "roshan@" + Math.round(t), title: "Рошан убит" + (manual ? " (вручную)" : ""), sub: "возрождение " + fmt(lo) + " – " + fmt(hi), color: "#ef5350", deadline: null, lead: 0, hold: 6, sound: "roshan" });
  }

  function checkUlt(clock) {
    if (!DH_CFG.ULT_READY) return;
    var hero = myHero();
    if (hero < 0 || !Entities.IsAlive(hero)) return;
    for (var i = 0; i < 8; i++) {
      var ab = Entities.GetAbility(hero, i);
      if (ab < 0 || Abilities.GetAbilityType(ab) !== ULTIMATE || Abilities.GetLevel(ab) <= 0) continue;
      var onCd = !Abilities.IsCooldownReady(ab);
      if (ultWasOnCd[ab] && !onCd) {
        addCard({ key: "ult@" + Math.round(clock), title: "Ульта готова", sub: "", color: "#ffca28", deadline: null, lead: 0, hold: 3, sound: "soft" });
      }
      ultWasOnCd[ab] = onCd;
    }
  }

  // ---------- основной цикл ----------
  function clockNow() {
    if (!(Game.GameStateIs(PRE_GAME) || Game.GameStateIs(IN_PROGRESS))) return null;
    return Game.GetDOTATime(false, true);
  }

  function allRules() {
    var list = DH_CFG.TIMERS.slice();
    for (var k in oneshots) list.push(oneshots[k]);
    return list;
  }

  function tickTimers(clock) {
    var prev = prevClock;
    prevClock = clock;
    if (prev === null || clock < prev || clock - prev > MAX_STEP) return;
    allRules().forEach(function (r) {
      if (r.enabled === false) return;
      if (r.zone && !zoneOk(r.zone)) return;
      var lead = r.lead || 0;
      occurrencesBetween(r, prev + lead, clock + lead).forEach(function (t) {
        addCard({ key: r.id + "@" + t, title: r.label, sub: r.sub || ("в " + fmt(t)), color: r.color, deadline: t, lead: lead, hold: 3, sound: r.sound, flash: !!r.flash });
      });
    });
  }

  function updatePanel(clock) {
    if (!panel) return;
    var items = [];
    if (clock !== null) {
      allRules().forEach(function (r) {
        if (r.enabled === false || r.panel === false) return;
        var t = nextOccurrence(r, clock);
        if (t !== null) items.push({ r: r, t: t });
      });
      items.sort(function (a, b) { return a.t - b.t; });
    }
    var now = wall();
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], it = items[i];
      row.row.style.visibility = it ? "visible" : "collapse";
      if (!it) continue;
      var rem = it.t - clock;
      row.dot.style.backgroundColor = it.r.color;
      row.name.text = it.r.label;
      row.time.text = fmt(Math.ceil(rem));
      row.time.style.color = rem <= (it.r.lead || 10) ? mixHex(it.r.color, "#ffffff", 0.5 + 0.5 * Math.sin(now * 8)) : it.r.color;
    }
    panelHint.text = clock === null ? "Матч ещё не начался" : "Игровое время " + fmt(clock);
  }

  function loop() {
    if (!ctx.IsValid() || !root || !root.IsValid()) {
      if (root && root.IsValid()) root.DeleteAsync(0);
      return;  // интерфейс перезагрузился: этот экземпляр скрипта останавливается
    }
    try {
      var clock = clockNow();
      root.style.visibility = clock === null ? "collapse" : "visible";
      if (clock !== null) {
        tickTimers(clock);
        checkUlt(clock);
      }
      updateCards(clock);
      updateEdges();
      updatePanel(clock);
    } catch (e) {
      $.Msg("[DotaHelper] " + e);
    }
    $.Schedule(DH_CFG.TICK, loop);
  }

  function start() {
    build();
    GameEvents.Subscribe("dota_roshan_kill", function () { roshanKilled(clockNow(), false); });
    $.Msg("[DotaHelper] загружен");
    loop();
  }

  return {
    start: start,
    // для тестов
    _occurrencesBetween: occurrencesBetween, _nextOccurrence: nextOccurrence, _fmt: fmt,
    _zoneOf: zoneOf, _inSafelane: inSafelane, _cards: function () { return cards; },
    _oneshots: function () { return oneshots; }, _roshanKilled: roshanKilled
  };
})();

DH.start();
