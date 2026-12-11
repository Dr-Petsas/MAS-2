/**
 * Lena 01 · Worksheet (Michael 11.12.2026, Dental).
 *
 * Nur aktiv mit ?ws=1. Legt sich um die vorhandene 01 (perio.js):
 *   links fest die Behandlungsplaner untereinander: Allgemein, Abschnitte
 *   1 bis 4 und unten gruen das Ziel „Gesund bleiben“ (Recall);
 *   Mitte die echte 01-Grafik, je Abschnitt nur dessen Reiter + Legenden;
 *   rechts Lenas Vorschlaege (Lena01Bedarf) je Abschnitt, vollflaechig.
 * Jeder Abschnitt erhebt zuerst seine 01 (Interview = Lena01Ask nur fuer
 * diese Reiter, Zuhoeren = Diktat ueber Qwen wie bisher, Hinweis was fehlt).
 * Gruentoene aus PlanR (--akzent #2f7f8f), Recall am gruensten.
 */
(function (g) {
  "use strict";

  var qs = new URLSearchParams(location.search);
  if (qs.get("ws") !== "1") return;
  document.documentElement.classList.add("ws-on");

  var SECTIONS = [
    { n: 1, name: "Gesunde Zähne", tabs: ["general", "Pro", "Kons", "Chir", "Schleimhaeute"], color: "#7d9fa7" },
    { n: 2, name: "Gesundes Zahnfleisch", tabs: ["Par"], color: "#4f8d96" },
    { n: 3, name: "Neue Zähne", tabs: ["KFO", "IMP", "ZE"], color: "#2f7f8f" },
    { n: 4, name: "Funktion und Schlaf", tabs: ["KB", "SLM"], color: "#2a8571" },
  ];
  var GOAL = { n: 5, name: "Gesund bleiben", sub: "Recall · das Ziel", color: "#1e9450" };
  var TAB_LABEL = { general: "Allgemein", Pro: "Pro", Kons: "Kons", Chir: "Chir", Schleimhaeute: "Schleimhäute",
    Par: "Par", KFO: "KFO", IMP: "IMP", ZE: "ZE", KB: "KB", SLM: "SLM" };

  var KEY = "lena01.ws." + (qs.get("appointmentId") || qs.get("a") || "x");
  var store = load();
  function load() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || "null") || { cur: "all", done: {}, taken: {}, mode: "hoeren" }; }
    catch (_) { return { cur: "all", done: {}, taken: {}, mode: "hoeren" }; }
  }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(store)); } catch (_) {} }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function sectionOfTab(tab) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].tabs.indexOf(tab) >= 0) return SECTIONS[i];
    return SECTIONS[0];
  }
  function sectionByN(n) {
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i].n === n) return SECTIONS[i];
    return null;
  }
  function raw() {
    try { return g.Lena01 && Lena01.teethRaw ? Lena01.teethRaw() : {}; } catch (_) { return {}; }
  }
  // Befunde je Reiter zaehlen (Zaehne + „ohne Zahn“).
  function tabCounts() {
    var out = {};
    var tabOf = (g.PerioLegend && PerioLegend.FINDING_TAB) || {};
    try {
      Lena01.snapshot().teeth.forEach(function (t) {
        var seen = {};
        (t.ids || []).forEach(function (id) {
          var tab = id === "paro" ? "Par" : tabOf[id];
          if (tab && !seen[tab]) { seen[tab] = 1; out[tab] = (out[tab] || 0) + 1; }
        });
      });
    } catch (_) {}
    var m = Lena01.mundMarks ? Lena01.mundMarks() : {};
    Object.keys(m).forEach(function (id) {
      var tab = tabOf[id];
      if (m[id] && tab) out[tab] = (out[tab] || 0) + 1;
    });
    return out;
  }
  function proposals() {
    if (!g.Lena01Bedarf) return [];
    var list = [];
    try { list = Lena01Bedarf.propose(raw()) || []; } catch (_) { list = []; }
    return list.map(function (it) {
      var tab = it.fach === "Endo" ? "Kons" : it.fach;
      return Object.assign({}, it, { sec: sectionOfTab(tab).n });
    });
  }

  // ── Grundgeruest ────────────────────────────────────────────────────────
  var nav, head, askBox, sug, slm, goalPanel;
  function build() {
    document.body.classList.add("ws");
    var eb = document.querySelector("body > header .eyebrow");
    if (eb) eb.textContent = "LENA · WORKSHEET";
    var name = qs.get("patient") || qs.get("name") || "";
    var h1 = document.getElementById("pageTitle");
    if (h1) h1.textContent = "Worksheet" + (name ? " · " + name : "");
    nav = document.createElement("aside");
    nav.id = "wsNav";
    // Michael 11.12. 20:05: Planer als schmale Zeile oben statt Spalte links (mehr Platz).
    var hdr = document.querySelector("body > header");
    if (hdr && hdr.parentNode) hdr.parentNode.insertBefore(nav, hdr.nextSibling);
    else document.body.insertBefore(nav, document.body.firstChild);

    var left = document.querySelector(".half-schema .left-befund");
    head = document.createElement("div");
    head.id = "wsHead";
    askBox = document.createElement("div");
    askBox.id = "wsAsk";
    if (left) { left.insertBefore(askBox, left.firstChild); left.insertBefore(head, askBox); }

    var row = document.querySelector(".half-schema .schema-row");
    sug = document.createElement("aside");
    sug.id = "wsSug";
    if (row) row.appendChild(sug);

    slm = document.createElement("div");
    slm.id = "wsSlm";
    slm.hidden = true;
    var wrap = document.querySelector(".half-schema .stage-wrap");
    if (wrap) wrap.appendChild(slm);

    goalPanel = document.createElement("div");
    goalPanel.id = "wsGoal";
    goalPanel.hidden = true;
    if (left) left.appendChild(goalPanel);

    nav.addEventListener("click", function (e) {
      var b = e.target.closest("[data-sec]");
      if (!b) return;
      var v = b.getAttribute("data-sec");
      select(v === "all" ? "all" : Number(v));
    });
    head.addEventListener("click", function (e) {
      var b = e.target.closest("[data-act]");
      if (!b) return;
      var act = b.getAttribute("data-act");
      if (act === "interview" || act === "hoeren") {
        store.mode = act; save();
        if (act === "interview") startInterview(); else if (g.Lena01Ask) Lena01Ask.stop();
        paint();
      } else if (act === "fertig") {
        if (typeof store.cur === "number") {
          store.done[store.cur] = true; save();
          if (g.Lena01Ask) Lena01Ask.stop();
          var nx = store.cur < 4 ? store.cur + 1 : 5;
          select(nx);
        }
      } else if (act === "offen") {
        if (typeof store.cur === "number") { delete store.done[store.cur]; save(); paint(); }
      }
    });
    sug.addEventListener("click", function (e) {
      var b = e.target.closest("[data-take]");
      if (!b) return;
      var id = b.getAttribute("data-take");
      if (store.taken[id]) delete store.taken[id]; else store.taken[id] = true;
      save();
      paintSug();
      paintNav();
    });
    slm.addEventListener("click", function (e) {
      var b = e.target.closest("[data-sb]");
      if (!b || !g.Lena01 || !Lena01.setMund) return;
      var id = b.getAttribute("data-sb");
      var m = Lena01.mundMarks();
      Lena01.setMund(id, !m[id]);
      paintSlm();
    });
    if (g.Lena01Ask) Lena01Ask.onPaint = function () { paintAsk(); };
  }

  function startInterview() {
    var s = typeof store.cur === "number" ? sectionByN(store.cur) : null;
    if (!s || !g.Lena01Ask) return;
    Lena01Ask.start(function () { paintAsk(); }, { tabs: s.tabs });
  }

  function select(v) {
    store.cur = v; save();
    if (g.Lena01Ask) Lena01Ask.stop();
    var s = typeof v === "number" ? sectionByN(v) : null;
    if (g.Lena01 && Lena01.setTabFilter) {
      if (v === "all") { Lena01.setTabFilter(null); Lena01.setTab("all"); }
      else if (s) { Lena01.setTabFilter(s.tabs); Lena01.setTab(s.tabs[0]); }
    }
    if (s && store.mode === "interview") startInterview();
    paint();
  }

  // ── Malen ───────────────────────────────────────────────────────────────
  function paint() {
    var isGoal = store.cur === 5;
    document.body.classList.toggle("ws-goal", isGoal);
    document.body.classList.toggle("ws-allg", store.cur === "all");
    paintNav(); paintHead(); paintAsk(); paintSug(); paintSlm(); paintGoal();
  }

  function progress() {
    var all = proposals();
    var taken = all.filter(function (p) { return store.taken[p.id]; }).length;
    var done = SECTIONS.filter(function (s) { return store.done[s.n]; }).length;
    return { all: all, taken: taken, done: done };
  }

  function paintNav() {
    var cnt = tabCounts();
    var pr = progress();
    var perSec = {};
    pr.all.forEach(function (p) { perSec[p.sec] = (perSec[p.sec] || 0) + 1; });
    var html = '';
    html += '<button type="button" class="ws-ni ws-all' + (store.cur === "all" ? " on" : "") + '" data-sec="all">' +
      '<span class="d"></span><span class="t"><b>Allgemein</b><small>alle Befunde, alle Behandlungen</small></span>' +
      '<span class="c">' + pr.all.length + "</span></button>";
    SECTIONS.forEach(function (s) {
      var f = s.tabs.reduce(function (a, t) { return a + (cnt[t] || 0); }, 0);
      var st = store.done[s.n] ? "01 fertig" : (f ? f + (f === 1 ? " Befund" : " Befunde") : "01 offen");
      html += '<button type="button" class="ws-ni' + (store.cur === s.n ? " on" : "") + (store.done[s.n] ? " done" : "") +
        '" data-sec="' + s.n + '" style="--c:' + s.color + '"><span class="d"></span><span class="t"><b>' + s.n + " · " + esc(s.name) +
        "</b><small>" + s.tabs.map(function (t) { return TAB_LABEL[t]; }).join(" · ") + " · " + st + "</small></span>" +
        '<span class="c">' + (perSec[s.n] || "") + "</span></button>";
    });
    var pct = pr.all.length ? Math.round(100 * pr.done / 4) : Math.round(100 * pr.done / 4);
    html += '<button type="button" class="ws-goalbox' + (store.cur === 5 ? " on" : "") + '" data-sec="5">' +
      "<b>5 · " + GOAL.name + "</b><small>" + GOAL.sub + "</small>" +
      '<span class="bar"><i style="width:' + pct + '%"></i></span>' +
      "<small>" + pr.done + " von 4 Abschnitten erhoben · " + pr.taken + " Behandlungen übernommen</small></button>";
    nav.innerHTML = html;
  }

  function paintHead() {
    if (store.cur === "all") {
      head.innerHTML = '<div class="ws-h"><h2>Allgemein</h2><span>Alle bekannten Befunde in einer Grafik, rechts alle Behandlungen nach Abschnitt</span></div>';
      head.style.removeProperty("--c");
      return;
    }
    if (store.cur === 5) {
      head.innerHTML = '<div class="ws-h"><h2>5 · Gesund bleiben</h2><span>Recall · das Ziel</span></div>';
      head.style.setProperty("--c", GOAL.color);
      return;
    }
    var s = sectionByN(store.cur);
    if (!s) return;
    head.style.setProperty("--c", s.color);
    var done = !!store.done[s.n];
    head.innerHTML =
      '<div class="ws-h"><h2>' + s.n + " · " + esc(s.name) + "</h2><span>Erst die 01 dieses Abschnitts, dann Bedarf, Plan, Termine</span>" +
      '<div class="ws-mode"><button type="button" data-act="interview"' + (store.mode === "interview" ? ' class="on"' : "") + ">Interview</button>" +
      '<button type="button" data-act="hoeren"' + (store.mode !== "interview" ? ' class="on"' : "") + ">Zuhören</button></div>" +
      (done
        ? '<button type="button" class="ws-btn ghost" data-act="offen">01 wieder öffnen</button>'
        : '<button type="button" class="ws-btn" data-act="fertig">01 fertig → ' + (s.n < 4 ? (s.n + 1) + " · " + esc(sectionByN(s.n + 1).name) : "Gesund bleiben") + "</button>") +
      "</div>";
  }

  function paintAsk() {
    if (!askBox) return;
    var s = typeof store.cur === "number" ? sectionByN(store.cur) : null;
    if (!s) { askBox.hidden = true; askBox.innerHTML = ""; return; }
    askBox.hidden = false;
    askBox.style.setProperty("--c", s.color);
    if (store.mode === "interview" && g.Lena01Ask && Lena01Ask.isActive()) {
      var holder = document.createElement("div");
      if (Lena01Ask.paint(holder)) {
        askBox.innerHTML = '<span class="ws-who">Lena fragt</span>';
        askBox.appendChild(holder);
        return;
      }
    }
    var cnt = tabCounts();
    var leer = s.tabs.filter(function (t) { return !cnt[t]; }).map(function (t) { return TAB_LABEL[t]; });
    askBox.innerHTML = '<span class="ws-who">Lena hört zu</span>' +
      (leer.length
        ? "<span>Noch nichts eingetragen: <b>" + leer.join(", ") + "</b>. Diktieren oder auf „Interview“ tippen, dann frage ich ab.</span>"
        : "<span>Alle Reiter dieses Abschnitts haben Befunde. Wenn nichts mehr fehlt: „01 fertig“.</span>");
  }

  function card(p) {
    var s = sectionByN(p.sec) || SECTIONS[0];
    var on = !!store.taken[p.id];
    return '<div class="ws-card' + (on ? " on" : "") + '" style="--c:' + s.color + '">' +
      '<div class="l">' + esc(TAB_LABEL[p.fach] || p.fach) + '<button type="button" class="b" data-take="' + esc(p.id) + '">' +
      (on ? "übernommen ✓" : "Übernehmen") + "</button></div>" +
      '<div class="v">' + esc(p.title) + "</div>" + (p.hint ? '<div class="w">' + esc(p.hint) + "</div>" : "") + "</div>";
  }
  function paintSug() {
    var all = proposals();
    var html = '<div class="ws-sh">Lena schlägt vor</div>';
    var secs = store.cur === "all" || store.cur === 5 ? SECTIONS : [sectionByN(store.cur)];
    var any = false;
    secs.forEach(function (s) {
      if (!s) return;
      var list = all.filter(function (p) { return p.sec === s.n; });
      if (store.cur === "all" || store.cur === 5) {
        if (!list.length) return;
        html += '<div class="ws-g" style="--c:' + s.color + '">' + s.n + " · " + esc(s.name) + "</div>";
      }
      list.forEach(function (p) { html += card(p); any = true; });
    });
    if (!any) {
      html += '<div class="ws-empty">' + (store.cur === "all"
        ? "Noch keine Vorschläge. Sie entstehen aus der 01."
        : "Noch keine Vorschläge für diesen Abschnitt. Sie entstehen, während die 01 wächst.") + "</div>";
    }
    html += '<div class="ws-goalcard">5 · Gesund bleiben · Recall<small>Abstand festlegen, wenn 1 bis 4 durch sind</small></div>';
    sug.innerHTML = html;
  }

  function paintSlm() {
    var on = g.Lena01 && Lena01.activeTab && Lena01.activeTab() === "SLM";
    document.body.classList.toggle("ws-slm", !!on);
    slm.hidden = !on;
    if (!on) return;
    var items = (g.PerioLegend && PerioLegend.LEGENDS.SLM) || [];
    var m = Lena01.mundMarks ? Lena01.mundMarks() : {};
    var ja = items.filter(function (it) { return m[it.id]; }).length;
    slm.innerHTML = '<img src="/m/lena-01/slm-apnoe.jpg" alt="Atemweg im Schlaf, Verengung im Rachen">' +
      '<div class="q"><h3>STOP-BANG</h3><p>Antippen = Ja. Ab 3 × Ja ist das Risiko erhöht.</p><div class="qs">' +
      items.map(function (it) {
        return '<button type="button" data-sb="' + it.id + '" class="' + (m[it.id] ? "ja" : "") + '"><span>' + esc(it.label) +
          "</span><i>" + (m[it.id] ? "Ja" : "–") + "</i></button>";
      }).join("") + "</div>" +
      '<div class="score' + (ja >= 3 ? " hoch" : "") + '">' + ja + " von 8 Ja" + (ja >= 3 ? " · Risiko erhöht" : "") + "</div></div>";
  }

  function paintGoal() {
    var isGoal = store.cur === 5;
    goalPanel.hidden = !isGoal;
    if (!isGoal) return;
    var pr = progress();
    goalPanel.innerHTML = '<div class="ws-goalbig"><b>Gesund bleiben</b><span>Das Ziel: alles gemacht, der Patient bleibt gesund.</span>' +
      '<span class="bar"><i style="width:' + Math.round(100 * pr.done / 4) + '%"></i></span>' +
      "<span>" + pr.done + " von 4 Abschnitten erhoben · " + pr.taken + " von " + pr.all.length + " Behandlungen übernommen</span></div>" +
      '<div class="ws-goalrows">' + SECTIONS.map(function (s) {
        return '<div style="--c:' + s.color + '"><span class="d"></span>' + s.n + " · " + esc(s.name) +
          "<em>" + (store.done[s.n] ? "01 fertig" : "01 offen") + "</em></div>";
      }).join("") + "</div>";
  }

  // ── Takt: Aenderungen an der 01 (Diktat, Klick) nachziehen ─────────────
  var last = "";
  function tick() {
    var sig = "";
    try { sig = JSON.stringify(raw()) + "|" + (Lena01.activeTab ? Lena01.activeTab() : ""); } catch (_) {}
    if (sig !== last) {
      last = sig;
      paintNav(); paintAsk(); paintSug(); paintSlm();
      if (store.cur === "all" && Lena01.refreshLegend) Lena01.refreshLegend();
    }
  }

  function boot() {
    if (!g.Lena01 || !Lena01.setTabFilter) { setTimeout(boot, 150); return; }
    build();
    // perio.js bootet asynchron (Grafik laden) — Auswahl kurz danach setzen.
    setTimeout(function () { select(store.cur || "all"); }, 400);
    setInterval(tick, 1200);
  }
  if (document.readyState === "loading") window.addEventListener("DOMContentLoaded", boot);
  else boot();

  g.Lena01Worksheet = { select: select, sections: SECTIONS };
})(typeof globalThis !== "undefined" ? globalThis : window);
