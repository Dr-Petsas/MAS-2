/**
 * Lena 01 · Worksheet, HKP vorausfuellen (Michael 12.12.2026).
 *
 * Lena gibt Befund und uebernommenen Zahnersatz an den HKP-Rechner; heraus
 * kommt ein Entwurf, der in PlanR auf die Freigabe wartet. Pfeiler und
 * Teleskope waehlt der Arzt hier im Dialog: die Nachbarzaehne der Luecke sind
 * bei der Bruecke nur vorausgewaehlt. ?demo=1: nichts wird angelegt.
 */
(function (g) {
  "use strict";
  if (!g.Lena01Speicher || !g.Lena01Bedarf) return;
  var demo = Lena01Speicher.demo, dlg = null, f = null;
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }
  function zaehne(id) { return (String(id).match(/\d{2}/g) || []).map(Number); }

  /** Offener Zahnersatz aus dem Worksheet -> Zeilen des Dialogs. */
  function zeilen(posten, teeth) {
    var out = [];
    posten.forEach(function (p) {
      var z = zaehne(p.id), m = /^(br|kr|imp|tp)-/.exec(p.id);
      if (!m || !z.length) return;
      var n = Lena01Bedarf.nachbarn(teeth, z);
      if (m[1] === "br") out.push({ art: "bruecke", title: p.title, zaehne: z, zur: { von: n.davor, bis: n.danach }, von: n.von, bis: n.bis });
      else if (m[1] !== "tp") out.push({ art: m[1] === "kr" ? "krone" : "implantatkrone", title: m[1] === "kr" ? p.title : "Krone auf Implantat " + z[0], zaehne: z });
      else {
        // Je Kiefer eine Prothese, auch wenn mehrere Luecken offen sind.
        var da = out.filter(function (x) { return x.kiefer === n.kiefer; })[0];
        if (da) { da.title += ", " + p.title; return; }
        out.push(n.zaehne.length ? { art: "teleskop", title: p.title, zaehne: [], pfeiler: n.zaehne, kiefer: n.kiefer } : { art: "total", title: p.title, zaehne: [], kiefer: n.kiefer });
      }
    });
    return out;
  }
  function fertig(x) { return x.art === "bruecke" ? x.von && x.bis && x.von !== x.bis : x.art === "total" || x.zaehne.length > 0; }

  /** a: {posten, teeth, befundAm, seit, planr(hkpId oder ""), angelegt()} ; planr fehlt, wenn die Web-App nicht da ist. */
  function waehlen(a) {
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.id = "wsHkp";
      dlg.setAttribute("aria-labelledby", "wsHkpTitel");
      document.body.appendChild(dlg);
      dlg.addEventListener("click", klick);
      dlg.addEventListener("change", function (e) {
        var k = e.target.getAttribute("data-h");
        if (!k || f.laeuft) return;
        f.zeilen[Number(e.target.getAttribute("data-i"))][k] = Number(e.target.value);
        f.fehler = ""; malen(); zurueck(e.target);
      });
      dlg.addEventListener("cancel", function (e) { if (f && f.laeuft) e.preventDefault(); });
    }
    f = { a: a, zeilen: zeilen(a.posten, a.teeth), laeuft: false, fehler: "", r: null };
    malen();
    if (!dlg.open) dlg.showModal();
  }

  function zeile(x, i) {
    var wahl = function (k, name) {
      return "<label>" + name + '<select data-h="' + k + '" data-i="' + i + '">' + (x[k] ? "" : '<option value="">Bitte wählen</option>') + x.zur[k].map(function (z) {
        return '<option value="' + z + '"' + (z === x[k] ? " selected" : "") + ">" + z + "</option>";
      }).join("") + "</select></label>";
    };
    var h = "<b>" + esc(x.title) + "</b>";
    if (x.art === "bruecke") h += '<div class="pf">' + wahl("von", "Pfeiler von") + wahl("bis", "bis") + "</div><small>Vorgeschlagen sind die Nachbarzähne. Die Pfeiler wählen Sie.</small>";
    else if (x.art === "teleskop") {
      h += "<small>Teleskopprothese: Welche Zähne tragen die Teleskope? Eine andere Teilprothese bitte direkt in PlanR planen.</small>" +
        '<div class="zz">' + x.pfeiler.map(function (z) {
          return '<button type="button" data-h="zahn" data-i="' + i + '" data-v="' + z + '" aria-pressed="' + (x.zaehne.indexOf(z) >= 0) + '">' + z + "</button>";
        }).join("") + "</div>";
    } else if (x.art === "total") h += "<small>Totalprothese im " + (x.kiefer === "OK" ? "Oberkiefer" : "Unterkiefer") + "</small>";
    return '<div class="pz">' + h + "</div>";
  }
  function malen() {
    var h = '<header><h2 id="wsHkpTitel">Heil- und Kostenplan</h2><p>' + (f.r ? "" : "Lena übernimmt den Befund und diesen Zahnersatz. Sie prüfen den Entwurf in PlanR und geben ihn dort frei.") + "</p></header>";
    var knopf = function (k, text, klasse, aus) { return '<button type="button" class="ws-btn' + (klasse || "") + '" data-h="' + k + '"' + (aus ? " disabled" : "") + ">" + text + "</button>"; };
    if (f.r) {
      h += '<div class="ok" role="status"><b>' + (demo ? "Demo: Entwurf vorausgefüllt, nichts gespeichert" : "Der Entwurf liegt in PlanR") + "</b><span>" + esc(f.r.versorgungText) + " · wartet auf Ihre Freigabe</span></div>" +
        (f.r.annahmen.length ? '<section class="an"><h3>Bitte in PlanR prüfen</h3><ul>' + f.r.annahmen.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul></section>" : "") +
        "<footer>" + knopf("zu", "Fertig", " ghost") + (f.a.planr && !demo ? knopf("planr", "In PlanR öffnen") : "") + "</footer>";
    } else {
      h += '<section class="plan">' + f.zeilen.map(zeile).join("") + "</section>" + (f.fehler ? '<p class="fehler" role="alert">' + esc(f.fehler) + "</p>" : "") +
        "<footer><span>" + (f.a.planr && !demo ? '<button type="button" class="ws-leise" data-h="leer">Selbst in PlanR anlegen</button>' : demo ? "<small>Demo: Es wird nichts angelegt.</small>" : "") + "</span>" +
        knopf("zu", "Abbrechen", " ghost", f.laeuft) + knopf("los", f.laeuft ? "Lena rechnet …" : "Entwurf anlegen", "", f.laeuft || !f.zeilen.length || !f.zeilen.every(fertig)) + "</footer>";
    }
    dlg.innerHTML = h;
  }
  function zurueck(e) {
    var w = dlg.querySelector('[data-h="' + e.getAttribute("data-h") + '"][data-i="' + e.getAttribute("data-i") + '"]' + (e.hasAttribute("data-v") ? '[data-v="' + e.getAttribute("data-v") + '"]' : ""));
    if (w) w.focus({ preventScroll: true });
  }
  function klick(e) {
    var b = e.target.closest("button[data-h]");
    if (!b || f.laeuft) return;
    var k = b.getAttribute("data-h");
    if (k === "zu") dlg.close();
    else if (k === "leer") { f.a.planr(""); dlg.close(); }
    else if (k === "planr") { f.a.planr(f.r.hkpId); dlg.close(); }
    else if (k === "zahn") {
      var x = f.zeilen[Number(b.getAttribute("data-i"))], z = Number(b.getAttribute("data-v")), i = x.zaehne.indexOf(z);
      if (i >= 0) x.zaehne.splice(i, 1); else x.zaehne.push(z);
      f.fehler = ""; malen(); zurueck(b);
    } else if (k === "los") anlegen();
  }
  function anlegen() {
    var auftrag = f;
    f.laeuft = true; f.fehler = ""; malen();
    senden().then(function (r) {
      auftrag.laeuft = false;
      if (r.ok) { auftrag.r = r; auftrag.a.angelegt(r); }
      else auftrag.fehler = r.text || "Das hat nicht geklappt. Bitte in PlanR nachsehen, ob der Entwurf da ist, bevor Sie es noch einmal versuchen.";
      if (f === auftrag) malen();
      var los = dlg.querySelector("footer button:last-child");
      if (los) los.focus();
    });
  }
  function senden() {
    if (demo) {
      var arten = f.zeilen.map(function (x) { return { bruecke: "Brücken-HKP", krone: "Kronen-HKP", implantatkrone: "Implantat-HKP", teleskop: "Teleskop-HKP", total: "Totalprothesen-HKP" }[x.art]; });
      return Promise.resolve({ ok: true, hkpId: "demo", versorgungText: arten.filter(function (t, i) { return arten.indexOf(t) === i; }).join(", "),
        annahmen: ["Abformung nicht genannt – konventioneller Abdruck angenommen.", "Bonus nicht bekannt – 60 % angenommen."] });
    }
    return Lena01Speicher.ruf("hkp-entwurf", { zaehne: f.a.teeth, befundAm: f.a.befundAm, seit: f.a.seit,
      plan: f.zeilen.map(function (x) { return { art: x.art, zaehne: x.zaehne, von: x.von, bis: x.bis, kiefer: x.kiefer }; }) })
      .catch(function () { return { ok: false }; });
  }
  g.Lena01Hkp = { waehlen: waehlen, zeilen: zeilen };
})(window);
