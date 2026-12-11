/**
 * Lena 01 · Worksheet + Antraege (Stub, Chef 16.08.2026).
 * Eine Plan-Liste, daraus nur die passenden Antraege.
 * Regeln korrigiert (Konzept 11.12.2026): API/SBI sind keine Beilage zum
 * PAR-Antrag, Implantat braucht HKP UND privaten Plan, MKV nur auf Wunsch,
 * Schiene (Kasse) und Funktionsanalyse (privat) getrennt, UKPS kein Antrag.
 */
(function (w) {
  "use strict";
  var KEY = "lena01.plan";

  var ANTRAEGE = {
    hkp: {
      id: "hkp", badge: "HKP", title: "Heil- und Kostenplan",
      hint: "Kasse · ZE / Prothetik / größerer Zahnersatz.",
    },
    par: {
      id: "par", badge: "PAR", title: "PAR-Antrag",
      hint: "Kasse · Parodontitis-Strecke (AIT / CPT / UPT-Start).",
    },
    kva: {
      id: "kva", badge: "KVA", title: "Kostenvoranschlag",
      hint: "Privat · Implantat und Chirurgie, zusätzlich zum HKP.",
    },
    mkv: {
      id: "mkv", badge: "MKV", title: "Mehrkostenvereinbarung",
      hint: "Nur wenn der Patient eine aufwendigere Füllung wünscht.",
    },
    schiene: {
      id: "schiene", badge: "KB", title: "Behandlungsplan Schiene",
      hint: "Kasse · Kiefergelenk / Aufbissbehelf.",
    },
    funktion: {
      id: "funktion", badge: "Funktion", title: "Plan Funktionsanalyse",
      hint: "Privat · GOZ.",
    },
    kfo: {
      id: "kfo", badge: "KFO", title: "KFO-Antrag / HKP Kieferorthopädie",
      hint: "Kasse · kieferorthopädische Behandlung.",
    },
  };

  var FACH_ANTRAEGE = {
    ZE: ["hkp"],
    IMP: ["hkp", "kva"],
    Par: ["par"],
    PAR: ["par"],
    KFO: ["kfo"],
  };

  function idsForItem(it) {
    if (it && it.antraege && it.antraege.length) return it.antraege.slice();
    return (FACH_ANTRAEGE[it && it.fach] || []).slice();
  }

  function expandIds(ids) {
    var seen = {};
    var out = [];
    function add(id) {
      if (!id || seen[id] || !ANTRAEGE[id]) return;
      seen[id] = true;
      out.push(id);
      (ANTRAEGE[id].zieht || []).forEach(add);
    }
    (ids || []).forEach(add);
    return out;
  }

  function save(payload) {
    try { sessionStorage.setItem(KEY, JSON.stringify(payload || {})); } catch (_) {}
  }
  function load() {
    try { return JSON.parse(sessionStorage.getItem(KEY) || "null") || {}; } catch (_) { return {}; }
  }
  function antraegeFor(items) {
    var raw = [];
    (items || []).forEach(function (it) {
      idsForItem(it).forEach(function (id) { raw.push(id); });
    });
    var ids = expandIds(raw);
    return ids.map(function (id) {
      var row = Object.assign({ from: [] }, ANTRAEGE[id]);
      row.from = (items || []).filter(function (it) {
        return expandIds(idsForItem(it)).indexOf(id) >= 0;
      }).map(function (it) {
        return { id: it.id, title: it.title, fach: it.fach || "" };
      });
      return row;
    });
  }

  w.Lena01Plan = {
    KEY: KEY, ANTRAEGE: ANTRAEGE, FACH_ANTRAEGE: FACH_ANTRAEGE,
    save: save, load: load, antraegeFor: antraegeFor, idsForItem: idsForItem,
  };
})(window);
