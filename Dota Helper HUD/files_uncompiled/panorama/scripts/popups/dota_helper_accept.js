"use strict";
// Dota Helper: авто-принятие найденного матча.
// Скрипт подключается к окну «Игра найдена» (popup_accept_match.xml). Через заданную задержку
// он отправляет то же событие, что и кнопка «Принять» (DOTAPlayAcceptMatch). В окне видны
// обратный отсчёт и кнопка «Отмена».
//
// Настройки: Minify кладёт в окно скрытую метку DotaHelperAcceptCfg с текстом
// "on=True;delay=3;cfg=<код настроек>". Порядок: Minify → код настроек из меню мода → то, что
// мод запомнил, пока Dota открыта. Исключение: если настройку авто-принятия поменяли в Minify
// уже после того, как скопировали код или поменяли меню, главнее Minify.

var DotaHelperAccept = (function () {
  var ctx = $.GetContextPanel();

  function parseKV(s) {
    var o = {};
    String(s || "").split(";").forEach(function (p) {
      var i = p.indexOf("=");
      if (i > 0) o[p.substr(0, i).trim().toLowerCase()] = p.substr(i + 1).trim();
    });
    return o;
  }
  function given(v) { return v !== undefined && v !== "" && String(v).indexOf("<&") < 0; }
  function truthy(v) { v = String(v).trim().toLowerCase(); return !(v === "" || v === "false" || v === "0" || v === "no" || v === "off" || v === "none"); }

  var STORE_KEY = "dota_helper_settings_v3";
  var CODE_TAG = "DH1";
  var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  var MKEYS = ["trail", "runelead", "lastseen", "accept", "acceptdelay", "key", "flash"];

  // код настроек — тот же формат, что в dota_helper.js (decodeCode)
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
  function sum4(s) {
    var h = 7;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 16777213;
    return B64.charAt((h >> 18) & 63) + B64.charAt((h >> 12) & 63) + B64.charAt((h >> 6) & 63) + B64.charAt(h & 63);
  }
  function decodeCode(raw) {
    var c = String(raw || "").replace(/[^A-Za-z0-9_\-]/g, "");
    if (c.substr(0, CODE_TAG.length) !== CODE_TAG || c.length < CODE_TAG.length + 6) return null;
    var body = c.substring(CODE_TAG.length, c.length - 4);
    if (sum4(body) !== c.substr(c.length - 4)) return null;
    try {
      var o = JSON.parse(b64dec(body));
      if (!o || !o.s || typeof o.s !== "object") return null;
      var b = {};
      if (Array.isArray(o.b)) MKEYS.forEach(function (k, i) { b[k] = o.b[i] === undefined ? "" : String(o.b[i]); });
      return { s: o.s, b: b };
    } catch (e) { return null; }
  }

  function readSaved() {
    try {
      var p = $.persistentStorage;
      if (p && typeof p.getItem === "function") {
        var raw = p.getItem(STORE_KEY);
        if (raw) return JSON.parse(raw);
      }
    } catch (e) { /* нет постоянного хранилища */ }
    try {
      var sh = GameUI.CustomUIConfig().DotaHelper;
      if (sh && sh.saved) return JSON.parse(sh.saved);
      if (sh && sh.settings) return { s: sh.settings };
    } catch (e) { /* общего хранилища нет */ }
    return null;
  }

  function readConfig() {
    var cfg = { on: true, delay: 3, from: "стандартные" };
    var kv = {};
    try {
      var lbl = ctx.FindChildTraverse("DotaHelperAcceptCfg");
      if (lbl && lbl.text) {
        kv = parseKV(lbl.text);
        if (given(kv.on)) cfg.on = truthy(kv.on);
        if (given(kv.delay) && isFinite(parseFloat(kv.delay))) cfg.delay = parseFloat(kv.delay);
        cfg.from = "Minify";
      }
    } catch (e) { /* метки нет: стандартные значения */ }
    var raw = given(kv.cfg) ? String(kv.cfg).trim() : "";
    var code = raw ? decodeCode(raw) : null;
    if (code && code.s.accept && typeof code.s.accept === "object") {
      // в Minify поменяли после копирования кода — главнее Minify
      var a = code.s.accept, b = code.b;
      if (a.on !== undefined && !(given(kv.on) && b.accept && kv.on !== b.accept)) { cfg.on = !!a.on; cfg.from = "код настроек"; }
      if (a.delay !== undefined && !(given(kv.delay) && b.acceptdelay && kv.delay !== b.acceptdelay)) {
        cfg.delay = Number(a.delay) || 0;
        cfg.from = "код настроек";
      }
    }
    var rec = readSaved();
    if (rec && rec.cfg !== undefined && rec.cfg !== raw) rec = null;   // код в Minify с тех пор сменили
    if (rec && rec.s && rec.s.accept) {
      var base = rec.base !== undefined ? parseKV(rec.base) : null;
      var minifyChanged = !!base && ((given(kv.on) && kv.on !== base.accept) || (given(kv.delay) && kv.delay !== base.acceptdelay));
      if (!minifyChanged) {
        cfg.on = !!rec.s.accept.on;
        cfg.delay = Number(rec.s.accept.delay) || 0;
        cfg.from = "меню мода";
      }
    }
    cfg.delay = Math.max(0, Math.min(30, cfg.delay));
    return cfg;
  }

  var state = { cancelled: false, done: false, t0: 0, cfg: null, label: null, bar: null };

  function mk(type, parent, style) {
    var p = $.CreatePanel(type, parent, "");
    for (var k in style) p.style[k] = style[k];
    return p;
  }

  function buildBar() {
    var bar = mk("Panel", ctx, {
      horizontalAlign: "center", verticalAlign: "bottom", marginBottom: "6px", height: "34px", width: "fit-children",
      flowChildren: "right", backgroundColor: "#0b0e13ee", border: "1px solid #3a4150", borderRadius: "4px",
      padding: "0px 6px 0px 12px", zIndex: "100"
    });
    var label = mk("Label", bar, { fontSize: "16px", color: "#e8ecf3", verticalAlign: "center", marginRight: "10px" });
    var cancel = $.CreatePanel("Button", bar, "DotaHelperAcceptCancel");
    var st = { backgroundColor: "#5d2a2a", borderRadius: "3px", padding: "4px 10px", verticalAlign: "center" };
    for (var k in st) cancel.style[k] = st[k];
    var cl = mk("Label", cancel, { fontSize: "15px", color: "#ffffff" });
    cl.text = "Отмена";
    cancel.SetPanelEvent("onactivate", function () {
      state.cancelled = true;
      label.text = "Авто-принятие отменено";
      cancel.style.visibility = "collapse";
      $.Msg("[DotaHelper] авто-принятие отменено");
    });
    state.label = label;
    state.bar = bar;
  }

  function now() { return Date.now() / 1000; }

  function tick() {
    if (!ctx.IsValid() || state.cancelled || state.done) return;
    var left = state.cfg.delay - (now() - state.t0);
    if (left <= 0) {
      state.done = true;
      $.DispatchEvent("DOTAPlayAcceptMatch");
      if (state.label) state.label.text = "Dota Helper: матч принят";
      $.Msg("[DotaHelper] матч принят автоматически");
      return;
    }
    if (state.label) state.label.text = "Dota Helper примет матч через " + Math.ceil(left) + " с";
    $.Schedule(0.1, tick);
  }

  function start() {
    state.cfg = readConfig();
    if (!state.cfg.on) { $.Msg("[DotaHelper] авто-принятие выключено (" + state.cfg.from + ")"); return; }
    $.Msg("[DotaHelper] авто-принятие через " + state.cfg.delay + " с (" + state.cfg.from + ")");
    try { buildBar(); } catch (e) { $.Msg("[DotaHelper] окно авто-принятия: " + e); }
    state.t0 = now();
    tick();
  }

  return { start: start, _state: function () { return state; } };
})();

DotaHelperAccept.start();
