/**
 * Lena 01 · Bedarf aus dem Befund (Chef 16.08.2026).
 *
 * Eine Therapie = Bedingung am 01-Status. Trifft die Bedingung zu,
 * erscheint der Vorschlag. Varianten (Implantat UND Bruecke) stehen
 * nebeneinander — der Arzt waehlt, nicht die KI.
 *
 * Luecken (Konzept 11.12.2026): keine Pfeiler-Formel, die Pfeiler waehlt der
 * Arzt. Zahnbegrenzte Luecke bis 4 Zaehne (4 nur Schneidezaehne) = Befund-
 * klasse 2 (Bruecke). Freiend oder groesser = Klasse 3 (Teilprothese).
 * MKV nur auf Wunsch des Patienten, nie aus der Flaechenzahl.
 * Zahn 8 allein fehlend = kein Bedarf. Vorhandener ZE (Brueckenglied /
 * Implantat / Prothesenzahn / Lueckenschluss) gilt als versorgt.
 *
 * Quellen der Bedingungen: G-BA ZE-Richtlinie / Festzuschussklassen
 * (zahnbegrenzte Luecke vs Freiend), klinische Standardindikationen
 * Krone nach grosser Restauration / nach WF posterior, Endo-RL B III
 * (Revision bei insuffizienter WF, WK bei CAP ohne WF).
 */
(function (g) {
  "use strict";

  var OK = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
  var UK = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
  var POST = { 14: 1, 15: 1, 16: 1, 17: 1, 24: 1, 25: 1, 26: 1, 27: 1, 34: 1, 35: 1, 36: 1, 37: 1, 44: 1, 45: 1, 46: 1, 47: 1 };
  var FRONT = { 11: 1, 12: 1, 13: 1, 21: 1, 22: 1, 23: 1, 31: 1, 32: 1, 33: 1, 41: 1, 42: 1, 43: 1 };

  function tooth(teeth, fdi) {
    return (teeth && teeth[fdi]) || (teeth && teeth[String(fdi)]) || null;
  }
  function mark(t, id) {
    return !!(t && t.mark && t.mark[id]);
  }
  function roots(t, id) {
    return !!(t && t.rootMarkers && t.rootMarkers.indexOf(id) >= 0);
  }
  function surfacesOf(t, id) {
    var out = [];
    if (!t || !t.surfaces) return out;
    Object.keys(t.surfaces).forEach(function (k) {
      if ((t.surfaces[k] || []).indexOf(id) >= 0) out.push(k);
    });
    return out;
  }
  function surfaceCount(t) {
    var n = 0;
    if (!t || !t.surfaces) return 0;
    Object.keys(t.surfaces).forEach(function (k) {
      var arr = t.surfaces[k] || [];
      if (arr.indexOf("fuellung") >= 0 || arr.indexOf("insuffizient") >= 0 || arr.indexOf("karies") >= 0) n += 1;
    });
    return n;
  }
  function replaced(t) {
    return !!(t && (mark(t, "implantat") || mark(t, "brueckenglied") || mark(t, "prothesenzahn") || mark(t, "lueckenschluss")));
  }
  function isMissing(t) {
    return !!(t && t.missing && !replaced(t));
  }
  function isUsable(t) {
    if (!t) return false;
    if (mark(t, "zahn_zerstoert") || mark(t, "wurzelrest") || mark(t, "fraktur")) return false;
    if (mark(t, "brueckenglied") || mark(t, "prothesenzahn")) return false;
    if (t.missing && !mark(t, "implantat")) return false;
    return true;
  }
  function present(teeth, fdi) {
    var t = tooth(teeth, fdi);
    if (!t) return true;
    return isUsable(t);
  }

  function gapRuns(row, teeth) {
    var runs = [];
    var cur = [];
    row.forEach(function (fdi) {
      var t = tooth(teeth, fdi);
      if (isMissing(t) && fdi % 10 !== 8) {
        cur.push(fdi);
      } else {
        if (cur.length) runs.push(cur);
        cur = [];
      }
    });
    if (cur.length) runs.push(cur);
    return runs;
  }

  // Naechster brauchbarer Zahn ab Index i in Richtung d (-1/+1), sonst 0.
  function nachbar(row, i, d, teeth) {
    for (var k = i + d; k >= 0 && k < row.length; k += d) if (present(teeth, row[k])) return row[k];
    return 0;
  }

  function zeFromGaps(teeth) {
    var items = [];
    [OK, UK].forEach(function (row) {
      gapRuns(row, teeth).forEach(function (run) {
        var n = run.length;
        var runKey = run.slice().sort(function (x, y) { return x - y; }).join("-");
        var gapId = "luecke-" + runKey;
        var zone = n === 1 ? String(run[0]) : run[0] + "–" + run[n - 1];
        var a = nachbar(row, row.indexOf(run[0]), -1, teeth);
        var b = nachbar(row, row.indexOf(run[n - 1]), 1, teeth);
        var schneide = run.every(function (f) { return f % 10 <= 2; });
        var klasse2 = !!(a && b) && (n <= 3 || (n === 4 && schneide));
        run.forEach(function (fdi) {
          items.push({
            id: "imp-" + fdi, fach: "IMP", group: gapId,
            title: "Implantat " + fdi,
            hint: "Zahn fehlt · privat, dazu HKP für die Krone",
            antraege: ["kva", "hkp"],
          });
        });
        if (klasse2) {
          items.push({
            id: "br-" + runKey, fach: "ZE", group: gapId,
            title: "Brücke für " + zone,
            hint: "Lücke zwischen " + a + " und " + b + " · Befundklasse 2 · Pfeiler wählt der Arzt",
            antraege: ["hkp"],
          });
        } else {
          items.push({
            id: "tp-" + runKey, fach: "ZE", group: gapId,
            title: (a || b ? "Teilprothese für " : "Prothese für ") + zone,
            hint: a || b ? (a && b ? "große Lücke" : "Freiend") + " · Befundklasse 3" : "Kiefer ohne brauchbare Zähne",
            antraege: ["hkp"],
          });
        }
      });
    });
    return items;
  }

  function konsFromTeeth(teeth) {
    var items = [];
    var fdis = Object.keys(teeth || {}).map(Number).filter(Boolean).sort(function (a, b) { return a - b; });
    fdis.forEach(function (fdi) {
      var t = tooth(teeth, fdi);
      if (!t || isMissing(t) || replaced(t)) return;

      var kar = surfacesOf(t, "karies");
      var ins = surfacesOf(t, "insuffizient");
      var keil = mark(t, "keildefekt");
      var frac = mark(t, "schmelzfraktur");
      var wf = roots(t, "wurzelfuellung");
      var iwf = roots(t, "i_wurzelfuellung");
      var cap = mark(t, "cap");
      var dest = mark(t, "zahn_zerstoert");
      var rest = mark(t, "wurzelrest") || mark(t, "fraktur");
      var nSurf = surfaceCount(t);
      var crownNow = mark(t, "krone") || mark(t, "teilkrone") || mark(t, "teleskop");
      var zeBad = mark(t, "ze_insuffizient");

      if (dest || rest) {
        items.push({
          id: "ext-" + fdi, fach: "Chir", group: "rest-" + fdi,
          title: "Extraktion " + fdi,
          hint: dest ? "Zahn zerstört" : "Wurzelrest / Fraktur",
          antraege: [],
        });
      }

      if (iwf || (cap && wf)) {
        var endoGrp = "endo-" + fdi;
        var why = iwf ? "insuffiziente WF" : "CAP bei vorhandener WF";
        items.push({
          id: "rev-" + fdi, fach: "Kons", group: endoGrp,
          title: "Revision Wurzelfüllung " + fdi,
          hint: why + " · Variante 1",
          antraege: [],
        });
        items.push({
          id: "rev-wsr-" + fdi, fach: "Chir", group: endoGrp,
          title: "Revision + WSR " + fdi,
          hint: why + " · Variante 2",
          antraege: [],
        });
        items.push({
          id: "ext-endo-" + fdi, fach: "Chir", group: endoGrp,
          title: "Extraktion " + fdi,
          hint: why + " · Variante 3",
          antraege: [],
        });
      } else if (cap && !wf) {
        items.push({
          id: "wk-" + fdi, fach: "Kons",
          title: "Wurzelkanalbehandlung " + fdi,
          hint: "CAP ohne Wurzelfüllung" + (fdi % 10 >= 6 ? " · Molar: Kasse nur unter Bedingungen" : ""),
          antraege: [],
        });
      }

      // Zerstoerter Zahn 8 / Wurzelrest: nur Extraktion, keine Krone.
      if (rest || (dest && fdi % 10 === 8)) return;
      var wantCrown = zeBad || dest || nSurf >= 3 || (wf && POST[fdi] && !crownNow);
      if (wantCrown && (!crownNow || zeBad)) {
        items.push({
          id: "kr-" + fdi, fach: "ZE", group: "rest-" + fdi,
          title: (zeBad ? "Krone erneuern " : "Krone ") + fdi,
          hint: zeBad ? "ZE insuffizient" : dest ? "Zahn zerstört, falls erhaltbar" : (nSurf >= 3 ? "große Restauration (≥3 Flächen) · 1. Vorschlag" : "WF Seitenzahn · 1. Vorschlag"),
          antraege: ["hkp"],
        });
        if (!zeBad) items.push({
          id: "fu-alt-" + fdi, fach: "Kons", group: "rest-" + fdi,
          title: "Füllung " + fdi,
          hint: "2. Vorschlag statt Krone",
          antraege: [],
        });
      } else if (ins.length) {
        items.push({
          id: "fu-ern-" + fdi, fach: "Kons",
          title: "Füllung erneuern " + fdi + " " + ins.join("/"),
          hint: "insuffiziente Füllung",
          antraege: [],
        });
      } else if (wf && FRONT[fdi] && !iwf && !cap) {
        items.push({
          id: "fu-wf-" + fdi, fach: "Kons",
          title: "Füllung " + fdi + " (nach WF)",
          hint: "Wurzelfüllung Frontzahn → Restauration, keine Krone",
          antraege: [],
        });
      } else if (kar.length || keil || frac) {
        var where = kar.length ? kar.join("/") : (keil ? "zervikal" : "Schmelz");
        items.push({
          id: "fu-" + fdi, fach: "Kons",
          title: "Füllung " + fdi + " " + where,
          hint: kar.length ? "Karies" : (keil ? "Keildefekt" : "Schmelzfraktur"),
          antraege: [],
        });
      }
    });
    return items;
  }

  function moreFromTeeth(teeth) {
    var items = [];
    var fdis = Object.keys(teeth || {}).map(Number).filter(Boolean);
    var paro = 0;
    var pro = 0;
    var kb = 0;
    var mucosa = [];
    var messen = 0;
    var peri = [];
    var kg = 0;
    fdis.forEach(function (fdi) {
      var t = tooth(teeth, fdi);
      if (!t) return;
      var pm = t.pocket ? +t.pocket.m || 0 : 0;
      var pd = t.pocket ? +t.pocket.d || 0 : 0;
      // PAR erst ab 4 mm Sondierungstiefe (PAR-Richtlinie); Furkation ohne Messung = messen.
      if (pm >= 4 || pd >= 4) paro += 1;
      else if (mark(t, "furkation")) messen += 1;
      if (mark(t, "periimplantitis")) peri.push(fdi);
      // Gingivitis / Blutung = PZR (Michael 11.12.2026); PAR nur bei Taschen > 3 mm.
      if (mark(t, "plaque") || mark(t, "zahnstein") || mark(t, "konkremente") || mark(t, "verfaerbung")
          || mark(t, "gingivitis") || mark(t, "bop")) pro += 1;
      if (mark(t, "abrasion") || mark(t, "kg_knacken") || mark(t, "kg_schmerz") || mark(t, "schliffmarken")) kb += 1;
      if (mark(t, "kg_knacken") || mark(t, "kg_schmerz")) kg += 1;
      if (mark(t, "retiniert") || mark(t, "impaktiert")) {
        items.push({
          id: "ost-" + fdi, fach: "Chir",
          title: "Osteotomie / Freilegung " + fdi,
          hint: mark(t, "impaktiert") ? "impaktiert" : "retiniert",
          antraege: [],
        });
      }
      ["leukoplakie", "erythroplakie", "ulcus", "tumorverdacht"].forEach(function (id) {
        if (mark(t, id)) mucosa.push(id + " " + fdi);
      });
    });
    // Befunde ohne Zahnangabe (teeth.mund, perio.js): zaehlen wie ein Zahn.
    var mund = teeth && teeth.mund && teeth.mund.mark ? teeth.mund : null;
    if (mund) {
      var mm = { mark: mund.mark };
      if (mark(mm, "furkation")) messen += 1;
      if (mark(mm, "periimplantitis")) peri.push(mund.region && mund.region.periimplantitis || "");
      if (mark(mm, "kg_knacken") || mark(mm, "kg_schmerz")) kg += 1;
      if (mark(mm, "plaque") || mark(mm, "zahnstein") || mark(mm, "konkremente") || mark(mm, "verfaerbung")
          || mark(mm, "gingivitis") || mark(mm, "bop")) pro += 1;
      if (mark(mm, "abrasion") || mark(mm, "kg_knacken") || mark(mm, "kg_schmerz")
          || mark(mm, "schliffmarken") || mark(mm, "wangenimpression") || mark(mm, "zungenimpression")
          || mark(mm, "bruxismus")) kb += 1;
      ["leukoplakie", "erythroplakie", "ulcus", "tumorverdacht"].forEach(function (id) {
        if (mark(mm, id)) mucosa.push(id + (mund.region && mund.region[id] ? " " + mund.region[id] : ""));
      });
    }
    if (paro) {
      items.push({
        id: "par-strecke", fach: "Par",
        title: "PAR-Therapie prüfen",
        hint: paro + (paro === 1 ? " Zahn" : " Zähne") + " mit Tasche ab 4 mm · Antrag bei Diagnose Parodontitis",
        antraege: ["par"],
      });
    } else if (messen) {
      items.push({
        id: "par-messen", fach: "Par",
        title: "Taschen messen",
        hint: "Furkation ohne Taschentiefe",
        antraege: [],
      });
    }
    if (peri.length) {
      items.push({
        id: "periimpl", fach: "Par",
        title: "Periimplantitis behandeln" + (peri.join("") ? " " + peri.filter(Boolean).join(", ") : ""),
        hint: "Entzündung am Implantat",
        antraege: [],
      });
    }
    if (pro) {
      items.push({
        id: "pzr", fach: "Pro",
        title: "Professionelle Zahnreinigung",
        hint: "Beläge oder Zahnfleischbluten · PZR privat, Zahnstein 1× im Jahr Kasse",
        antraege: [],
      });
    }
    if (kb) {
      items.push({
        id: "kb-schiene", fach: "KB",
        title: "Schiene",
        hint: "Knirschen oder Kiefergelenk · Behandlungsplan Kasse",
        antraege: ["schiene"],
      });
    }
    if (kg) {
      items.push({
        id: "kb-fa", fach: "KB",
        title: "Funktionsanalyse",
        hint: "Kiefergelenk · privat",
        antraege: ["funktion"],
      });
    }
    // Schlafmedizin (Michael 11.12.2026): STOP-BANG ab 3x Ja -> Ueberweisung
    // zum Schlafmediziner/Lungenarzt; die UKPS kommt erst mit dessen Anordnung.
    var sb = 0;
    if (mund) Object.keys(mund.mark).forEach(function (k) { if (/^sb_/.test(k) && mund.mark[k]) sb += 1; });
    if (sb >= 3) {
      items.push({
        id: "slm-ueberweisung", fach: "SLM",
        title: "Überweisung Schlafmedizin",
        hint: "STOP-BANG " + sb + " von 8 · UKPS erst mit Anordnung",
        antraege: [],
      });
    } else if (kb && !sb) {
      items.push({
        id: "slm-stopbang", fach: "SLM",
        title: "STOP-BANG fragen",
        hint: "wegen Knirschen / Funktionsbefund",
        antraege: [],
      });
    }
    if (mucosa.length) {
      items.push({
        id: "muko", fach: "Schleimhaeute", warn: true,
        title: "Schleimhaut abklären",
        hint: mucosa.map(function (m) { return m.charAt(0).toUpperCase() + m.slice(1); }).join(" · "),
        antraege: [],
      });
    }
    return items;
  }

  function propose(teeth) {
    var items = [];
    items = items.concat(konsFromTeeth(teeth));
    items = items.concat(zeFromGaps(teeth));
    items = items.concat(moreFromTeeth(teeth));
    var seen = {};
    return items.filter(function (it) {
      if (seen[it.id]) return false;
      seen[it.id] = true;
      return true;
    });
  }

  g.Lena01Bedarf = {
    propose: propose,
    gaps: function (teeth) {
      return [].concat(gapRuns(OK, teeth), gapRuns(UK, teeth));
    },
    /** Zu einer Luecke: brauchbare Zaehne des Kiefers und die beiden Nachbarn (0 = keiner). */
    nachbarn: function (teeth, fdis) {
      var row = OK.indexOf(fdis[0]) >= 0 ? OK : UK;
      var i = fdis.map(function (f) { return row.indexOf(f); }).sort(function (a, b) { return a - b; });
      var da = row.filter(function (f) { return fdis.indexOf(f) < 0 && present(teeth, f); });
      return { kiefer: row === OK ? "OK" : "UK", zaehne: da,
        davor: da.filter(function (f) { return row.indexOf(f) < i[0]; }), danach: da.filter(function (f) { return row.indexOf(f) > i[i.length - 1]; }),
        von: nachbar(row, i[0], -1, teeth), bis: nachbar(row, i[i.length - 1], 1, teeth) };
    },
    konsFromTeeth: konsFromTeeth,
    zeFromGaps: zeFromGaps,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
