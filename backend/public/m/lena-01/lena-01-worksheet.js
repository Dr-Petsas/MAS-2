/**
 * Lena 01 · Worksheet (Michael 11.12.2026, Dental).
 *
 * Nur aktiv mit ?ws=1. Legt sich um die vorhandene 01 (perio.js):
 *   oben eine Zeile: Allgemein, Stufen 1 bis 4 mit ihren 01-Reitern unter
 *   einer farbigen Klammer, am Ende gruen das Ziel (Recall);
 *   Ansicht „Befund“: echte 01-Grafik, rechts Lenas Vorschlaege je Stufe;
 *   Ansicht „Worksheet“: Termine aus dem Kalender, Dokumente, Uebergabe an die naechste Stufe;
 *   Ansicht „Patient“: derselbe Plan in Patientensprache, ohne Kosten.
 * Ins Worksheet kommt nur, was der Arzt anklickt. Gespeichert wird am
 * Patienten (lena-01-ws-store.js). ?demo=1 = Beispielpatient, ohne Speichern.
 */
(function (g) {
  "use strict";

  var qs = new URLSearchParams(location.search);
  if (qs.get("ws") !== "1") return;
  document.documentElement.classList.add("ws-on");

  var SECTIONS = [
    { n: 1, name: "Gesunde Zähne", tabs: ["general", "Pro", "Kons", "Chir", "Schleimhaeute"], color: "#587f8a" },
    { n: 2, name: "Gesundes Zahnfleisch", tabs: ["Par"], color: "#427f88" },
    { n: 3, name: "Neue Zähne", tabs: ["KFO", "IMP", "ZE"], color: "#2a7585" },
    { n: 4, name: "Funktion und Schlaf", tabs: ["KB", "SLM"], color: "#27806b" },
  ];
  var GOAL = { n: 5, name: "Gesund bleiben", sub: "Für einen gesunden Körper", color: "#1b8044" };
  var TAB_LABEL = { general: "Zahnstatus", Pro: "Pro", Kons: "Kons", Chir: "Chir", Schleimhaeute: "Schleimh.",
    Par: "Par", KFO: "KFO", IMP: "IMP", ZE: "ZE", KB: "KB", SLM: "SLM" };
  var Speicher = g.Lena01Speicher;
  var Weg = g.Lena01Weg;
  var Kal = g.Lena01Kalender;
  var Dok = g.Lena01Dokumente;
  var Zu = g.Lena01Zuordnung;
  var Plan = g.Lena01Plaene;
  var Hkp = g.Lena01Hkp;
  var Vid = g.Lena01Videos;

  // ui = nur Anzeige (dieses Fenster); stand = der Plan des Patienten.
  var ui = { cur: "all", view: "befund", mode: "hoeren", vorlage: "", dokFehler: {}, dokLaeuft: "" };
  var stand = leer();
  function leer() { return { posten: {}, termine: {}, dokumente: {}, uebergabe: {}, fertig: {}, befundAm: "" }; }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function iso(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function heute() { return iso(new Date()); }
  function tag(s) { var p = String(s || "").split("-"); return p.length === 3 ? p[2] + "." + p[1] + "." + p[0] : ""; }
  function tageZwischen(a, b) { return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000); }
  function sectionByN(n) { return SECTIONS.filter(function (s) { return s.n === n; })[0] || null; }
  function sectionOfTab(tab) {
    return SECTIONS.filter(function (s) { return s.tabs.indexOf(tab) >= 0; })[0] || SECTIONS[0];
  }
  function raw() { try { return Lena01.teethRaw(); } catch (_) { return {}; } }
  function posten() { return Object.keys(stand.posten).map(function (k) { return stand.posten[k]; }); }
  function postenVon(n) { return posten().filter(function (p) { return n === "all" || p.sec === n; }); }
  function offen(p) { return !p.erledigt; }
  function erledigtVon(ps) { return ps.filter(function (p) { return !offen(p); }).length; }
  function laufend() {
    var s = SECTIONS.filter(function (x) { return postenVon(x.n).some(offen); })[0];
    return s ? s.n : 5;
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
    var m = Lena01.mundMarks();
    Object.keys(m).forEach(function (id) { if (m[id] && tabOf[id]) out[tabOf[id]] = (out[tabOf[id]] || 0) + 1; });
    return out;
  }
  function proposals(n) {
    var list = [];
    try { list = Lena01Bedarf.propose(raw()) || []; } catch (_) {}
    return list.map(function (it) {
      return Object.assign({}, it, { sec: sectionOfTab(it.fach).n });
    }).filter(function (p) { return n === undefined || n === "all" || p.sec === n; });
  }

  function sichern() {
    Speicher.speichern(function () { return Object.assign({}, stand, { zaehne: raw() }); });
  }

  // Varianten (Krone ODER Fuellung) schliessen sich aus; gleiche Art (zwei
  // Implantate in einer Luecke) bleibt nebeneinander.
  function uebernehmen(p) {
    Object.keys(stand.posten).forEach(function (id) {
      var x = stand.posten[id];
      if (p.group && x.group === p.group && Weg.art(id) !== Weg.art(p.id) && offen(x)) delete stand.posten[id];
    });
    stand.posten[p.id] = { id: p.id, sec: p.sec, fach: p.fach, title: p.title, hint: p.hint || "", group: p.group || "",
      seit: new Date().toISOString(), erledigt: "" };
  }
  function gruppeBelegt(p) {
    return !!p.group && posten().some(function (x) { return x.group === p.group && Weg.art(x.id) !== Weg.art(p.id); });
  }

  // ── Grundgeruest ────────────────────────────────────────────────────────
  var nav, head, askBox, sug, slm, weg, viewSw, statusEl, stage01, schema01, heim01;
  function el(tagName, id) { var e = document.createElement(tagName); e.id = id; return e; }
  function build() {
    document.body.classList.add("ws");
    var hdr = document.querySelector("body > header");
    var eb = hdr.querySelector(".eyebrow");
    if (eb) eb.textContent = "LENA · WORKSHEET";
    nav = el("nav", "wsNav");
    nav.setAttribute("aria-label", "Stufen");
    hdr.parentNode.insertBefore(nav, hdr.nextSibling);

    viewSw = el("div", "wsView");
    viewSw.setAttribute("role", "group");
    viewSw.setAttribute("aria-label", "Ansicht");
    statusEl = el("span", "wsStatus");
    statusEl.setAttribute("role", "status");
    var skin = document.getElementById("skinSwitch");
    skin.parentNode.insertBefore(statusEl, skin);
    skin.parentNode.insertBefore(viewSw, skin);

    var left = document.querySelector(".half-schema .left-befund");
    head = el("div", "wsHead");
    askBox = el("div", "wsAsk");
    left.insertBefore(askBox, left.firstChild);
    left.insertBefore(head, askBox);
    sug = el("aside", "wsSug");
    heim01 = document.querySelector(".half-schema .schema-row");
    stage01 = heim01.querySelector(".stage-wrap");
    schema01 = document.getElementById("schemaStage");
    heim01.appendChild(sug);
    skin.querySelector('[data-skin="grafik"]').textContent = "Grafisch";
    skin.querySelector('[data-skin="schema"]').textContent = "Schematisch";
    // Grafisch oder schematisch: bleibt an diesem Arbeitsplatz so, wie zuletzt gewaehlt (Michael 12.12.2026).
    var merk = "lena01.darstellung";
    try { if (localStorage.getItem(merk) === "schema") skin.querySelector('[data-skin="schema"]').click(); } catch (_) {}
    skin.addEventListener("click", function () { try { localStorage.setItem(merk, schematisch() ? "schema" : "grafik"); } catch (_) {} });
    slm = el("div", "wsSlm");
    slm.hidden = true;
    document.querySelector(".half-schema .stage-wrap").appendChild(slm);
    weg = el("div", "wsWeg");
    document.querySelector(".half-schema").appendChild(weg);

    document.body.addEventListener("click", onClick);
    document.body.addEventListener("change", onChange);
    if (g.Lena01Ask) Lena01Ask.onPaint = function () { paintAsk(); };
  }

  function onClick(e) {
    var b = e.target.closest("[data-ws]");
    if (!b) return;
    var act = b.getAttribute("data-ws"), v = b.getAttribute("data-v");
    if (act === "sec") select(v === "all" ? "all" : Number(v));
    else if (act === "tab") { ui.view = "befund"; select(sectionOfTab(v).n, v); }
    else if (act === "view") { ui.view = v; select(v === "befund" && ui.cur === 5 ? "all" : ui.cur); }
    else if (act === "skin") { document.querySelector('#skinSwitch [data-skin="' + v + '"]').click(); paint(); weg.querySelector('[data-ws="skin"][data-v="' + v + '"]').focus(); }
    else if (act === "mode") {
      ui.mode = v;
      if (v === "interview") startInterview(); else if (g.Lena01Ask) Lena01Ask.stop();
      paint();
    } else if (act === "fertig") {
      stand.fertig[ui.cur] = heute();
      sichern();
      ui.view = "weg";
      select(ui.cur);
    } else if (act === "offen") {
      delete stand.fertig[ui.cur];
      sichern(); paint();
    } else if (act === "take") {
      var p = proposals().filter(function (x) { return x.id === v; })[0];
      if (stand.posten[v]) delete stand.posten[v]; else if (p) uebernehmen(p);
      sichern(); paint();
    } else if (act === "alle") {
      proposals(ui.cur).forEach(function (x) {
        // Je Gruppe nur die erste Variante; die Wahl bleibt beim Arzt.
        if (!stand.posten[x.id] && !gruppeBelegt(x)) uebernehmen(x);
      });
      sichern(); paint();
    } else if (act === "raus") {
      delete stand.posten[v];
      sichern(); paint();
    } else if (act === "termin") {
      Kal.waehlen(auftrag(v));
    } else if (act === "loesen") {
      delete stand.termine[v];
      sichern(); paint();
    } else if (act === "signr") {
      bereitstellen(v);
    } else if (act === "video") {
      var f = videoVon(v);
      if (f && f.fassungen.length) Vid.zeigen(f.name, f);
    } else if (act === "hkp") {
      hkpVorausfuellen();
    } else if (act === "planr" || act === "planr-neu") {
      planrOeffnen(v, act === "planr-neu");
    } else if (act === "vorlage") {
      ui.vorlage = ui.vorlage === v ? "" : v;
      paint();
      var wahl = weg.querySelector("select[data-wsc=vorlage]");
      if (wahl) wahl.focus({ preventScroll: true });
    } else if (act === "sb") {
      Lena01.setMund(v, !Lena01.mundMarks()[v]);
      tick();
    } else if (act === "demo") demoLaden(v === "plan");
  }
  function onChange(e) {
    var b = e.target.closest("[data-wsc]");
    if (!b) return;
    var act = b.getAttribute("data-wsc"), v = b.getAttribute("data-v");
    if (act === "vorlage") {
      var id = b.value;
      ui.vorlage = "";
      delete ui.dokFehler[v];
      Zu.merken("vorlage", v, id, Dok.name(id)).then(function (ok) {
        if (!ok && id) ui.dokFehler[v] = "Die Vorlage wurde nicht gespeichert. Bitte noch einmal wählen.";
        paint();
      });
      return;
    }
    var ziel = { dok: stand.dokumente, ueb: stand.uebergabe }[act];
    if (act === "erledigt") { if (stand.posten[v]) stand.posten[v].erledigt = b.checked ? heute() : ""; }
    else {
      var wert = b.checked ? heute() : "";
      if (wert) ziel[v] = wert; else delete ziel[v];
    }
    sichern();
    paint();
    // Neu gemalt: Fokus fuer die Tastatur zurueckgeben.
    var wieder = weg.querySelector('[data-wsc="' + act + '"][data-v="' + v + '"]');
    if (wieder) wieder.focus({ preventScroll: true });
  }

  function startInterview() {
    var s = sectionByN(ui.cur);
    if (s && g.Lena01Ask) Lena01Ask.start(function () { paintAsk(); }, { tabs: s.tabs });
  }

  function select(v, tab) {
    ui.cur = v;
    if (v === 5 && ui.view === "befund") ui.view = "weg";
    if (g.Lena01Ask) Lena01Ask.stop();
    var s = sectionByN(v);
    Lena01.setTabFilter(s ? s.tabs : null);
    Lena01.setTab(s ? (tab || s.tabs[0]) : "all");
    if (s && ui.view === "befund" && ui.mode === "interview" && !tab) startInterview();
    paint();
  }

  // ── Malen ───────────────────────────────────────────────────────────────
  function paint() {
    var c = document.body.classList;
    c.toggle("ws-allg", ui.cur === "all");
    c.toggle("ws-ohne-befund", ui.view !== "befund");
    lastTab = Lena01.activeTab();
    paintView();
    paintNav();
    weg.hidden = ui.view === "befund";
    if (ui.view !== "befund") { c.remove("ws-slm"); slm.hidden = true; }
    if (ui.view === "befund") { nachHause(); paintHead(); paintAsk(); paintSug(); paintSlm(); }
    else if (ui.view === "weg") paintWeg();
    else paintPatient();
  }
  function knoepfe(act, liste, wahl) {
    return liste.map(function (x) {
      return '<button type="button" data-ws="' + act + '" data-v="' + x[0] + '" aria-pressed="' + (wahl === x[0]) + '">' + x[1] + "</button>";
    }).join("");
  }
  function paintView() {
    viewSw.innerHTML = knoepfe("view", [["befund", "Befund"], ["weg", "Worksheet"], ["patient", "Patient"]], ui.view);
  }

  function stufenStand(s, cnt) {
    var ps = postenVon(s.n);
    if (ps.length) return erledigtVon(ps) + " von " + ps.length + " erledigt";
    if (stand.fertig[s.n]) return "01 fertig";
    var f = s.tabs.reduce(function (a, t) { return a + (cnt[t] || 0); }, 0);
    return f ? f + (f === 1 ? " Befund" : " Befunde") : "01 offen";
  }
  function stufenKnopf(v, titel, unter, mehr) {
    return '<button type="button" class="ws-t" data-ws="sec" data-v="' + v + '"' + (ui.cur === v ? ' aria-current="true"' : "") +
      "><b>" + titel + "</b><small>" + unter + "</small>" + (mehr || "") + "</button>";
  }
  function paintNav() {
    var cnt = tabCounts();
    var aktiv = ui.view === "befund" ? Lena01.activeTab() : "";
    var ps = posten(), er = erledigtVon(ps);
    nav.innerHTML = '<div class="ws-st ws-all' + (ui.cur === "all" ? " on" : "") + '">' + stufenKnopf("all", "Allgemein", "alle Stufen") + "</div>" +
      SECTIONS.map(function (s) {
        return '<div class="ws-st' + (ui.cur === s.n ? " on" : "") + '" style="--c:' + s.color + ";--k:" + s.tabs.length + '">' +
          stufenKnopf(s.n, s.n + " · " + esc(s.name), stufenStand(s, cnt)) + '<span class="ws-kl"></span><span class="ws-tabs">' +
          s.tabs.map(function (t) {
            return '<button type="button" data-ws="tab" data-v="' + t + '" class="' + (cnt[t] ? "hat" : "") + '" aria-pressed="' + (aktiv === t) + '">' +
              TAB_LABEL[t] + "</button>";
          }).join("") + "</span></div>";
      }).join("") +
      '<div class="ws-st ws-ziel' + (ui.cur === 5 ? " on" : "") + '">' + stufenKnopf(5, "5 · " + GOAL.name, GOAL.sub,
        '<span class="bar"><i style="width:' + (ps.length ? Math.round(100 * er / ps.length) : 0) + '%"></i></span><small>' +
        (ps.length ? er + " von " + ps.length + " erledigt" : "noch kein Plan") + "</small>") + "</div>";
  }

  function paintHead() {
    var s = sectionByN(ui.cur);
    if (!s) {
      head.innerHTML = '<div class="ws-h"><h2>Allgemein</h2><span>Alle Befunde in einer Grafik, rechts alle Vorschläge nach Stufe</span></div>';
      head.style.removeProperty("--c");
      return;
    }
    head.style.setProperty("--c", s.color);
    head.innerHTML = '<div class="ws-h"><h2>' + s.n + " · " + esc(s.name) + "</h2>" +
      '<div class="ws-mode" role="group" aria-label="Wie Lena die 01 erhebt">' +
      knoepfe("mode", [["interview", "Interview"], ["hoeren", "Zuhören"]], ui.mode) + "</div>" +
      (stand.fertig[s.n]
        ? '<button type="button" class="ws-btn ghost" data-ws="offen">01 wieder öffnen</button>'
        : '<button type="button" class="ws-btn" data-ws="fertig">01 fertig, zum Worksheet</button>') + "</div>";
  }

  function paintAsk() {
    var s = sectionByN(ui.cur);
    askBox.hidden = !s;
    if (!s) return;
    askBox.style.setProperty("--c", s.color);
    if (ui.mode === "interview" && g.Lena01Ask && Lena01Ask.isActive()) {
      var holder = document.createElement("div");
      if (Lena01Ask.paint(holder)) {
        askBox.innerHTML = '<span class="ws-who">Lena fragt</span>';
        askBox.appendChild(holder);
        return;
      }
    }
    var cnt = tabCounts();
    var leere = s.tabs.filter(function (t) { return !cnt[t]; }).map(function (t) { return TAB_LABEL[t]; });
    askBox.innerHTML = '<span class="ws-who">' + (ui.mode === "interview" ? "Lena ist durch" : "Lena hört zu") + "</span>" +
      (leere.length ? "<span>Noch ohne Befund: <b>" + leere.join(", ") + "</b></span>"
        : "<span>Alle Reiter dieser Stufe haben Befunde.</span>");
  }

  function card(p) {
    var on = !!stand.posten[p.id];
    return '<div class="ws-card' + (on ? " on" : "") + (p.warn ? " warn" : "") + '" style="--c:' + sectionByN(p.sec).color + '">' +
      '<div class="l">' + esc(TAB_LABEL[p.fach] || p.fach) +
      '<button type="button" class="b" data-ws="take" data-v="' + esc(p.id) + '" aria-pressed="' + on + '" aria-label="' +
      esc(p.title) + (on ? " ist übernommen" : " übernehmen") + '">' + (on ? "übernommen ✓" : "Übernehmen") + "</button></div>" +
      '<div class="v">' + esc(p.title) + "</div>" + (p.hint ? '<div class="w">' + esc(p.hint) + "</div>" : "") + "</div>";
  }
  function paintSug() {
    var list = proposals(ui.cur), top = sug.scrollTop;
    var neu = list.some(function (p) { return !stand.posten[p.id] && !gruppeBelegt(p); });
    var html = '<div class="ws-sh"><span>Lena schlägt vor</span>' +
      (neu ? '<button type="button" data-ws="alle">Alle übernehmen</button>' : "") + "</div>";
    SECTIONS.forEach(function (s) {
      var l = list.filter(function (p) { return p.sec === s.n; })
        .sort(function (a, b) { return Weg.rang(a) - Weg.rang(b); });
      if (!l.length) return;
      if (ui.cur === "all") html += '<div class="ws-g" style="--c:' + s.color + '">' + s.n + " · " + esc(s.name) + "</div>";
      html += l.map(card).join("");
    });
    if (!list.length) html += '<div class="ws-empty">Noch keine Vorschläge. Sie entstehen, sobald ein Befund eingetragen ist.</div>';
    sug.innerHTML = html;
    sug.scrollTop = top;
  }

  function paintSlm() {
    var on = Lena01.activeTab() === "SLM";
    document.body.classList.toggle("ws-slm", on);
    slm.hidden = !on;
    if (!on) return;
    var items = PerioLegend.LEGENDS.SLM, m = Lena01.mundMarks();
    var ja = items.filter(function (it) { return m[it.id]; }).length;
    slm.innerHTML = '<img src="/m/lena-01/slm-apnoe.jpg" alt="Atemweg im Schlaf, Verengung im Rachen">' +
      '<div class="q"><h3>STOP-BANG</h3><p>Antippen = Ja. Ab 3 × Ja ist das Risiko erhöht.</p><div class="qs">' +
      items.map(function (it) {
        return '<button type="button" data-ws="sb" data-v="' + it.id + '" aria-pressed="' + !!m[it.id] + '"><span>' + esc(it.label) +
          "</span><i>" + (m[it.id] ? "Ja" : "–") + "</i></button>";
      }).join("") + "</div>" +
      '<div class="score' + (ja >= 3 ? " hoch" : "") + '">' + ja + " von 8 Ja" + (ja >= 3 ? " · Risiko erhöht" : "") + "</div></div>";
  }

  // ── Worksheet (Arzt) ────────────────────────────────────────────────────
  function haken(act, id, am, label, sub) {
    return '<label class="ws-hk' + (am ? " on" : "") + '"><input type="checkbox" data-wsc="' + act + '" data-v="' + esc(id) + '"' +
      (am ? " checked" : "") + "><span>" + esc(label) + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span></label>";
  }
  function box(titel, inhalt) { return '<section class="ws-box"><h3>' + titel + "</h3>" + inhalt + "</section>"; }
  function stufenTitel(s) { return '<div class="ws-g" style="--c:' + s.color + '">' + s.n + " · " + esc(s.name) + "</div>"; }

  // Kalendertermin zu einer Karte: {t, weg}. weg = war verknuepft, steht aber
  // nicht mehr im Kalender (abgesagt). Solange die Liste fehlt, nichts behaupten.
  function kalTermin(key) {
    var id = stand.termine[key];
    if (!id) return { t: null, weg: false };
    var t = Kal.finde(id);
    return { t: t, weg: !t && Kal.geladen && !Kal.fehler };
  }
  function offeneTermine(sec) {
    return Weg.termine(postenVon(sec)).filter(function (x) {
      var k = kalTermin(x.key);
      return x.posten.some(offen) && (!stand.termine[x.key] || k.weg || (k.t && k.t.zustand === "verpasst"));
    });
  }
  /** Alles, was der Dialog „Termin waehlen“ zu einer Karte braucht. */
  function auftrag(key) {
    var alle = Weg.termine(posten()), i = alle.map(function (x) { return x.key; }).indexOf(key), x = alle[i];
    // Vorschlag ab dem Tag nach dem letzten Termin davor: die Reihenfolge bleibt.
    var ab = heute();
    alle.slice(0, i).forEach(function (y) {
      var t = kalTermin(y.key).t;
      if (t && Kal.iso(t.start) >= ab) ab = Kal.iso(Date.parse(t.start) + 86400000);
    });
    var freie = function () {
      var belegt = Object.keys(stand.termine).map(function (k) { return stand.termine[k]; });
      return Kal.liste.filter(function (t) { return !t.dieser && t.zustand === "geplant" && Date.parse(t.start) > Date.now() && belegt.indexOf(t.id) < 0; });
    };
    return { termin: x, wunsch: Weg.wunsch(x), ab: ab, frei: freie(), freie: freie,
      zuordnen: function (t) { stand.termine[key] = t.id; sichern(); paint(); },
      naechster: function () {
        var n = offeneTermine(x.sec).filter(function (y) { return y.key !== key; })[0];
        return n ? auftrag(n.key) : null;
      } };
  }

  function terminStatus(x, alle) {
    var k = kalTermin(x.key), t = k.t;
    if (alle) return ["ok", "erledigt", t];
    if (!stand.termine[x.key]) return ["", "Termin offen", null];
    if (k.weg) return ["weg", "Termin abgesagt", null];
    if (!t) return ["", Kal.fehler ? "Kalender nicht erreichbar" : "Kalender lädt …", null];
    if (t.zustand === "verpasst") return ["weg", "nicht erschienen", t];
    return ["da", t.zustand === "behandelt" ? "war da" : "Termin steht", t];
  }
  function terminKarte(x) {
    var alle = !x.posten.some(offen), st = terminStatus(x, alle), t = st[2];
    var knopf = function (act, text, klasse) {
      return '<button type="button" class="' + klasse + '" data-ws="' + act + '" data-v="' + esc(x.key) + '" aria-label="' + esc(text + ": " + x.title) + '">' + text + "</button>";
    };
    return '<section class="ws-termin' + (alle ? " fertig" : "") + '" style="--c:' + sectionByN(x.sec).color + '"><header><b>' + esc(x.title) +
      '</b><span class="ws-z ' + st[0] + '">' + st[1] + '</span><span class="ws-kal">' +
      (t ? "<span><b>" + Kal.tag(t.start) + ", " + Kal.uhr(t.start) + " Uhr</b><small>" + esc([t.motiv, t.arzt].filter(Boolean).join(" · ")) + "</small></span>" : "") +
      (alle ? "" : !stand.termine[x.key] || st[0] === "weg" ? knopf("termin", "Termin wählen", "ws-mini") : t && t.zustand === "geplant" ? knopf("loesen", "Lösen", "ws-leise") : "") +
      "</span></header>" +
      x.posten.map(function (p) {
        return '<div class="ws-zeile">' + haken("erledigt", p.id, p.erledigt, p.title, p.erledigt ? "erledigt am " + tag(p.erledigt) : p.hint) +
          (offen(p) ? '<button type="button" class="ws-x" data-ws="raus" data-v="' + esc(p.id) + '" aria-label="' + esc(p.title) +
            ' aus dem Worksheet nehmen">×</button>' : "") + "</div>";
      }).join("") + (alle ? "" : videoZeile(x.key)) + "</section>";
  }

  // ── Info-Videos aus ClonR ───────────────────────────────────────────────
  /** Video zum Besuchsgrund eines Termins. Vorrang: Behandler dieses Termins, dann der, bei dem der Patient gerade ist. */
  function videoVon(key) {
    var x = Weg.termine(posten()).filter(function (t) { return t.key === key; })[0];
    var z = x && Zu.finde("besuchsgrund", Weg.wunsch(x).key), t = x && kalTermin(key).t;
    var motiv = (t && t.motivId) || (z && z.id);
    if (!motiv) return null;
    var hier = Kal.liste.filter(function (y) { return y.dieser; })[0];
    var v = Vid.finde(motiv, [t && t.kalenderId, hier && hier.kalenderId]);
    return v && { motiv: motiv, name: (t && t.motivId && t.motiv) || (z && z.name) || x.title, fassungen: v.fassungen };
  }
  function videoKnopf(key, v) {
    return '<button type="button" class="ws-mini" data-ws="video" data-v="' + esc(key) + '" aria-label="' + esc("Video ansehen: " + v.name) + '">▶ Video ansehen</button>';
  }
  function videoZeile(key) {
    var v = videoVon(key);
    if (!v) return "";
    var f = v.fassungen[0];
    return '<div class="ws-video">' + (f && f.bild ? '<img src="' + esc(f.bild) + '" alt="">' : "") + "<span>" + (f ? "Info-Video „" : "Noch kein Info-Video in ClonR für „") + esc(v.name) + "“</span>" +
      (f ? videoKnopf(key, v) : "") + "</div>";
  }

  // ── Dokumente aus SignR ─────────────────────────────────────────────────
  /** Noetige Dokumente samt Stand. Dazu, was die Praxis am Besuchsgrund als Pflicht hinterlegt hat. */
  function dokumente(ps) {
    var schon = {}, out = [];
    Weg.dokumente(ps).forEach(function (d) {
      if (d.signr) {
        var z = Zu.finde("vorlage", d.id);
        d.s = z || !Dok.geladen ? Dok.stand(z && z.id, d.seit && Kal.iso(d.seit)) : { art: "laedt" };
        // Zwei Eingriffe, eine Vorlage: einmal genuegt. Es gilt die strengere Frist.
        if (d.s.vorlage && schon[d.s.vorlage]) {
          var a = schon[d.s.vorlage];
          if (d.s.art !== "unterschrieben") a.s = d.s;
          return;
        }
        if (d.s.vorlage) schon[d.s.vorlage] = d;
      }
      out.push(d);
    });
    Weg.termine(ps).forEach(function (t) {
      var z = t.posten.some(offen) && Zu.finde("besuchsgrund", Weg.wunsch(t).key);
      ((z && z.dokumente) || []).forEach(function (id) {
        var s = Dok.stand(id);
        if (schon[id] || !s.vorlage) return;
        out.push(schon[id] = { id: "signr-" + id, title: s.name, hint: "Pflicht bei " + z.name, sec: t.sec, signr: "pflicht", s: s });
      });
    });
    return out;
  }
  function zuordnen(ps) {
    Promise.all([
      // Erst der Besuchsgrund, daran haengt das Video.
      Zu.hole("besuchsgrund", Weg.termine(ps).filter(function (t) { return t.posten.some(offen); }).map(Weg.wunsch)).then(function () {
        return Vid.hole(Weg.termine(ps).filter(function (t) { return t.posten.some(offen); }).map(function (t) {
          var z = Zu.finde("besuchsgrund", Weg.wunsch(t).key), k = kalTermin(t.key).t;
          return (k && k.motivId) || (z && z.id);
        }));
      }),
      Zu.hole("vorlage", Weg.dokumente(ps).filter(function (d) { return d.signr; }).map(function (d) { return { key: d.id, text: d.signr }; })),
    ]).then(nachzeichnen);
  }
  function bereitstellen(id) {
    var d = dokumente(posten()).filter(function (x) { return x.id === id; })[0];
    if (!d || !d.s.vorlage || ui.dokLaeuft) return;
    ui.dokLaeuft = id; delete ui.dokFehler[id]; paint();
    Dok.bereitstellen(d.s.vorlage).then(function (r) {
      ui.dokLaeuft = "";
      if (!r.ok) {
        ui.dokFehler[id] = r.error === "arzt_felder" ? "Es fehlen noch Angaben des Arztes. Bitte im Termin unter Dokumente ergänzen und dort bereitstellen."
          : r.error === "keine_antwort" ? "Keine Antwort. Bitte im Termin unter Dokumente nachsehen."
          : "Das hat nicht geklappt. Bitte noch einmal versuchen.";
      }
      paint();
    });
  }
  // ── Plaene aus PlanR ────────────────────────────────────────────────────
  function planStand(d) { return Plan.stand(d.planr.module, d.seit && Kal.iso(d.seit)); }
  function planrOeffnen(id, neu) {
    var d = Weg.dokumente(posten()).filter(function (x) { return x.id === id; })[0];
    if (!d || !d.planr) return;
    delete ui.dokFehler[id];
    // Sofort weiterreichen: ein neuer Tab geht nur direkt auf den Klick auf.
    Plan.oeffnen(neu ? null : planStand(d).plan, { modul: d.planr.module[0], titel: d.title }).then(function (r) {
      if (!r.ok) {
        ui.dokFehler[id] = r.error === "demo" ? "Beispielplan: In der Demo öffnet sich PlanR nicht."
          : r.error === "blockiert" ? "Der Browser hat das neue Fenster blockiert. Bitte Pop-ups für Pickadoc erlauben."
          : "PlanR ließ sich nicht öffnen. Bitte über Sophie öffnen.";
      }
      paint();
    });
  }
  /** Lena fuellt den HKP vor: Befund und offener Zahnersatz aus dem Worksheet. */
  function hkpVorausfuellen() {
    var d = Weg.dokumente(posten()).filter(function (x) { return x.id === "hkp"; })[0];
    if (!d) return;
    delete ui.dokFehler.hkp;
    Hkp.waehlen({ posten: posten().filter(offen), teeth: raw(), befundAm: stand.befundAm, seit: d.seit,
      planr: Kal.kannBuchen ? function (id) {
        if (!id) return planrOeffnen("hkp", true);
        Plan.oeffnen({ modul: "hkp", nummer: id }).then(function (r) {
          if (!r.ok) { ui.dokFehler.hkp = "PlanR ließ sich nicht öffnen. Der Entwurf ist angelegt, bitte über Sophie öffnen."; paint(); }
        });
      } : null,
      angelegt: function (r) {
        if (Speicher.demo) Plan.demoPlan("hkp", "Heil- und Kostenplan", r.versorgungText, "wartet_auf_freigabe", "wartet auf Freigabe");
        Plan.laden().then(paint);
      } });
  }
  function planText(x) {
    var p = x.plan, geld = p.betrag ? (p.modul === "hkp" ? "Eigenanteil " : "") + p.betrag.toLocaleString("de-DE", { style: "currency", currency: "EUR" }) : "";
    return [p.bezeichnung || (p.modul === "hkp" ? "" : p.titel), x.art === "aelter" ? "älter als diese Planung, vom " + tag(Kal.iso(p.am)) : "", x.art === "genehmigt" && p.genehmigtAm ? "" : p.statusText, geld,
      x.mehr ? (x.mehr === 1 ? "1 weiterer Plan" : x.mehr + " weitere Pläne") : "", p.pruefen ? "Geburtsdatum nicht abgeglichen, bitte prüfen" : ""]
      .filter(Boolean).join(" · ");
  }
  function planZeile(d, am) {
    var x = planStand(d), p = x.plan;
    var knopf = function (act, text, klasse) {
      return Kal.kannBuchen ? '<button type="button" class="' + klasse + '" data-ws="' + act + '" data-v="' + esc(d.id) + '" aria-label="' + esc(text + ": " + d.title) + '">' + text + "</button>" : "";
    };
    var html;
    if (x.art === "genehmigt") {
      html = '<div class="ws-hk on auto"><span>' + esc(d.title) + "<small>" + esc((p.genehmigtAm ? "genehmigt am " + tag(Kal.iso(p.genehmigtAm)) + " · " : "") + planText(x)) + "</small></span></div>" + knopf("planr", "Öffnen", "ws-leise");
    } else {
      var ohne = Plan.planr === "fehlt", bald = !d.planr.anlegen;
      var sub = p ? "PlanR: " + planText(x) : x.art === "laedt" ? "PlanR lädt …" : x.art === "fehler" ? "PlanR ist gerade nicht erreichbar"
        : ohne ? d.hint : bald ? "Planer in PlanR noch nicht verfügbar" : "noch kein Plan in PlanR" + (d.planr.hinweis ? " · " + d.planr.hinweis : "");
      html = haken("dok", d.id, am, d.title, (am ? "von Hand abgehakt am " + tag(am) + (p ? " · " : "") : "") + (am && !p ? "" : sub));
      if (p) html += knopf("planr", "Öffnen", x.art === "da" ? "ws-mini" : "ws-leise");
      if (!am && !ohne && !bald && (x.art === "fehlt" || x.art === "aelter")) {
        html += d.id === "hkp" ? '<button type="button" class="ws-mini" data-ws="hkp" data-v="hkp">Von Lena vorausfüllen</button>' : knopf("planr-neu", "In PlanR anlegen", "ws-mini");
      }
    }
    html = '<div class="ws-zeile">' + html + "</div>";
    if (ui.dokFehler[d.id]) html += '<p class="ws-df' + (Speicher.demo ? " info" : "") + '" role="alert">' + esc(ui.dokFehler[d.id]) + "</p>";
    return html;
  }
  /** Tag der HKP-Zusage: aus PlanR, sonst von Hand abgehakt. */
  function hkpZusage() {
    var d = Weg.dokumente(posten()).filter(function (x) { return x.id === "hkp"; })[0], x = d && planStand(d);
    return (x && x.art === "genehmigt" && x.plan.genehmigtAm && Kal.iso(x.plan.genehmigtAm)) || stand.dokumente.hkp || "";
  }

  function dokZeile(d) {
    var am = stand.dokumente[d.id], s = d.s;
    if (d.planr) return planZeile(d, am);
    if (!s) return haken("dok", d.id, am, d.title, am ? "liegt vor seit " + tag(am) : d.hint);
    var titel = s.name || d.title;
    if (s.art === "unterschrieben") {
      return '<div class="ws-hk on auto"><span>' + esc(titel) + "<small>in SignR unterschrieben am " + tag(s.am) + "</small></span></div>";
    }
    var knopf = function (act, text, klasse) {
      return '<button type="button" class="' + klasse + '" data-ws="' + act + '" data-v="' + esc(d.id) + '" aria-label="' + esc(text + ": " + titel) + '"' +
        (ui.dokLaeuft ? " disabled" : "") + ">" + text + "</button>";
    };
    var sub = {
      bereitgestellt: "bereitgestellt, Unterschrift fehlt", auswahl: "in SignR ausgewählt, noch nicht bereitgestellt",
      frueher: "zuletzt unterschrieben am " + tag(s.am) + ", für diese Behandlung neu nötig", abgelaufen: "Unterschrift ist abgelaufen",
      keine: "noch keine Vorlage aus SignR zugeordnet", laedt: "SignR lädt …", fehler: "SignR ist gerade nicht erreichbar",
    }[s.art] || d.hint;
    var html = haken("dok", d.id, am, titel, am ? "von Hand abgehakt am " + tag(am) : sub);
    if (!am) {
      if (Kal.kannBuchen && /^(fehlt|auswahl|frueher|abgelaufen)$/.test(s.art)) html += knopf("signr", ui.dokLaeuft === d.id ? "Moment …" : "Bereitstellen", "ws-mini");
      if (d.signr !== "pflicht" && Dok.vorlagen.length && /^(keine|fehlt)$/.test(s.art)) html += knopf("vorlage", s.art === "keine" ? "Vorlage wählen" : "ändern", "ws-leise");
    }
    html = '<div class="ws-zeile">' + html + "</div>";
    if (ui.vorlage === d.id) {
      html += '<label class="ws-vl">Vorlage aus SignR, gilt ab jetzt für die Praxis<select data-wsc="vorlage" data-v="' + esc(d.id) + '"><option value="">Bitte wählen</option>' +
        Dok.vorlagen.map(function (v) { return '<option value="' + esc(v.id) + '"' + (v.id === s.vorlage ? " selected" : "") + ">" + esc(v.name) + "</option>"; }).join("") + "</select></label>";
    }
    if (ui.dokFehler[d.id]) html += '<p class="ws-df" role="alert">' + esc(ui.dokFehler[d.id]) + "</p>";
    return html;
  }

  /** Malt die Flaeche neu; die echte 01 wird dafuer kurz nach Hause geholt und danach in ihren Platz gesetzt. */
  function wegMalen(html) {
    nachHause();
    weg.innerHTML = html;
    var platz = weg.querySelector(".ws-01");
    if (platz) { platz.appendChild(stage01); platz.appendChild(schema01); }
  }
  function nachHause() {
    if (!weg.contains(stage01)) return;
    heim01.insertBefore(stage01, sug);
    heim01.insertBefore(schema01, sug);
  }
  function schematisch() { return document.body.classList.contains("skin-schema"); }
  /** Die 01 im Abschnitt: dieselbe Grafik bzw. dasselbe Schema wie im Befund, hier nur zum Ansehen. */
  function box01(s) {
    var tabOf = PerioLegend.FINDING_TAB, art = {}, zaehne = {}, hier = [], sonst = [];
    Object.keys(PerioLegend.LEGENDS).forEach(function (t) { (PerioLegend.LEGENDS[t] || []).forEach(function (it) { art[it.id] = art[it.id] || it; }); });
    // Zur Stufe gehoert auch der Befund, aus dem ihre Behandlung kommt (Brücke 25: Zahn fehlt 25).
    var geplant = s ? postenVon(s.n).map(function (p) { return p.id; }).join(" ").match(/\d{2}/g) || [] : [];
    var dazu = function (id, zahn) {
      var tab = id === "paro" ? "Par" : tabOf[id];
      if (!art[id]) return;
      if (!zaehne[id]) zaehne[id] = [];
      if ((!s || s.tabs.indexOf(tab) >= 0 || geplant.indexOf(String(zahn)) >= 0) && hier.indexOf(id) < 0) hier.push(id);
      if (zahn && zaehne[id].indexOf(zahn) < 0) zaehne[id].push(zahn);
    };
    Lena01.snapshot().teeth.forEach(function (t) { (t.ids || []).forEach(function (id) { dazu(id, t.fdi); }); });
    Object.keys(Lena01.mundMarks()).forEach(function (id) { dazu(id, 0); });
    // Die 01 zeigt immer alle Zaehne, also erklaert die Legende auch, was aus anderen Stufen eingezeichnet ist.
    sonst = Object.keys(zaehne).filter(function (id) { return hier.indexOf(id) < 0 && zaehne[id].length; });
    // Eigene Verlaufs-Namen: die gleichen Symbole stehen ausgeblendet in der Befund-Legende, von dort kaeme keine Farbe.
    var symbol = function (id) { return PerioLegend.iconSvg(art[id].icon).replace(/(id="|url\(#)/g, "$1ws-" + id + "-"); };
    var legende = function (titel, ids, klasse) {
      return '<div class="ws-leg ' + klasse + '"><h4>' + titel + "</h4>" + (ids.length ? "<ul>" + ids.map(function (id) {
        return '<li><i aria-hidden="true">' + symbol(id) + "</i><span>" + esc(art[id].label) +
          (zaehne[id].length ? "<b>" + zaehne[id].join(", ") + "</b>" : "") + "</span></li>";
      }).join("") + "</ul>" : "<p>keine eingetragen</p>") + "</div>";
    };
    var taschen = s && s.n === 2 && !schematisch() ? '<p class="ws-tasche"><b>Taschentiefe in mm</b><span>1–3</span><span class="m">4–5</span><span class="h">ab 6</span></p>' : "";
    return '<section class="ws-box ws-box01"><header><h3>01' + (stand.befundAm ? " vom " + tag(stand.befundAm) : "") + "</h3>" +
      '<div class="ws-skin" role="group" aria-label="Darstellung der 01">' + knoepfe("skin", [["grafik", "Grafisch"], ["schema", "Schematisch"]], schematisch() ? "schema" : "grafik") + "</div>" +
      (s || ui.cur === "all" ? '<button type="button" class="ws-leise" data-ws="view" data-v="befund">Befund bearbeiten</button>' : "") + "</header>" +
      '<div class="ws-01"></div>' +
      taschen + legende(s ? "Legende · Befunde dieser Stufe" : "Legende", hier, "") + (sonst.length ? legende("Außerdem in der 01", sonst, "sonst") : "") + "</section>";
  }

  function paintWeg() {
    var s = sectionByN(ui.cur), zielSicht = ui.cur === 5;
    var html = '<div class="ws-wh" style="--c:' + (zielSicht ? GOAL.color : s ? s.color : "#1f2a30") + '"><h2>' +
      (zielSicht ? "5 · " + GOAL.name : s ? s.n + " · " + esc(s.name) : "Alle Stufen") + '</h2><span class="ws-kz">' + kennzahl() + "</span>" +
      (s ? '<button type="button" class="ws-btn ghost" data-ws="sec" data-v="' + (s.n + 1) + '">Weiter: ' + (s.n + 1) + " · " +
        esc((sectionByN(s.n + 1) || GOAL).name) + "</button>" : "") + "</div>";
    if (zielSicht) { wegMalen(html + zielInhalt()); return; }

    var ps = postenVon(ui.cur);
    zuordnen(ps);
    var rest = proposals(ui.cur).filter(function (p) { return !stand.posten[p.id] && !gruppeBelegt(p); });
    var t = Weg.termine(ps), letzte = 0;
    var termine = t.map(function (x) {
      var kopf = ui.cur === "all" && x.sec !== letzte ? stufenTitel(sectionByN(x.sec)) : "";
      letzte = x.sec;
      return kopf + terminKarte(x);
    }).join("") || '<div class="ws-leer"><b>Noch nichts übernommen</b><span>' +
      (rest.length ? "Lena hat aus der 01 " + rest.length + (rest.length === 1 ? " Vorschlag." : " Vorschläge.") : "Für diese Stufe gibt es keinen Vorschlag.") + "</span><p>" +
      (rest.length ? '<button type="button" class="ws-btn" data-ws="alle">Alle übernehmen</button>' : "") +
      '<button type="button" class="ws-btn ghost" data-ws="view" data-v="befund">Zum Befund</button></p></div>';

    var docs = dokumente(ps).map(dokZeile).join("") || '<p class="ws-empty">Nichts vorzubereiten.</p>';
    var seite = box("Dokumente", docs);
    if (s) {
      var sb = Object.keys(Lena01.mundMarks()).some(function (k) { return /^sb_/.test(k); });
      seite += box("Nebenbei für " + (s.n < 4 ? "Stufe " + (s.n + 1) : "den Recall"), Weg.UEBERGABE[s.n].map(function (u) {
        var k = s.n + "-" + u[0], am = stand.uebergabe[k];
        if (u[0] === "sb" && sb) return '<div class="ws-hk on auto"><span>' + esc(u[1]) + "<small>schon im Reiter SLM beantwortet</small></span></div>";
        return haken("ueb", k, am, u[1], am ? "erledigt am " + tag(am) : "");
      }).join(""));
    }
    if (rest.length && t.length) {
      seite += box("Noch nicht übernommen", rest.map(function (p) {
        return '<div class="ws-zeile"><span class="ws-off">' + esc(p.title) + '</span><button type="button" class="ws-mini" data-ws="take" data-v="' +
          esc(p.id) + '" aria-label="' + esc(p.title) + ' übernehmen">Übernehmen</button></div>';
      }).join(""));
    }
    wegMalen(html + '<div class="ws-cols"><div class="ws-c1"><h3>Termine in dieser Reihenfolge</h3>' + termine + '</div><div class="ws-c2">' + box01(s) + seite + "</div></div>");
  }

  // Michaels Kennzahl: Tage vom Befund bis zur HKP-Zusage. Nur echte Daten.
  function kennzahl() {
    if (!stand.befundAm) return "";
    var txt = "Befund vom " + tag(stand.befundAm), hkp = hkpZusage();
    var tage = function (n) { return n + (n === 1 ? " Tag" : " Tagen"); };
    if (hkp) return txt + " · HKP-Zusage nach " + tage(Math.max(0, tageZwischen(stand.befundAm, hkp)));
    if (Weg.dokumente(posten()).some(function (d) { return d.id === "hkp"; })) return txt + " · HKP-Zusage offen";
    return txt;
  }
  function zielInhalt() {
    var ps = posten(), durch = ps.length && !ps.some(offen);
    return '<div class="ws-goalbig"><b>' + (durch ? "Geschafft. Ab jetzt gesund bleiben." : GOAL.sub) + "</b><span>" +
      (durch ? "Alle übernommenen Behandlungen sind erledigt." : "Die Nachsorge beginnt, wenn die Stufen davor erledigt sind.") +
      '</span></div>' + box01(null) + '<div class="ws-goalrows">' + SECTIONS.map(function (s) {
        var eig = postenVon(s.n);
        return '<button type="button" data-ws="sec" data-v="' + s.n + '" style="--c:' + s.color + '"><b>' + s.n + " · " + esc(s.name) + "</b><span>" +
          (eig.length ? erledigtVon(eig) + " von " + eig.length + " erledigt" : stand.fertig[s.n] ? "nichts übernommen" : "01 offen") + "</span></button>";
      }).join("") + "</div>" + box("Nachsorge", [["recall", "Recall-Abstand festgelegt"], ["upt", "UPT-Termine nach Zahnfleischbehandlung"],
        ["schiene", "Schienenkontrolle"]].map(function (u) {
        var k = "5-" + u[0], am = stand.uebergabe[k];
        return haken("ueb", k, am, u[1], am ? "seit " + tag(am) : "");
      }).join(""));
  }

  // ── Patient ─────────────────────────────────────────────────────────────
  function paintPatient() {
    var ps = posten(), jetzt = laufend(), er = erledigtVon(ps), rest = ps.length - er, gezeigt = {};
    zuordnen(postenVon(jetzt));
    var stufen = SECTIONS.filter(function (s) { return postenVon(s.n).length; }).map(function (s) {
      var eig = postenVon(s.n), ok = !eig.some(offen);
      var schritte = s.n !== jetzt ? "" : "<ul>" + Weg.termine(eig).map(function (t) {
        var tOk = !t.posten.some(offen), d = kalTermin(t.key).t;
        // Dasselbe Video nur einmal, auch wenn es zu mehreren Terminen gehoert.
        var v = tOk ? null : videoVon(t.key), zeigeVideo = v && v.fassungen.length && !gezeigt[v.motiv];
        if (zeigeVideo) gezeigt[v.motiv] = true;
        return Weg.patient(t).map(function (x, i) {
          return '<li class="' + (tOk ? "ok" : "") + '"><b>' + esc(x.title) + (x.zaehne > 1 ? " an " + x.zaehne + " Zähnen" : "") + "</b><span>" + esc(x.text) +
            "</span><em>" + (tOk ? "Erledigt" : d && d.zustand !== "verpasst" ? "Ihr Termin: " + Kal.tag(d.start) + ", " + Kal.uhr(d.start) + " Uhr" : "Termin folgt") + "</em>" + (zeigeVideo && !i ? videoKnopf(t.key, v) : "") + "</li>";
        }).join("");
      }).join("") + "</ul>";
      return '<div class="ph-st' + (ok ? " ok" : s.n === jetzt ? " jetzt" : "") + '" style="--c:' + s.color + '"><b>' + esc(s.name) + "</b><small>" +
        (ok ? "geschafft" : s.n === jetzt ? "läuft gerade" : "kommt danach") + "</small>" + schritte + "</div>";
    }).join("");
    wegMalen('<div class="ws-pat"><div class="ws-ph"><div class="ph-hd"><small>Ihr Behandlungsweg</small><b>' +
      (!ps.length ? "Ihr Plan entsteht gerade" : !rest ? "Geschafft!" : "Noch " + rest + (rest === 1 ? " Behandlung" : " Behandlungen")) +
      '</b><span class="bar"><i style="width:' + (ps.length ? Math.round(100 * er / ps.length) : 0) + '%"></i></span></div><div class="ph-b">' + stufen +
      '<div class="ph-st ziel' + (ps.length && !rest ? " ok" : "") + '" style="--c:' + GOAL.color + '"><b>' + GOAL.name + "</b><small>" + GOAL.sub + "</small></div></div></div>" +
      '<div class="ws-pt"><h2>So sieht es der Patient</h2><p>Nur was Sie übernommen haben, in einfachen Worten und ohne Kosten. Die laufende Stufe steht im Detail, die nächsten nur mit Namen.</p>' +
      "<p>Das ist eine Vorschau. Es wird nichts an den Patienten geschickt.</p>" +
      '<button type="button" class="ws-btn ghost" data-ws="view" data-v="weg">Zurück zum Worksheet</button></div></div>');
  }

  // ── Takt: Aenderungen an der 01 (Diktat, Klick) nachziehen ─────────────
  var lastZ = null, lastTab = "";
  function tick() {
    var z = JSON.stringify(raw()), t = Lena01.activeTab();
    if (z === lastZ && t === lastTab) return;
    if (z !== lastZ) {
      lastZ = z;
      if (!stand.befundAm && (Lena01.snapshot().count || Object.keys(Lena01.mundMarks()).length)) stand.befundAm = heute();
      sichern();
      if (ui.cur === "all") Lena01.refreshLegend();
    }
    lastTab = t;
    // Im Worksheet nicht neu malen, waehrend jemand ein Datum eingibt.
    if (ui.view !== "befund" && weg.contains(document.activeElement)) { paintNav(); return; }
    paint();
  }

  function einspielen(s) {
    stand = leer();
    Object.keys(stand).forEach(function (k) { if (s && s[k]) stand[k] = s[k]; });
    Lena01.loadTeeth(Object.assign({ mund: { mark: {}, region: {} } }, JSON.parse(gesund), (s && s.zaehne) || {}));
    lastZ = JSON.stringify(raw());
  }

  // ── Demo: erfundener Beispielpatient, wird nie gespeichert ─────────────
  var gesund = "{}";
  function demoLaden(mitPlan) {
    Kal.liste = [];
    Dok.demoLeer();
    Plan.demoLeer();
    einspielen({ befundAm: heute() });
    Lena01.applyBefund01([
      { zaehne: [36], befund: "karies", flaechen: ["mesial", "okklusal"] },
      { zaehne: [37], befund: "karies", flaechen: ["okklusal"] },
      { zaehne: [46], befund: "insuffizient", flaechen: ["okklusal", "distal"] },
      { zaehne: [18], befund: "zahn_zerstoert" },
      { zaehne: [25], befund: "zahn_fehlt" },
      { zaehne: [31, 32, 41, 42], befund: "zahnstein" },
      { zaehne: [13, 23], befund: "schliffmarken" },
      { zaehne: [], befund: "gingivitis", region: "generalisiert" },
      { zaehne: [], befund: "sb_schnarchen" }, { zaehne: [], befund: "sb_muede" }, { zaehne: [], befund: "sb_blutdruck" },
    ]);
    if (mitPlan) {
      var wahl = ["pzr", "fu-36", "fu-37", "fu-ern-46", "ext-18", "br-25", "kb-schiene", "slm-ueberweisung"];
      proposals().forEach(function (p) { if (wahl.indexOf(p.id) >= 0) uebernehmen(p); });
      var d = new Date();
      d.setDate(d.getDate() + 7);
      while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() + 1);
      d.setHours(9, 30, 0, 0);
      var war = new Date();
      do { war.setDate(war.getDate() - 1); } while (war.getDay() === 0 || war.getDay() === 6);
      war.setHours(10, 0, 0, 0);
      stand.befundAm = iso(war);
      stand.posten.pzr.erledigt = iso(war);
      Dok.liste = [{ id: "demodok", vorlage: "demo-pzr", name: "", zustand: "unterschrieben", am: war.toISOString(), bis: "" }];
      stand.fertig[1] = iso(war);
      Kal.liste = [
        Kal.demoTermin(war, "PRO Professionelle Zahnreinigung", "Prophylaxe (Beispiel)", 30),
        Kal.demoTermin(d, "KCH Füllung groß", "Praxis (Beispiel)", 90),
      ];
      Kal.liste[0].zustand = "behandelt";
      stand.termine["1-prophylaxe"] = Kal.liste[0].id;
      stand.termine["1-kons-3"] = Kal.liste[1].id;
    }
    lastZ = JSON.stringify(raw());
    ui.view = mitPlan ? "weg" : "befund";
    ui.mode = "hoeren";
    select(mitPlan ? 1 : "all");
  }

  Speicher.melden = function (was, wann) {
    if (!statusEl) return;
    statusEl.className = was;
    if (was === "demo") {
      statusEl.innerHTML = '<span>Demo, erfundener Patient</span><button type="button" data-ws="demo" data-v="neu">Von vorn</button>' +
        '<button type="button" data-ws="demo" data-v="plan">Mit Plan</button>';
      return;
    }
    var uhr = wann ? " " + new Date(wann).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
    statusEl.textContent = { gespeichert: "Gespeichert" + uhr, speichert: "Speichert …", ohne: "Kein Termin, wird nicht gespeichert",
      ladefehler: "Keine Verbindung. Änderungen werden nicht gespeichert, bitte neu laden.",
      fehler: "Noch nicht gespeichert, neuer Versuch läuft. Fenster offen lassen.",
      veraltet: "In einem anderen Fenster geändert, neuer Stand geladen" }[was] || "";
  };
  Speicher.veraltet = function (s) { einspielen(s); paint(); };

  // Neue Daten von aussen: malen und der Tastatur ihren Platz lassen. Eine
  // offene Auswahlliste bleibt unberuehrt.
  var gemalt = "";
  function nachzeichnen() {
    if (ui.view === "befund") return;
    var a = document.activeElement, drin = weg.contains(a) ? a : null;
    if (drin && drin.tagName === "SELECT") return;
    var neu = JSON.stringify([Kal.liste, Kal.fehler, Kal.geladen, Kal.kannBuchen, Dok.liste, Dok.vorlagen, Dok.fehler, Plan.liste, Plan.fehler, Plan.geladen, Plan.planr, dokumente(posten()), Weg.termine(posten()).map(function (t) { return videoVon(t.key); }), ui.cur, ui.view]);
    if (neu === gemalt) return;
    gemalt = neu;
    var act = drin && (drin.getAttribute("data-ws") || drin.getAttribute("data-wsc")), v = drin && drin.getAttribute("data-v");
    paint();
    if (!act) return;
    var w = weg.querySelector('[data-ws="' + act + '"][data-v="' + v + '"], [data-wsc="' + act + '"][data-v="' + v + '"]');
    if (w) w.focus({ preventScroll: true });
  }

  function boot() {
    // perio.js laedt die Grafik asynchron; erst danach gibt es Zaehne.
    if (!g.Lena01 || !Lena01.setTabFilter || !Lena01.selectTooth(Lena01.getSelected() || 11)) { setTimeout(boot, 120); return; }
    build();
    gesund = JSON.stringify(raw());
    Speicher.laden().then(function (s) {
      if (Speicher.demo) demoLaden(false);
      else {
        einspielen(s);
        // Wer mit laufendem Plan kommt, landet dort, wo es weitergeht.
        if (posten().length) ui.view = "weg";
        select(posten().length ? laufend() : "all");
      }
      setInterval(tick, 1000);
      Kal.start().then(nachzeichnen);
      Dok.laden().then(nachzeichnen);
      Plan.laden().then(nachzeichnen);
      if (Speicher.demo) return;
      // Im Kalender verschoben oder abgesagt: nachziehen, wenn jemand hinsieht.
      var zuletzt = Date.now();
      var holen = function () {
        if (document.hidden || Date.now() - zuletzt < 15000) return;
        zuletzt = Date.now();
        Promise.all([Kal.laden(), Dok.laden(), Plan.laden()]).then(nachzeichnen);
      };
      g.addEventListener("focus", holen);
      setInterval(function () { if (Date.now() - zuletzt >= 120000) holen(); }, 30000);
    });
  }
  if (document.readyState === "loading") g.addEventListener("DOMContentLoaded", boot);
  else boot();

  g.Lena01Worksheet = { select: select, sections: SECTIONS, stand: function () { return stand; } };
})(typeof globalThis !== "undefined" ? globalThis : window);
