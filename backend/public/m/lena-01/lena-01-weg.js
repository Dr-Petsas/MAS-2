/**
 * Lena 01 · der Weg aus dem Bedarf (Michael 11.12.2026).
 *
 * Reine Ableitung, keine Anzeige: aus uebernommenen Posten werden Termine in
 * fester Reihenfolge, die noetigen Dokumente, die Uebergabe an die naechste
 * Stufe und die Schritte in Patientensprache. Nichts davon ist gebucht oder
 * verschickt, solange es niemand eintraegt.
 */
(function (g) {
  "use strict";
  var QUADRANT = { 1: "oben rechts", 2: "oben links", 3: "unten links", 4: "unten rechts" };

  function zahn(p) { var m = /(?:^|-)(\d{2})(?:-|$)/.exec(p.id); return m ? Number(m[1]) : 0; }
  // Art des Postens ohne Zahnnummer: "rev-wsr-36" -> "rev-wsr".
  function art(id) { return String(id).replace(/-\d{2}(-\d{2})*$/, ""); }

  /** Termin, in den ein Posten gehoert: { key, title, rang }. */
  function terminVon(p) {
    var f = zahn(p), q = Math.floor(f / 10), wo = QUADRANT[q] || "";
    if (p.fach === "Schleimhaeute") return { key: "schleimhaut", title: "Schleimhaut abklären", rang: 0 };
    if (p.fach === "Pro") return { key: "prophylaxe", title: "Prophylaxe", rang: 10 };
    if (p.fach === "Kons") return { key: "kons-" + (q || "x"), title: "Füllungen" + (wo ? " " + wo : ""), rang: 20 + q };
    if (p.fach === "Chir") return { key: "chir-" + (q || "x"), title: "Chirurgie" + (wo ? " " + wo : ""), rang: 30 + q };
    if (p.fach === "Par") return { key: p.id, title: p.title, rang: 40 };
    if (p.fach === "IMP") return { key: p.id, title: p.title, rang: 50 + f / 100 };
    if (p.fach === "ZE") return { key: p.id, title: p.title, rang: 60 + f / 100 };
    if (p.fach === "KB") return { key: p.id, title: p.title, rang: 70 };
    return { key: p.id, title: p.title, rang: 80 };
  }
  function termine(posten) {
    var map = {};
    posten.forEach(function (p) {
      var t = terminVon(p);
      var k = p.sec + "-" + t.key;
      if (!map[k]) map[k] = { key: k, sec: p.sec, title: t.title, rang: t.rang, posten: [] };
      map[k].posten.push(p);
      if (/^(wk|rev)-/.test(p.id)) map[k].title = t.title.replace("Füllungen", "Wurzel und Füllungen");
    });
    return Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return a.sec - b.sec || a.rang - b.rang; });
  }

  function dokumente(posten) {
    var out = [];
    function add(id, title, hint, sec, wahl) {
      if (!out.some(function (d) { return d.id === id; })) out.push({ id: id, title: title, hint: hint, sec: sec, wahl: !!wahl });
    }
    posten.forEach(function (p) {
      if (p.fach === "Pro") add("pzr", "Vereinbarung Zahnreinigung", "privat, vor dem Termin", p.sec);
      if (p.fach === "Kons" && /^fu/.test(p.id)) add("mkv", "Mehrkostenvereinbarung", "nur wenn der Patient es wünscht", p.sec, true);
      if (p.fach === "Chir") add("op", "Aufklärung Chirurgie", "ergänzt das Gespräch", p.sec);
      if (p.id === "slm-ueberweisung") add("ueberweisung", "Überweisung Schlafmedizin", "UKPS erst mit Anordnung", p.sec);
    });
    if (g.Lena01Plan) {
      var mitAntrag = posten.filter(function (p) { return p.fach === "ZE" || p.fach === "IMP" || p.id === "par-strecke" || p.fach === "KB"; })
        .map(function (p) {
          var a = { ZE: ["hkp"], IMP: ["hkp", "kva"], Par: ["par"], KB: p.id === "kb-fa" ? ["funktion"] : ["schiene"] }[p.fach];
          return Object.assign({}, p, { antraege: a });
        });
      Lena01Plan.antraegeFor(mitAntrag).forEach(function (a) {
        var von = a.from[0] && posten.filter(function (p) { return p.id === a.from[0].id; })[0];
        add(a.id, a.title, a.hint, von ? von.sec : 3);
      });
    }
    return out.sort(function (a, b) { return a.sec - b.sec; });
  }

  // Was im laufenden Abschnitt schon fuer den naechsten vorbereitet wird.
  var UEBERGABE = {
    1: [["sb", "Schlaf-Fragebogen mitgeben (STOP-BANG)"], ["roe", "Röntgen für Zahnfleisch prüfen"],
      ["pocket", "Taschen messen"], ["luecke", "Lücken und Wünsche klären"]],
    2: [["imp", "Implantat ja oder nein"], ["farbe", "Zahnfarbe festlegen"], ["hkp", "HKP vorbereiten"],
      ["bonitaet", "Bonität prüfen, nur mit Einwilligung"]],
    3: [["schiene", "Schiene erst nach dem Zahnersatz abformen"], ["anordnung", "Anordnung Schlafmedizin da?"]],
    4: [["recall", "Recall-Abstand festlegen"], ["upt", "UPT-Termine festlegen"]],
  };

  var PATIENT = [
    [/^pzr/, "Zahnreinigung", "Beläge weg, damit das Zahnfleisch zur Ruhe kommt."],
    [/^fu/, "Füllung", "Ein Schaden, den wir jetzt reparieren, bevor er größer wird."],
    [/^(wk|rev)/, "Wurzelbehandlung", "So können wir versuchen, den Zahn zu erhalten."],
    [/^ext/, "Zahn entfernen", "Dieser Zahn lässt sich nicht mehr erhalten."],
    [/^ost/, "Kleiner Eingriff", "Ein Zahn, der nicht richtig durchkommt."],
    [/^muko/, "Mundschleimhaut kontrollieren", "Wir schauen uns eine Stelle genauer an."],
    [/^kr/, "Krone", "Schützt den geschwächten Zahn."],
    [/^br/, "Brücke", "Schließt die Lücke."],
    [/^tp/, "Zahnersatz", "Ersetzt die fehlenden Zähne."],
    [/^imp/, "Implantat", "Eine neue Wurzel für den fehlenden Zahn."],
    [/^par-messen/, "Zahnfleisch messen", "Wir prüfen, wie fest Ihre Zähne sitzen."],
    [/^(par|periimpl)/, "Zahnfleischbehandlung", "Damit Ihre Zähne festen Halt behalten."],
    [/^kb-schiene/, "Schiene", "Schützt Ihre Zähne in der Nacht."],
    [/^kb-fa/, "Kiefergelenk prüfen", "Wir finden heraus, woher die Beschwerden kommen."],
    [/^slm/, "Schlaf abklären", "Schnarchen und Müdigkeit ernst nehmen."],
  ];
  function patient(t) {
    var gesehen = {}, out = [];
    t.posten.forEach(function (p) {
      var treffer = PATIENT.filter(function (r) { return r[0].test(p.id); })[0];
      if (!treffer) return;
      if (!gesehen[treffer[1]]) { gesehen[treffer[1]] = { title: treffer[1], text: treffer[2], zaehne: 0 }; out.push(gesehen[treffer[1]]); }
      if (zahn(p)) gesehen[treffer[1]].zaehne += 1;
    });
    return out;
  }

  g.Lena01Weg = { termine: termine, rang: function (p) { return terminVon(p).rang; }, dokumente: dokumente, UEBERGABE: UEBERGABE, patient: patient, art: art, zahn: zahn };
})(typeof globalThis !== "undefined" ? globalThis : window);
