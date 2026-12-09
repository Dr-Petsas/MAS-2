// KI-Kolleginnen-Routen (09.12.2026) nur gegen Faelschungen: ein kleines
// Firestore-Imitat im Speicher, eine Blatt-Datei im Temp-Ordner, eine
// gestellte Uhr. Kein echtes Firestore, kein Netz, keine Praxisdaten.
// Start: node backend/tests/kolleginTools.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import { baueKolleginnenRouter } from "../src/routes/kolleginTools.js";
import { erzeugeBlattSpeicher, MAX_BLATT_BYTES } from "../src/kolleginnen/blatt.js";

// --- Firestore-Imitat: nur was die Routen brauchen; jedes Schreiben wirft ---
function falschesFirestore(daten) {
  // daten: { "clients/A/marketing/radar": {...}, "clients/A/marketingBeitraege": { id: {...} } }
  const gelesen = [];
  const verboten = () => { throw new Error("schreiben verboten"); };
  const docRef = (pfad) => ({
    collection: (name) => colRef(`${pfad}/${name}`),
    async get() {
      gelesen.push(pfad);
      const d = daten[pfad];
      return { exists: d !== undefined, data: () => (d === undefined ? undefined : structuredClone(d)) };
    },
    set: verboten, update: verboten, delete: verboten,
  });
  const colRef = (pfad, ordnung = null, grenze = Infinity) => ({
    doc: (id) => docRef(`${pfad}/${id}`),
    orderBy: (feld, richtung = "asc") => colRef(pfad, { feld, richtung }, grenze),
    limit: (n) => colRef(pfad, ordnung, n),
    add: verboten,
    async get() {
      gelesen.push(pfad);
      let docs = Object.entries(daten[pfad] || {}).map(([id, x]) => ({ id, x }));
      if (ordnung) {
        const zahl = (w) => (typeof w?._seconds === "number" ? w._seconds * 1000 : new Date(w).getTime());
        docs = docs.filter((d) => d.x[ordnung.feld] != null) // wie Firestore: ohne Feld nicht im Ergebnis
          .sort((a, b) => (zahl(a.x[ordnung.feld]) - zahl(b.x[ordnung.feld])) * (ordnung.richtung === "desc" ? -1 : 1));
      }
      docs = docs.slice(0, grenze);
      return { docs: docs.map((d) => ({ id: d.id, data: () => structuredClone(d.x) })) };
    },
  });
  return { db: { collection: (name) => colRef(name) }, gelesen };
}
// wie ein Firestore-Timestamp im JSON-Zustand ({_seconds}); structuredClone kann keine toDate()-Funktion kopieren
const ts = (iso) => ({ _seconds: Math.floor(Date.parse(iso) / 1000) });

// --- Testserver ---------------------------------------------------------------
async function starte({ daten = {}, berechtigt = () => true, blaetter, db } = {}) {
  const fsx = falschesFirestore(daten);
  const abh = async () => ({
    db: db || fsx.db,
    assertAppEnabled: async (cid, app) => app === "clara" && berechtigt(cid),
    resolveClientId: (req) => (req.header("X-Client-Id") || "").trim(),
  });
  const app = express();
  app.use(express.json({ limit: "25mb" }));
  app.use(baueKolleginnenRouter({ abh, blaetter: blaetter || erzeugeBlattSpeicher({ datei: null }) }));
  const srv = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
  const rufe = async (pfad, body, cid = "praxisA") => {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}${pfad}`, {
      method: "POST", headers: { "Content-Type": "application/json", ...(cid ? { "X-Client-Id": cid } : {}) }, body: JSON.stringify(body || {}),
    });
    return { status: r.status, d: await r.json() };
  };
  return { rufe, gelesen: fsx.gelesen, schliessen: () => srv.close() };
}

// --- 1. Blatt -----------------------------------------------------------------
test("Blatt: schreiben, lesen, offenes, abschliessen je Praxis", async () => {
  let uhr = Date.parse("2026-12-09T10:00:00Z");
  const blaetter = erzeugeBlattSpeicher({ datei: null, jetzt: () => uhr });
  const s = await starte({ blaetter });
  try {
    const w = await s.rufe("/tools/kollegin-blatt", { aktion: "schreiben", blatt: { kennung: "b1", kollegin: "Sophie", sprecher: "Dr. Petsas", schritt: 2, praxis: "fremd" } });
    assert.equal(w.status, 200);
    assert.equal(w.d.ok, true);
    assert.equal(typeof w.d.message, "string");
    assert.equal(w.d.blatt.praxis, "praxisA", "praxis kommt immer vom Mandanten, nicht aus dem Body");
    assert.equal(w.d.blatt.abgeschlossen, false);
    assert.equal(w.d.blatt.wann, Math.floor(uhr / 1000));
    assert.equal(w.d.blatt.schritt, 2);

    const l = await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "b1" });
    assert.equal(l.d.blatt.schritt, 2);
    const fremd = await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "b1" }, "praxisB");
    assert.equal(fremd.d.blatt, null, "andere Praxis sieht das Blatt nicht");
    const nichts = await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "gibtsnicht" });
    assert.equal(nichts.d.ok, true);
    assert.equal(nichts.d.blatt, null);

    // zweites, neueres Blatt derselben Kollegin; eines fuer einen anderen Sprecher
    uhr += 60_000;
    await s.rufe("/tools/kollegin-blatt", { aktion: "schreiben", kollegin: "Sophie", sprecher: "Dr. Petsas", blatt: { kennung: "b2", schritt: 1 } });
    await s.rufe("/tools/kollegin-blatt", { aktion: "schreiben", blatt: { kennung: "b3", kollegin: "Sophie", sprecher: "Sabine" } });
    const o = await s.rufe("/tools/kollegin-blatt", { aktion: "offenes", kollegin: "sophie", sprecher: "dr. petsas" });
    assert.equal(o.d.blatt.kennung, "b2", "neuestes offenes Blatt, Gross/Klein egal");
    const oFremd = await s.rufe("/tools/kollegin-blatt", { aktion: "offenes", kollegin: "Sophie", sprecher: "Dr. Petsas" }, "praxisB");
    assert.equal(oFremd.d.blatt, null);

    const a = await s.rufe("/tools/kollegin-blatt", { aktion: "abschliessen", kennung: "b2" });
    assert.equal(a.d.blatt.abgeschlossen, true);
    const o2 = await s.rufe("/tools/kollegin-blatt", { aktion: "offenes", kollegin: "Sophie", sprecher: "Dr. Petsas" });
    assert.equal(o2.d.blatt.kennung, "b1");

    uhr += 31 * 60_000; // alles aelter als 30 Minuten
    const o3 = await s.rufe("/tools/kollegin-blatt", { aktion: "offenes", kollegin: "Sophie", sprecher: "Dr. Petsas" });
    assert.equal(o3.d.blatt, null);
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "b1" })).d.blatt.kennung, "b1", "lesen geht noch");

    uhr += 2 * 60 * 60_000; // aelter als 2 Stunden: weg
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "b1" })).d.blatt, null);
  } finally { s.schliessen(); }
});

test("Blatt: Fehlerfaelle (Aktion, Kennung, Groesse, Berechtigung, Mandant)", async () => {
  const s = await starte({ berechtigt: (cid) => cid !== "ohneClara" });
  try {
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "loeschen" })).status, 400);
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "lesen" })).status, 400);
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "schreiben" })).status, 400);
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "offenes" })).status, 400);
    const gross = await s.rufe("/tools/kollegin-blatt", { aktion: "schreiben", blatt: { kennung: "x", kollegin: "Sophie", text: "a".repeat(MAX_BLATT_BYTES) } });
    assert.equal(gross.status, 413);
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "x" })).d.blatt, null, "zu grosses Blatt wird nicht gespeichert");
    const verboten = await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "x" }, "ohneClara");
    assert.equal(verboten.status, 403);
    assert.equal(verboten.d.error, "clara_not_entitled");
    assert.equal((await s.rufe("/tools/kollegin-blatt", { aktion: "lesen", kennung: "x" }, "")).status, 400);
  } finally { s.schliessen(); }
});

test("Blatt: ueberlebt Neustart ueber die Datei, kennung wird erzeugt wenn sie fehlt", () => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "kollegin-blatt-"));
  const datei = path.join(ordner, "data", "kollegin-blaetter.json");
  try {
    const eins = erzeugeBlattSpeicher({ datei });
    const b = eins.schreiben("praxisA", { kollegin: "Vera" }, { sprecher: "Sabine" });
    assert.ok(b.kennung, "kennung erzeugt");
    assert.ok(fs.existsSync(datei));
    const zwei = erzeugeBlattSpeicher({ datei });
    assert.equal(zwei.lesen("praxisA", b.kennung).sprecher, "Sabine");
    assert.equal(zwei.offenes("praxisA", "Vera", "Sabine").kennung, b.kennung);
  } finally { fs.rmSync(ordner, { recursive: true, force: true }); }
});

// --- 2. Diana-Lage --------------------------------------------------------------
const DIANA = {
  "clients/praxisA/marketing/radar": { portale: {
    google: { anzahl: 120, schnitt: 4.6, stand: ts("2026-12-09T05:30:00Z"), automatisch: true },
    jameda: { anzahl: 999, schnitt: 1, automatisch: false }, // eingetippt: nicht vorlesen
  } },
  "clients/praxisA/marketing/negativ": { funde: [
    { id: "g-1", portal: "google", sterne: 2, text: "Lange gewartet.", am: ts("2026-12-01T09:00:00Z"), neu: false },
    { id: "p-2", portal: "pickadoc", sterne: 1, text: "Unfreundlich am Telefon.", am: ts("2026-12-08T09:00:00Z"), neu: true },
  ] },
  "clients/praxisA/marketing/umgebung": {
    stand: ts("2026-12-09T05:30:00Z"), radiusM: 3000,
    eigen: { name: "Praxis A", sterne: 4.6, anzahl: 120 },
    nachbarn: [
      { name: "Zahnarzt Nord", sterne: 4.9, anzahl: 80, distanzM: 400 },
      { name: "Zahnarzt Süd", sterne: 4.1, anzahl: 30, distanzM: 1200 },
    ],
  },
  "clients/praxisA/marketingBeitraege": {
    a: { titel: "Prophylaxe", art: "aufklaerung", kanaele: ["meta_instagram", "youtube"], text: "x", status: "veroeffentlicht", erstelltAm: ts("2026-12-05T10:00:00Z") },
    b: { titel: "Implantate", kanaele: ["meta_facebook"], status: "wartet_auf_freigabe", erstelltAm: ts("2026-12-08T10:00:00Z") },
    c: { titel: "Bleaching", kanaele: ["tiktok"], status: "geplant", geplantAm: ts("2026-12-12T08:00:00Z"), erstelltAm: ts("2026-12-07T10:00:00Z") },
  },
};

test("Diana-Lage: radar liest nur echte Portalzahlen", async () => {
  const s = await starte({ daten: DIANA });
  try {
    const r = await s.rufe("/tools/diana-lage", { art: "radar" });
    assert.equal(r.status, 200);
    assert.equal(r.d.ok, true);
    assert.deepEqual(r.d.daten.portale.map((p) => p.portal), ["google"]);
    assert.equal(r.d.daten.portale[0].stand, "2026-12-09T05:30:00.000Z");
    assert.match(r.d.message, /Google: 120 Bewertungen, im Schnitt 4,6 Sterne/);
    assert.doesNotMatch(r.d.message, /jameda|999/);
  } finally { s.schliessen(); }
});

test("Diana-Lage: negativ nennt Anzahl, neue und die neueste", async () => {
  const s = await starte({ daten: DIANA });
  try {
    const r = await s.rufe("/tools/diana-lage", { art: "negativ" });
    assert.equal(r.d.daten.anzahl, 2);
    assert.equal(r.d.daten.neu, 1);
    assert.equal(r.d.daten.funde[0].id, "p-2");
    assert.match(r.d.message, /2 schlechte Bewertungen gefunden, davon eine neu/);
    assert.match(r.d.message, /ein Stern auf Pickadoc vom 8\. Dezember/);
    assert.match(r.d.message, /Unfreundlich am Telefon/);
  } finally { s.schliessen(); }
});

test("Diana-Lage: umgebung und beitraege", async () => {
  const s = await starte({ daten: DIANA });
  try {
    const u = await s.rufe("/tools/diana-lage", { art: "umgebung" });
    assert.equal(u.d.daten.nachbarn.length, 2);
    assert.match(u.d.message, /im Umkreis von 3 Kilometern 2 weitere Praxen/);
    assert.match(u.d.message, /Ihre Praxis hat 4,6 Sterne bei 120 Bewertungen/);
    assert.match(u.d.message, /Zahnarzt Nord mit 4,9 Sternen/);
    assert.match(u.d.message, /Eine Praxis liegt vor Ihnen/);

    const b = await s.rufe("/tools/diana-lage", { art: "BEITRAEGE" });
    assert.deepEqual(b.d.daten.beitraege.map((x) => x.titel), ["Implantate", "Bleaching", "Prophylaxe"]);
    assert.deepEqual(b.d.daten.beitraege[2].kanaele, ["meta_instagram", "youtube"]);
    assert.equal(b.d.daten.beitraege[1].geplantAm, "2026-12-12T08:00:00.000Z");
    assert.match(b.d.message, /„Implantate“ für Facebook, wartet auf Ihre Freigabe/);
    assert.match(b.d.message, /„Bleaching“ für TikTok, geplant für den 12\. Dezember um 09:00 Uhr/);
    assert.match(b.d.message, /„Prophylaxe“ für Instagram und YouTube, veröffentlicht/);
    assert.match(b.d.message, /Ein Beitrag wartet auf Ihre Freigabe/);
  } finally { s.schliessen(); }
});

test("Diana-Lage: leere Praxis sagt ehrlich, dass nichts da ist; unbekannte art 400; nur Pfade der eigenen Praxis", async () => {
  const s = await starte({ daten: DIANA });
  try {
    const erwartet = {
      radar: "Für den Bewertungs-Radar liegen noch keine Zahlen aus den Portalen vor.",
      negativ: "Diana hat keine schlechten Bewertungen gefunden.",
      umgebung: "Für die Umgebung hat Diana noch keine Daten.",
      beitraege: "Diana hat noch keine Beiträge.",
    };
    for (const [art, satz] of Object.entries(erwartet)) {
      const r = await s.rufe("/tools/diana-lage", { art }, "praxisLeer");
      assert.equal(r.status, 200, art);
      assert.equal(r.d.ok, true);
      assert.equal(r.d.message, satz);
    }
    assert.ok(s.gelesen.length >= 4);
    assert.ok(s.gelesen.every((p) => p.startsWith("clients/praxisLeer/")), "liest nur unter der eigenen Praxis");
    assert.equal((await s.rufe("/tools/diana-lage", { art: "umsatz" })).status, 400);
  } finally { s.schliessen(); }
});

// --- 3. Vera-Videos ---------------------------------------------------------------
test("Vera-Videos: neueste zuerst, ohne geloeschte, hoechstens 10", async () => {
  const videos = {};
  for (let i = 1; i <= 12; i++) {
    videos[`v${i}`] = { name: `Avatar - Stimme - Video ${i} - de`, language: "de", status: "finished", createdAt: ts(`2026-11-${String(i).padStart(2, "0")}T10:00:00Z`), isDeleted: false };
  }
  videos.v13 = { name: "Geloescht", language: "en", status: "finished", createdAt: ts("2026-12-08T10:00:00Z"), isDeleted: true };
  videos.v14 = { name: "Neu - el", language: "el", status: "inprogress", createdAt: ts("2026-12-07T10:00:00Z"), isDeleted: false };
  const s = await starte({ daten: { "clients/praxisA/clonRVideos": videos } });
  try {
    const r = await s.rufe("/tools/vera-videos", {});
    assert.equal(r.status, 200);
    assert.equal(r.d.ok, true);
    assert.equal(r.d.videos.length, 10);
    assert.deepEqual(Object.keys(r.d.videos[0]).sort(), ["erstellt", "id", "sprache", "status", "titel"]);
    assert.equal(r.d.videos[0].titel, "Neu - el");
    assert.ok(!r.d.videos.some((v) => v.titel === "Geloescht"));
    assert.equal(r.d.videos[1].titel, "Avatar - Stimme - Video 12 - de");
    assert.match(r.d.message, /^Die letzten 10 Videos von Vera\. Das neueste: „Neu - el“, Griechisch, in Arbeit, vom 7\. Dezember\.$/);

    videos.v12.status = "error";
    videos.v11.status = "inprogress";
    const r2 = await s.rufe("/tools/vera-videos", {});
    assert.match(r2.d.message, /Außerdem ist ein weiteres noch in Arbeit\. Ein weiteres ist fehlgeschlagen\.$/);

    const leer = await s.rufe("/tools/vera-videos", {}, "praxisLeer");
    assert.equal(leer.d.message, "Vera hat für Ihre Praxis noch keine Videos.");
    assert.deepEqual(leer.d.videos, []);
    assert.equal((await s.rufe("/tools/vera-videos", {}, "")).status, 400);
  } finally { s.schliessen(); }
});

test("Firestore-Fehler: 500 mit ehrlichem Satz", async () => {
  const s = await starte({ db: { collection: () => { throw new Error("offline"); } } });
  try {
    for (const [pfad, body] of [["/tools/diana-lage", { art: "radar" }], ["/tools/vera-videos", {}]]) {
      const r = await s.rufe(pfad, body);
      assert.equal(r.status, 500);
      assert.equal(r.d.ok, false);
      assert.match(r.d.message, /Ich komme gerade nicht an/);
    }
  } finally { s.schliessen(); }
});
