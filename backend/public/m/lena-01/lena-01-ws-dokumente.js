/**
 * Lena 01 · Worksheet, SignR und Zuordnung (Michael 12.12.2026).
 *
 * Lena01Zuordnung  Behandlung -> Besuchsgrund bzw. SignR-Vorlage der Praxis.
 *   Der Server fragt Qwen einmal je Art und merkt es; waehlt die Praxis selbst
 *   etwas anderes, gilt das ab dann fuer die ganze Praxis.
 * Lena01Dokumente  Dokumente des Patienten aus SignR. Unterschrieben steht nur
 *   da, was SignR so fuehrt. Bereitstellen macht die Web-App (wie im Termin
 *   unter Dokumente); an den Patienten verschickt wird dabei nichts.
 * ?demo=1: erfundene Vorlagen, es wird nichts angelegt.
 */
(function (g) {
  "use strict";
  if (!g.Lena01Speicher || !g.Lena01Kalender) return;
  var demo = Lena01Speicher.demo;

  // ── Zuordnung ───────────────────────────────────────────────────────────
  var DEMO_MOTIV = [[/rev-wsr/, "KCH WSR klein"], [/^ost|_ost/, "KCH Osteotomie klein"], [/^ext/, "KCH Extraktion klein"], [/(^|_)(wk|rev)/, "KCH Endo groß"], [/^fu/, "KCH Füllung groß"],
    [/^pzr/, "PRO Professionelle Zahnreinigung"], [/^muko/, "KCH Kontrolluntersuchung"], [/^par-messen/, "PAR 1 Besprechung, Planerstellung"], [/^periimpl/, "IMP Kontrolluntersuchung"],
    [/^par/, "PAR 3 Antiinfektiöse Therapie (AIT) geschlossen"], [/^imp/, "IMP Implantation OP klein"], [/^kr/, "ZE Präp klein"], [/^br/, "ZE Präp groß"], [/^tp/, "ZE Abformung / Scan"],
    [/^kb-fa/, "KB Klin. Funktionsanalyse"], [/^kb/, "KB Abformung / Scan"], [/^slm|^sb/, "SLM Besprechung"]];
  var DEMO_VORLAGE = { pzr: "demo-pzr", mkv: "demo-mkv", "op-ext": "demo-ext", "op-ost": "demo-ost" };
  function demoZuordnung(art, key) {
    if (art === "vorlage") return { id: DEMO_VORLAGE[key] || "", von: "lena" };
    var t = DEMO_MOTIV.filter(function (m) { return m[0].test(key); })[0], name = t ? t[1] : "KCH Kontrolluntersuchung";
    var m = Lena01Kalender.optionen && Lena01Kalender.optionen.motive.filter(function (x) { return x.name === name; })[0];
    return { id: m ? m.id : "", von: "lena", name: name, dokumente: [] };
  }
  var da = { besuchsgrund: {}, vorlage: {} }, laeuft = {};
  var Z = g.Lena01Zuordnung = {
    finde: function (art, key) { return da[art][key] || null; },
    /** wuensche: [{key,text}]. Fragt nur, was noch fehlt; jede Art hoechstens einmal je Fenster. */
    hole: function (art, wuensche) {
      var neu = wuensche.filter(function (w) { return w.key && !da[art][w.key] && !laeuft[art + w.key]; });
      var warten = wuensche.map(function (w) { return laeuft[art + w.key]; }).filter(Boolean);
      if (neu.length) {
        var p = demo ? Promise.resolve().then(function () { neu.forEach(function (w) { da[art][w.key] = demoZuordnung(art, w.key); }); })
          : Lena01Speicher.ruf("zuordnung", { art: art, wuensche: neu.slice(0, 20) }).then(function (j) {
            if (j.ok) Object.assign(da[art], j.zuordnung);
          }).catch(function () {}).then(function () {
            // Keine Antwort: nichts zugeordnet, die Praxis kann selbst waehlen.
            neu.slice(0, 20).forEach(function (w) { if (!da[art][w.key]) da[art][w.key] = { id: "", von: "" }; });
          });
        neu.slice(0, 20).forEach(function (w) { laeuft[art + w.key] = p; });
        warten.push(p);
      }
      return Promise.all(warten);
    },
    merken: function (art, key, id, name) {
      var alt = da[art][key];
      if (!key || !id || (alt && alt.id === id)) return Promise.resolve(true);
      if (demo) { da[art][key] = { id: id, von: "praxis", name: name, dokumente: [] }; return Promise.resolve(true); }
      return Lena01Speicher.ruf("zuordnung-merken", { art: art, key: key, id: id }).then(function (j) {
        if (j.ok) Object.assign(da[art], j.zuordnung);
        return !!j.ok;
      }).catch(function () { return false; });
    },
  };

  // ── Dokumente ───────────────────────────────────────────────────────────
  var D = g.Lena01Dokumente = { vorlagen: [], liste: [], geladen: false, fehler: false };
  D.name = function (id) { var v = D.vorlagen.filter(function (x) { return x.id === id; })[0]; return v ? v.name : ""; };
  D.demoLeer = function () {
    D.vorlagen = [["demo-pzr", "Vereinbarung Zahnreinigung"], ["demo-mkv", "Mehrkostenvereinbarung Füllung"], ["demo-ext", "Aufklärung Zahnentfernung"], ["demo-ost", "Aufklärung Weisheitszahn"]]
      .map(function (v) { return { id: v[0], name: v[1] }; });
    D.liste = []; D.geladen = true;
  };
  D.laden = function () {
    if (demo) { if (!D.geladen) D.demoLeer(); return Promise.resolve(); }
    return Lena01Speicher.ruf("dokumente").then(function (j) {
      if (!j.ok) throw new Error(j.error || j.status);
      D.vorlagen = j.vorlagen; D.liste = j.dokumente; D.geladen = true; D.fehler = false;
    }).catch(function () { D.fehler = true; });
  };
  /**
   * Stand eines Dokuments: {art, am, vorlage, name}.
   * seit (ISO-Tag): die Unterschrift muss zur aktuellen Behandlung gehoeren.
   * Eine Aufklaerung von frueher gilt nicht von selbst fuer den naechsten Zahn.
   */
  D.stand = function (vorlage, seit) {
    if (!D.geladen) return { art: D.fehler ? "fehler" : "laedt" };
    if (!vorlage || !D.name(vorlage)) return { art: "keine" };
    var alle = D.liste.filter(function (d) { return d.vorlage === vorlage; });
    var von = function (z) { return alle.filter(function (d) { return d.zustand === z; })[0]; };
    var u = von("unterschrieben"), tag = u && u.am ? Lena01Kalender.iso(u.am) : "";
    var out = { vorlage: vorlage, name: D.name(vorlage), am: tag };
    out.art = u && (!seit || tag >= seit) ? "unterschrieben" : von("bereitgestellt") ? "bereitgestellt" : von("auswahl") ? "auswahl"
      : u ? "frueher" : von("abgelaufen") ? "abgelaufen" : "fehlt";
    return out;
  };
  D.bereitstellen = function (vorlage) {
    if (demo) {
      D.liste.unshift({ id: "demodok" + D.liste.length, vorlage: vorlage, name: D.name(vorlage), zustand: "bereitgestellt", am: "", bis: "" });
      return Promise.resolve({ ok: true });
    }
    return Lena01Kalender.frag("bereitstellen", { vorlageId: vorlage }, 60000).then(function (r) {
      return D.laden().then(function () { return r; });
    });
  };
})(window);
