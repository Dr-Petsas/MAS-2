/**
 * Lena 01 · Worksheet und Kalender (Michael 12.12.2026).
 *
 * Termine im Worksheet sind echte Kalendertermine, gemerkt wird nur ihre Nummer.
 *   Lesen:  /treatment/lena-worksheet/termine (Web-App und iPad). Verschoben
 *           oder abgesagt wird im Kalender, das Worksheet zieht nach.
 *   Buchen: macht die Web-App, die dieses Fenster einbettet. Freie Zeiten und
 *           Speichern laufen ueber denselben Code wie im Kalender; hierher
 *           kommt nur die Auswahl (postMessage lena-kalender).
 * ?demo=1: erfundener Kalender im Fenster, es wird nichts gebucht.
 */
(function (g) {
  "use strict";
  if (!g.Lena01Speicher) return;
  var demo = Lena01Speicher.demo;
  var K = g.Lena01Kalender = { liste: [], geladen: false, fehler: false, kannBuchen: false, tz: "Europe/Berlin", optionen: null, geaendert: function () {} };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }
  function teil(d, o) { return new Intl.DateTimeFormat("de-DE", Object.assign({ timeZone: K.tz }, o)).format(new Date(d)); }
  K.tag = function (d) { return teil(d, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }); };
  K.uhr = function (d) { return teil(d, { hour: "2-digit", minute: "2-digit" }); };
  K.iso = function (d) { return new Intl.DateTimeFormat("en-CA", { timeZone: K.tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(d)); };
  K.finde = function (id) { return K.liste.filter(function (t) { return t.id === id; })[0] || null; };

  // ── Anfragen an die Web-App ─────────────────────────────────────────────
  var offen = {}, nr = 0;
  g.addEventListener("message", function (e) {
    var d = e.data;
    if (e.source !== g.parent || !d || d.type !== "lena-kalender-antwort" || !offen[d.id]) return;
    offen[d.id](d);
    delete offen[d.id];
  });
  function web(was, daten, frist) {
    if (g.parent === g) return Promise.resolve({ ok: false, error: "keine_webapp" });
    return Lena01Zugang.kopf().then(function () {
      var ziel = Lena01Zugang.eltern();
      if (!ziel) return { ok: false, error: "keine_webapp" };
      return new Promise(function (fertig) {
        var id = "k" + (++nr);
        offen[id] = fertig;
        setTimeout(function () { if (offen[id]) { delete offen[id]; fertig({ ok: false, error: "keine_antwort" }); } }, frist);
        g.parent.postMessage({ type: "lena-kalender", id: id, was: was, daten: daten || {}, appointmentId: Lena01Zugang.ids().appointmentId }, ziel);
      });
    });
  }

  // ── Demo: erfundener Kalender ───────────────────────────────────────────
  var DEMO_OPT = { ok: true, tz: "Europe/Berlin", vorKalender: "demo-1",
    kalender: [{ id: "demo-1", name: "Praxis (Beispiel)" }, { id: "demo-2", name: "Prophylaxe (Beispiel)" }],
    // Die echten Besuchsgruende aus dem Pickadoc-Katalog Zahnmedizin (Nummer = blueprintId), damit Termin und Video in der Demo wie in der Praxis heissen.
    motive: [
      ["pro-professionelle-zahnreinigung-30min", "PRO Professionelle Zahnreinigung", 30],
      ["kch-fuellung-gross-90min", "KCH Füllung groß", 90],
      ["kch-endo-gross-90min", "KCH Endo groß", 90],
      ["kch-extraktion-klein-15min", "KCH Extraktion klein", 15],
      ["kch-osteotomie-klein-30min", "KCH Osteotomie klein", 30],
      ["kch-wsr-klein-30min", "KCH WSR klein", 30],
      ["kch-kontrolluntersuchung-15min", "KCH Kontrolluntersuchung", 15],
      ["par-1-besprechung-planerstellung-15min", "PAR 1 Besprechung, Planerstellung", 15],
      ["par-3-antiinfektioese-therapie-ait-geschlossen-60min", "PAR 3 Antiinfektiöse Therapie (AIT) geschlossen", 60],
      ["imp-implantation-op-klein-30min", "IMP Implantation OP klein", 30],
      ["imp-kontrolluntersuchung-15min", "IMP Kontrolluntersuchung", 15],
      ["ze-praep-klein-45min", "ZE Präp klein", 45],
      ["ze-praep-gross-90min", "ZE Präp groß", 90],
      ["ze-abformung-scan-30min", "ZE Abformung / Scan", 30],
      ["kb-abformung-scan-15min", "KB Abformung / Scan", 15],
      ["kb-klin-funktionsanalyse-30min", "KB Klin. Funktionsanalyse", 30],
      ["slm-besprechung-15min", "SLM Besprechung", 15],
    ].map(function (m) { return { id: m[0], name: m[1], dauer: m[2], gruppe: "Zahnmedizin" }; }) };
  function demoWeb(was, d) {
    if (was === "optionen") return DEMO_OPT;
    var m = DEMO_OPT.motive.filter(function (x) { return x.id === d.motivId; })[0];
    if (was === "zeiten") {
      var out = [], tag = new Date(d.ab + "T00:00:00");
      for (var i = 0; i < 14; i++, tag.setDate(tag.getDate() + 1)) {
        var w = tag.getDay();
        if (w === 0 || w === 6 || /-(12-25|12-26|01-01)$/.test(K.iso(tag))) continue;
        [[8, 0], [9, 30], [11, 0], [14, 0], [15, 30]].forEach(function (h, n) {
          if ((tag.getDate() + n + d.kalenderId.length) % 3 === 0) return;
          var t = new Date(tag); t.setHours(h[0], h[1], 0, 0);
          var belegt = K.liste.some(function (x) { return Math.abs(Date.parse(x.start) - t.getTime()) < 3600000; });
          if (t > new Date() && !belegt) out.push(t.toISOString());
        });
      }
      return { ok: true, zeiten: out, weiterAb: K.iso(tag) };
    }
    var kal = DEMO_OPT.kalender.filter(function (x) { return x.id === d.kalenderId; })[0];
    return { ok: true, termin: K.demoTermin(d.start, m.name, kal.name, m.dauer) };
  }
  var demoNr = 0;
  K.demoTermin = function (start, motiv, arzt, dauer) {
    return { id: "demotermin" + (++demoNr), start: new Date(start).toISOString(), ende: new Date(Date.parse(start) + dauer * 60000).toISOString(),
      motiv: motiv, arzt: arzt, zustand: "geplant", dieser: false };
  };
  K.frag = frag;
  function frag(was, daten, frist) {
    return demo ? Promise.resolve(demoWeb(was, daten || {})) : web(was, daten, frist || 25000);
  }

  K.laden = function () {
    if (demo) { K.geladen = true; return Promise.resolve(); }
    return Lena01Speicher.ruf("termine").then(function (j) {
      if (!j.ok) throw new Error(j.error || j.status);
      K.liste = j.termine || []; K.geladen = true; K.fehler = false;
    }).catch(function () { K.fehler = true; });
  };
  K.start = function () {
    return Promise.all([K.laden(), frag("optionen", {}, 6000).then(function (o) {
      if (!o.ok) return;
      K.optionen = o; K.kannBuchen = true; K.tz = o.tz || K.tz;
    })]);
  };

  // ── Dialog „Termin waehlen“ ─────────────────────────────────────────────
  var dlg = null, f = null, lauf = 0;
  // Zuletzt gewaehlter Behandler je Terminart, nur auf diesem Geraet. Den
  // Besuchsgrund ordnet Lena zu (Lena01Zuordnung), er gilt fuer die Praxis.
  function merkname(key) { return "lena01.behandler." + Lena01Zugang.ids().clientId + "." + String(key).replace(/^\d-/, "").split("-")[0]; }
  function gemerkt(key) { try { return (!demo && JSON.parse(localStorage.getItem(merkname(key)) || "null")) || {}; } catch (_) { return {}; } }
  function merken(key, o) { try { if (!demo) localStorage.setItem(merkname(key), JSON.stringify(o)); } catch (_) {} }

  /** auftrag: {termin:{key,title,posten}, wunsch:{key,text}, ab:ISO-Tag, frei:[Termine], zuordnen(termin), naechster():auftrag|null} */
  K.waehlen = function (auftrag) {
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "wsTermin";
      dlg.setAttribute("aria-labelledby", "wsTerminTitel");
      document.body.appendChild(dlg);
      dlg.addEventListener("click", klick);
      dlg.addEventListener("change", wechsel);
      // Waehrend gebucht wird, bleibt der Dialog offen: das Ergebnis muss man sehen.
      dlg.addEventListener("cancel", function (e) { if (f && f.bucht) e.preventDefault(); });
      dlg.addEventListener("close", function () { lauf++; });
    }
    var alt = gemerkt(auftrag.termin.key), o = K.optionen;
    var z = Lena01Zuordnung.finde("besuchsgrund", auftrag.wunsch.key);
    var da = function (liste, id) { return (liste || []).some(function (x) { return x.id === id; }) ? id : ""; };
    f = { a: auftrag, ab: auftrag.ab, start: "", zeiten: null, weiterAb: "", fehler: "", bucht: false, fertig: null,
      motivId: o && z ? da(o.motive, z.id) : "", kalenderId: o ? da(o.kalender, alt.kalenderId) || da(o.kalender, o.vorKalender) : "" };
    passenderKalender();
    malen();
    if (!dlg.open) dlg.showModal();
    suchen();
    if (z || !o) return;
    var dieser = f;
    f.ordnet = true; malen();
    Lena01Zuordnung.hole("besuchsgrund", [auftrag.wunsch]).then(function () {
      if (f !== dieser) return;
      f.ordnet = false;
      var neu = Lena01Zuordnung.finde("besuchsgrund", auftrag.wunsch.key);
      // Wer in der Zwischenzeit selbst gewaehlt hat, behaelt seine Wahl.
      if (!f.motivId && neu) { f.motivId = da(o.motive, neu.id); passenderKalender(); suchen(); } else malen();
    });
  };
  // Macht der vorgewaehlte Behandler diesen Besuchsgrund nicht, den ersten nehmen, der ihn macht.
  function passenderKalender() {
    var m = f.motivId && motiv(), l = (m && m.kalender) || [];
    if (!l.length || l.indexOf(f.kalenderId) >= 0) return;
    var k = K.optionen.kalender.filter(function (x) { return l.indexOf(x.id) >= 0; })[0];
    f.kalenderId = k ? k.id : "";
  }

  function motiv() { return K.optionen.motive.filter(function (m) { return m.id === f.motivId; })[0]; }
  function kalender() { return K.optionen.kalender.filter(function (k) { return k.id === f.kalenderId; })[0]; }
  // Besuchsgruende koennen auf bestimmte Kalender beschraenkt sein.
  function motive() {
    return K.optionen.motive.filter(function (m) { return !f.kalenderId || !m.kalender || !m.kalender.length || m.kalender.indexOf(f.kalenderId) >= 0; });
  }

  function suchen() {
    f.start = ""; f.zeiten = null; f.fehler = "";
    if (!K.optionen || !f.motivId || !f.kalenderId) { malen(); return; }
    var l = ++lauf;
    f.sucht = true; malen();
    frag("zeiten", { motivId: f.motivId, kalenderId: f.kalenderId, ab: f.ab }).then(function (r) {
      if (l !== lauf) return;
      f.sucht = false;
      if (r.ok) { f.zeiten = r.zeiten; f.weiterAb = r.weiterAb; } else f.fehler = "Der Kalender antwortet nicht. Bitte noch einmal versuchen.";
      malen();
    });
  }

  function zeitenHtml() {
    if (!f.motivId && f.ordnet) return '<p class="leer">Suche den passenden Besuchsgrund …</p>';
    if (!f.motivId || !f.kalenderId) return '<p class="leer">Wählen Sie Besuchsgrund und Behandler, dann stehen hier die freien Zeiten.</p>';
    if (f.sucht) return '<p class="leer">Suche freie Zeiten …</p>';
    if (!f.zeiten) return "";
    if (!f.zeiten.length) return '<p class="leer">Keine freie Zeit bis ' + K.tag(f.weiterAb + "T12:00:00Z") + ". Freie Zeiten kommen aus den Sprechzeiten im Kalender.</p>";
    var tage = {}, folge = [];
    f.zeiten.forEach(function (z) { var t = K.iso(z); if (!tage[t]) { tage[t] = []; folge.push(t); } tage[t].push(z); });
    return folge.map(function (t) {
      return '<div class="tagzeile"><b>' + K.tag(tage[t][0]) + "</b><span>" + tage[t].map(function (z) {
        return '<button type="button" data-k="zeit" data-v="' + z + '" aria-pressed="' + (f.start === z) + '">' + K.uhr(z) + "</button>";
      }).join("") + "</span></div>";
    }).join("");
  }

  function malen() {
    var a = f.a, rolle = dlg.querySelector(".zeiten"), oben = rolle ? rolle.scrollTop : 0;
    var h = '<header><h2 id="wsTerminTitel">' + esc(a.termin.title) + "</h2><p>" + a.termin.posten.map(function (p) { return esc(p.title); }).join(", ") + "</p></header>";
    if (f.fertig) {
      var n = a.naechster();
      dlg.innerHTML = h + '<div class="ok" role="status"><b>' + (demo ? "Demo: eingetragen, nicht gebucht" : "Termin gebucht") + "</b><span>" + K.tag(f.fertig.start) + ", " + K.uhr(f.fertig.start) +
        " Uhr · " + esc(f.fertig.arzt) + "</span></div>" + '<footer><button type="button" class="ws-btn ghost" data-k="zu">Fertig</button>' +
        (n ? '<button type="button" class="ws-btn" data-k="naechster">Weiter: ' + esc(n.termin.title) + "</button>" : "") + "</footer>";
      dlg.querySelector("footer button:last-child").focus();
      return;
    }
    if (a.frei.length) {
      h += '<section class="frei"><h3>Schon im Kalender</h3>' + a.frei.map(function (t) {
        return '<div><span>' + K.tag(t.start) + ", " + K.uhr(t.start) + " Uhr<small>" + (f.motivId && t.motivId === f.motivId ? "<b>passt</b> · " : "") + esc([t.motiv, t.arzt].filter(Boolean).join(" · ")) +
          '</small></span><button type="button" class="ws-mini" data-k="nimm" data-v="' + esc(t.id) + '">Zuordnen</button></div>';
      }).join("") + "</section>";
    }
    if (K.optionen) {
      var gruppen = {}, folge = [];
      motive().forEach(function (m) { var k = m.gruppe || ""; if (!gruppen[k]) { gruppen[k] = []; folge.push(k); } gruppen[k].push(m); });
      var opt = function (x, wahl, text) { return '<option value="' + esc(x.id) + '"' + (x.id === wahl ? " selected" : "") + ">" + esc(text) + "</option>"; };
      h += '<section class="wahl"><label>Besuchsgrund<select data-k="motivId"><option value="">Bitte wählen</option>' + folge.map(function (k) {
        var l = gruppen[k].map(function (m) { return opt(m, f.motivId, m.name + " (" + m.dauer + " Min.)"); }).join("");
        return k ? '<optgroup label="' + esc(k) + '">' + l + "</optgroup>" : l;
      }).join("") + '</select></label><label>Behandler<select data-k="kalenderId"><option value="">Bitte wählen</option>' +
        K.optionen.kalender.map(function (k) { return opt(k, f.kalenderId, k.name); }).join("") +
        '</select></label><label>Ab<input type="date" data-k="ab" min="' + K.iso(Date.now()) + '" value="' + f.ab + '"></label></section>' +
        '<div class="zeiten">' + zeitenHtml() + (f.zeiten ? '<button type="button" class="ws-mini" data-k="spaeter">Spätere Zeiten</button>' : "") + "</div>";
    } else {
      h += '<p class="leer">Neue Termine buchen geht nur in der Pickadoc-Web-App' + (a.frei.length ? ". Vorhandene können Sie hier zuordnen." : ".") + "</p>";
    }
    if (f.fehler) h += '<p class="fehler" role="alert">' + esc(f.fehler) + "</p>";
    var k = f.start && kalender();
    h += '<footer><span>' + (f.start ? "<b>" + K.tag(f.start) + ", " + K.uhr(f.start) + " Uhr</b><small>" + (demo ? "Demo: Es wird nichts gebucht und nichts verschickt."
      : k.intern ? "Interner Kalender, der Patient bekommt keine Nachricht." : "Der Patient bekommt die Terminbestätigung wie bei einer Buchung im Kalender.") + "</small>" : "") +
      '</span><button type="button" class="ws-btn ghost" data-k="zu"' + (f.bucht ? " disabled" : "") + ">Abbrechen</button>" +
      (K.optionen ? '<button type="button" class="ws-btn" data-k="buchen"' + (f.start && !f.bucht ? "" : " disabled") + ">" + (f.bucht ? "Bucht …" : "Termin buchen") + "</button>" : "") + "</footer>";
    dlg.innerHTML = h;
    var neu = dlg.querySelector(".zeiten");
    if (neu) neu.scrollTop = oben;
  }
  function zurueck(k, v) {
    var e = dlg.querySelector('[data-k="' + k + '"]' + (v ? '[data-v="' + v + '"]' : ""));
    if (e) e.focus({ preventScroll: true });
  }

  function wechsel(e) {
    var k = e.target.getAttribute("data-k");
    if (!k || f.bucht) return;
    if (k === "ab") f.ab = e.target.value >= K.iso(Date.now()) ? e.target.value : K.iso(Date.now());
    else f[k] = e.target.value;
    if (k === "kalenderId" && f.motivId && !motive().some(function (m) { return m.id === f.motivId; })) f.motivId = "";
    suchen();
    zurueck(k);
  }
  function klick(e) {
    var b = e.target.closest("button[data-k]");
    if (!b || f.bucht) return;
    var k = b.getAttribute("data-k"), v = b.getAttribute("data-v");
    if (k === "zu") dlg.close();
    else if (k === "zeit") { f.start = v; f.fehler = ""; malen(); zurueck(k, v); }
    else if (k === "spaeter") { f.ab = f.weiterAb; suchen(); }
    else if (k === "nimm") { f.a.zuordnen(K.finde(v)); dlg.close(); }
    else if (k === "naechster") { var n = f.a.naechster(); if (n) K.waehlen(n); }
    else if (k === "buchen") buchen();
  }
  function buchen() {
    var m = motiv(), auftrag = f;
    f.bucht = true; f.fehler = ""; malen();
    frag("buchen", { motivId: f.motivId, kalenderId: f.kalenderId, start: f.start,
      notiz: "Worksheet: " + f.a.termin.posten.map(function (p) { return p.title; }).join(", ") }, 60000).then(function (r) {
      f = auftrag; f.bucht = false;
      if (r.ok) {
        merken(f.a.termin.key, { kalenderId: f.kalenderId });
        Lena01Zuordnung.merken("besuchsgrund", f.a.wunsch.key, m.id, m.name);
        K.liste = K.liste.concat(r.termin).sort(function (a, b) { return a.start < b.start ? -1 : 1; });
        f.a.zuordnen(r.termin);
        f.fertig = r.termin;
        malen();
        return;
      }
      if (r.error === "belegt") {
        suchen();
        f.fehler = "Diese Zeit ist gerade vergeben worden. Bitte eine andere wählen.";
        malen();
        return;
      }
      // Ohne Antwort ist offen, ob gebucht wurde: nachsehen statt ein zweites Mal buchen.
      K.laden().then(function () {
        f.a.frei = f.a.freie(); f.start = "";
        f.fehler = r.error === "keine_antwort"
          ? "Keine Antwort vom Kalender. Bitte oben oder im Kalender nachsehen, ob der Termin schon steht, bevor Sie neu buchen."
          : "Der Termin wurde nicht gebucht. Bitte noch einmal versuchen.";
        malen();
      });
    });
  }
})(window);
