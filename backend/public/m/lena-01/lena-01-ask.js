/**
 * Lena 01 · schnelle Abfrage (Chef 16.08.2026).
 *
 * Geht die Legende durch, fragt NUR was noch fehlt.
 * Erste fertige Version: KONS (+ CAP, weil Endo dazu gehoert).
 * Schon markierte Befunde: kurze Gegenfrage „noch weitere?“, sonst weiter.
 */
(function (g) {
  "use strict";

  var KONS = [
    { id: "fuellung", tab: "Kons", ask: "Wo sind Füllungen?", more: "Noch weitere Füllungen — oder weiter?", none: "Keine Füllungen. Weiter." },
    { id: "insuffizient", tab: "Kons", ask: "Wo sind insuffiziente Füllungen?", more: "Noch insuffiziente Füllungen — oder weiter?", none: "Keine insuffizienten Füllungen. Weiter." },
    { id: "karies", tab: "Kons", ask: "Wo ist Karies?", more: "Noch Karies — oder weiter?", none: "Keine Karies. Weiter." },
    { id: "wurzelfuellung", tab: "Kons", ask: "Wo sind Wurzelfüllungen?", more: "Noch Wurzelfüllungen — oder weiter?", none: "Keine Wurzelfüllungen. Weiter." },
    { id: "i_wurzelfuellung", tab: "Kons", ask: "Wo sind insuffiziente Wurzelfüllungen?", more: "Noch insuffiziente Wurzelfüllungen — oder weiter?", none: "Keine insuffizienten Wurzelfüllungen. Weiter." },
    { id: "wurzelstift", tab: "Kons", ask: "Wo sind Wurzelstifte?", more: "Noch Wurzelstifte — oder weiter?", none: "Keine Wurzelstifte. Weiter." },
    { id: "keildefekt", tab: "Kons", ask: "Wo sind keilförmige Defekte?", more: "Noch keilförmige Defekte — oder weiter?", none: "Keine Keildefekte. Weiter." },
    { id: "schmelzfraktur", tab: "Kons", ask: "Wo sind Schmelzfrakturen?", more: "Noch Schmelzfrakturen — oder weiter?", none: "Keine Schmelzfrakturen. Weiter." },
    { id: "cap", tab: "Chir", ask: "Wo ist eine apikale Aufhellung, CAP?", more: "Noch eine CAP — oder weiter?", none: "Keine CAP. Kons ist durch." },
  ];

  // Weitere Reiter der aufgefaecherten 01 (Michael 11.12.2026: fehlende
  // Befunde abfragen). Je Reiter EINE Frage, nur wenn dort noch nichts steht.
  // Die Beispiele kommen aus der Legende selbst (perio-legend.js).
  var TAB_ORDER = ["general", "Pro", "Chir", "Schleimhaeute", "Par", "KFO", "IMP", "ZE", "KB", "SLM"];
  // Worksheet (Michael 11.12.2026): nur die Reiter des laufenden Abschnitts.
  var onlyTabs = null;
  function tabQuestions() {
    var PL = g.PerioLegend;
    if (!PL || !PL.TABS || !PL.LEGENDS) return [];
    var out = [];
    TAB_ORDER.forEach(function (tabId) {
      var tab = PL.TABS.filter(function (t) { return t.id === tabId; })[0];
      var items = (PL.LEGENDS[tabId] || []).filter(function (it) { return !it.arch; });
      if (!tab || !items.length) return;
      var bsp = items.slice(0, 4).map(function (it) { return it.label; }).join(", ");
      out.push({
        id: null, tab: tabId, tabLabel: tab.label, ids: items.map(function (it) { return it.id; }),
        ask: tab.title + ": noch nichts eingetragen. Gibt es etwas, zum Beispiel " + bsp + "?",
        more: "", none: "Nichts bei " + tab.label + ". Weiter.",
      });
    });
    return out;
  }
  var QUESTIONS = null;
  function questions() {
    if (!QUESTIONS) {
      QUESTIONS = KONS.concat(tabQuestions());
      if (onlyTabs) QUESTIONS = QUESTIONS.filter(function (q) { return onlyTabs.indexOf(q.tab) >= 0; });
    }
    return QUESTIONS;
  }
  function tabHasFindings(q) {
    if (!q || !q.ids) return false;
    for (var i = 0; i < q.ids.length; i++) if (hits(q.ids[i]).length) return true;
    return false;
  }

  var SKIP = /^(keine|keiner|keins|kein|nichts|nein|weiter|fertig|passt|ok|okay|nächste|naechste|skip)$/i;
  var idx = -1;
  var active = false;
  var onDone = null;
  var lastSpoken = "";

  function hits(id) {
    if (!g.Lena01 || !Lena01.findingsById) return [];
    return Lena01.findingsById(id) || [];
  }
  function recap(id) {
    var list = hits(id);
    if (!list.length) return "";
    return list.map(function (t) { return String(t.fdi); }).join(", ");
  }
  function current() {
    var qs = questions();
    return idx >= 0 && idx < qs.length ? qs[idx] : null;
  }
  function questionText(q) {
    if (!q) return "";
    if (!q.id) return q.ask + " Sonst: keine.";
    var where = recap(q.id);
    if (where) return "Schon da: " + where + ". " + q.more;
    return q.ask + " Zahn und Fläche — oder keine.";
  }
  function speak(text) {
    lastSpoken = text;
    try {
      if (!g.speechSynthesis) return;
      // Laut nur am iPad (Headset). Am Rechner hoert das Raummikro mit, sonst
      // landet Lenas Frage als Diktat in der 01 (wie perio-voice.js).
      var c = JSON.parse(localStorage.getItem("pickadoc.ipad.v1") || "null") || {};
      if (!c.deviceKey) return;
      g.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      u.lang = "de-DE";
      u.rate = 1.08;
      g.speechSynthesis.speak(u);
    } catch (_) {}
  }
  function applyQuestion() {
    var q = current();
    if (!q) return;
    if (g.Lena01 && Lena01.setTab) Lena01.setTab(q.tab);
    if (g.Lena01 && Lena01.armFinding) Lena01.armFinding(q.id || null);
    speak(questionText(q));
    if (typeof g.Lena01Ask.onPaint === "function") g.Lena01Ask.onPaint();
  }
  function next() {
    idx += 1;
    var qs = questions();
    while (idx < qs.length) {
      // Reiter-Fragen nur, wenn dort noch nichts steht.
      if (!qs[idx].id && tabHasFindings(qs[idx])) { idx += 1; continue; }
      applyQuestion();
      return true;
    }
    stop();
    if (typeof onDone === "function") onDone();
    return false;
  }
  function start(cb, opts) {
    onlyTabs = opts && Array.isArray(opts.tabs) && opts.tabs.length ? opts.tabs.slice() : null;
    QUESTIONS = null;
    active = true;
    onDone = cb || null;
    idx = -1;
    next();
  }
  function stop() {
    active = false;
    idx = -1;
    try { if (g.speechSynthesis) g.speechSynthesis.cancel(); } catch (_) {}
    if (g.Lena01 && Lena01.armFinding) Lena01.armFinding(null);
  }
  function hear(text) {
    if (!active) return false;
    var t = String(text || "").trim();
    if (!t) return false;
    if (SKIP.test(t) || /^(keine|nichts).{0,20}$/i.test(t)) {
      next();
      return true;
    }
    return false;
  }
  function befundName(id) {
    var L = (g.PerioLegend && PerioLegend.LEGENDS) || {};
    for (var t in L) for (var i = 0; i < L[t].length; i++) if (L[t][i].id === id) return L[t][i].label;
    return id;
  }
  function paint(host) {
    if (!host) return false;
    var q = current();
    if (!active || !q) return false;
    var where = q.id ? recap(q.id) : "";
    host.innerHTML =
      '<div class="l01-ask">' +
      '<div class="l01-step-title">' + (q.tabLabel || "Kons") + " · " + (idx + 1) + "/" + questions().length + (q.id ? " · " + befundName(q.id) : "") + "</div>" +
      '<div class="l01-step-hint">' + questionText(q) + "</div>" +
      (where ? '<div class="l01-ask-have">schon da: ' + where + "</div>" : "") +
      '<div class="l01-ask-btns">' +
      '<button type="button" class="l01-ask-btn" id="l01AskNone">Keine</button>' +
      '<button type="button" class="l01-ask-btn" id="l01AskNext">Weiter</button>' +
      "</div></div>";
    var none = host.querySelector("#l01AskNone");
    var nxt = host.querySelector("#l01AskNext");
    if (none) none.addEventListener("click", next);
    if (nxt) nxt.addEventListener("click", next);
    return true;
  }

  g.Lena01Ask = {
    start: start, stop: stop, next: next, hear: hear, paint: paint,
    isActive: function () { return active; },
    current: current, questionText: questionText,
    onPaint: null,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
