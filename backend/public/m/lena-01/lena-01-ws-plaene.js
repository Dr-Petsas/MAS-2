/**
 * Lena 01 · Worksheet, Plaene aus PlanR (Michael 12.12.2026).
 *
 * Zeigt zu HKP, KVA, PAR-Antrag und Schienenplan den echten Stand. Angelegt,
 * geaendert und freigegeben wird nur in PlanR; die Web-App oeffnet es fuer den
 * Patienten des Termins. ?demo=1: erfundene Plaene ohne Betraege.
 */
(function (g) {
  "use strict";
  if (!g.Lena01Speicher || !g.Lena01Kalender) return;
  var demo = Lena01Speicher.demo, iso = Lena01Kalender.iso;
  var P = g.Lena01Plaene = { liste: [], planr: "", geladen: false, fehler: false };

  P.demoLeer = function () { P.liste = []; P.planr = "ok"; P.geladen = true; };
  P.demoPlan = function (modul, titel, bezeichnung, status, statusText) {
    P.liste.unshift({ modul: modul, nummer: "demo", titel: titel, bezeichnung: bezeichnung, status: status, statusText: statusText,
      betrag: 0, am: new Date().toISOString(), genehmigtAm: "", pruefen: false });
  };
  P.laden = function () {
    if (demo) { if (!P.geladen) P.demoLeer(); return Promise.resolve(); }
    return Lena01Speicher.ruf("plaene").then(function (j) {
      if (!j.ok) throw new Error(j.error || j.status);
      P.liste = j.plaene; P.planr = j.planr; P.geladen = true; P.fehler = j.planr === "fehler";
    }).catch(function () { P.fehler = true; });
  };
  /**
   * Stand zu einem Antrag: {art, plan, mehr}.
   * art: laedt | fehler | fehlt | aelter | da | genehmigt. aelter = der Plan ist
   * aelter als die uebernommene Behandlung und gehoert nicht sicher dazu.
   */
  P.stand = function (module, seit) {
    var alle = P.liste.filter(function (p) { return module.indexOf(p.modul) >= 0; });
    var neu = alle.filter(function (p) { return !seit || iso(p.am) >= seit; });
    if (neu.length) {
      var ok = neu.filter(function (p) { return (p.status === "genehmigt" || p.status === "abgerechnet") && !p.pruefen; })[0];
      return { art: ok ? "genehmigt" : "da", plan: ok || neu[0], mehr: neu.length - 1 };
    }
    if (alle.length) return { art: "aelter", plan: alle[0], mehr: 0 };
    return { art: P.fehler ? "fehler" : !P.geladen ? "laedt" : "fehlt", plan: null, mehr: 0 };
  };
  P.oeffnen = function (plan, titel) {
    if (demo) {
      if (plan) return Promise.resolve({ ok: false, error: "demo" });
      P.demoPlan(titel.modul, titel.titel, "", "entwurf", "Entwurf");
      return Promise.resolve({ ok: true });
    }
    return Lena01Kalender.frag("planr", plan ? { modul: plan.modul, nummer: plan.nummer } : {}, 6000);
  };
})(window);
