// "Ja, aber nicht Johannes Sigiani" (Gespraech 10.12.2026 09:27): Lisa ruft den Ausgenommenen nicht an; die Liste kommt
// als Karte auf die Flipscreen.
import test from "node:test";
import assert from "node:assert/strict";
import { anrufReihe, ohneAusgenommene, probeNummerAus, vorschauKarte, vorschlagAendern, vorschlagSeite } from "../src/clara/lueckeDelegieren.js";

const P = [
  { patientId: "1", name: "Asli Davarci", grundName: "Kontrolle" },
  { patientId: "2", name: "Ioannis Sigianni", grundName: "Kontrolle" },
  { patientId: "3", name: "Jessika Scheulen", grundName: "PZR" },
];

test("gesprochener Name trifft auch ungenau geschrieben", () => {
  const r = ohneAusgenommene(P, ["Johannes Sigiani"]);
  assert.deepEqual(r.raus.map((p) => p.patientId), ["2"]);
  assert.deepEqual(r.patienten.map((p) => p.patientId), ["1", "3"]);
});

test("ohne Angabe oder ohne Treffer bleibt alles", () => {
  assert.equal(ohneAusgenommene(P, []).patienten.length, 3);
  assert.equal(ohneAusgenommene(P, ["Meier"]).patienten.length, 3);
  assert.equal(ohneAusgenommene(P, ["Scheulen"]).patienten.length, 2);
});

test("Karte nennt die Reihenfolge", () => {
  const k = vorschauKarte("Montag, 9:15 Uhr", P);
  assert.equal(k.kind, "luecke_vorschau");
  assert.equal(k.items[1].text, "2. Ioannis Sigianni · Kontrolle");
});

test("Probeanruf: eine genannte Nummer wird genommen, Unbrauchbares nicht (Michael 11.12.2026)", () => {
  assert.equal(probeNummerAus("0171 555 0123"), "01715550123");
  assert.equal(probeNummerAus("+49 171/5550123"), "+491715550123");
  assert.equal(probeNummerAus("0049 211 30293029"), "+4921130293029");
  assert.equal(probeNummerAus("12"), "");
  assert.equal(probeNummerAus(undefined), "");
});

// Abwaehlen statt anwaehlen (Michael 11.12.2026): alle gewaehlt, Abgewaehlte ganz nach hinten, "gar nicht" = raus.
const V = { wo: "Montag, 10:15 Uhr", auftrag: { locationId: "L", patienten: P } };

test("Reihe: Abgewaehlte ans Ende, Ausgenommene fehlen, sonst Reihenfolge wie vorgeschlagen", () => {
  assert.deepEqual(anrufReihe(P, { hinten: ["1"] }).map((p) => p.patientId), ["2", "3", "1"]);
  assert.deepEqual(anrufReihe(P, { hinten: ["1"], ausser: ["3"] }).map((p) => p.patientId), ["2", "1"]);
  assert.deepEqual(anrufReihe(P).map((p) => p.patientId), ["1", "2", "3"]);
});

test("Sprache: 'ohne X' stellt nach hinten, 'X gar nicht' nimmt heraus", () => {
  const a = vorschlagAendern(V, { nachHinten: ["Davarci"] });
  assert.deepEqual(a.neuHinten.map((p) => p.patientId), ["1"]);
  assert.deepEqual(a.vorschlag.auftrag.patienten.map((p) => p.patientId), ["2", "3", "1"]);
  const b = vorschlagAendern(a.vorschlag, { garNicht: ["Davarci"] });
  assert.deepEqual(b.neuRaus.map((p) => p.patientId), ["1"]);
  assert.deepEqual(b.vorschlag.hinten, []);
  assert.deepEqual(b.vorschlag.auftrag.patienten.map((p) => p.patientId), ["2", "3"]);
  // Clara gibt die Namen beim naechsten Ja wieder mit: dann aendert sich nichts mehr, das Ja ist ein Ja.
  const c = vorschlagAendern(b.vorschlag, { nachHinten: ["Davarci"], garNicht: ["Davarci"] });
  assert.equal(c.neuHinten.length + c.neuRaus.length, 0);
});

test("Flipscreen: antippen stellt nach hinten, nochmal tippen holt zurueck; Ausgenommene bleiben draussen", () => {
  const a = vorschlagAendern(V, { umschalten: "2" });
  assert.deepEqual(a.vorschlag.auftrag.patienten.map((p) => p.patientId), ["1", "3", "2"]);
  const b = vorschlagAendern(a.vorschlag, { umschalten: "2" });
  assert.equal(b.nachVorn.patientId, "2");
  assert.deepEqual(b.vorschlag.auftrag.patienten.map((p) => p.patientId), ["1", "2", "3"]);
  const c = vorschlagAendern(vorschlagAendern(V, { garNicht: ["Scheulen"] }).vorschlag, { umschalten: "3" });
  assert.deepEqual(c.vorschlag.auftrag.patienten.map((p) => p.patientId), ["1", "2"]);
  assert.deepEqual(vorschlagAendern(V, { umschalten: "gibtsnicht" }).vorschlag.hinten, []);
});

test("Flipscreen: Endlosliste in Seiten, mit Nummer und Markierung", () => {
  const viele = Array.from({ length: 95 }, (_, i) => ({ patientId: `p${i}`, name: `N${i}`, grundName: "Kontrolle" }));
  const v = vorschlagAendern({ wo: "x", auftrag: { patienten: viele } }, { umschalten: "p0" }).vorschlag;
  const s1 = vorschlagSeite(v, { ab: 0, anzahl: 40 });
  assert.equal(s1.gesamt, 95);
  assert.equal(s1.patienten.length, 40);
  assert.equal(s1.patienten[0].patientId, "p1");
  const s3 = vorschlagSeite(v, { ab: 80, anzahl: 40 });
  assert.equal(s3.patienten.length, 15);
  assert.deepEqual(s3.patienten.at(-1), { patientId: "p0", name: "N0", grund: "Kontrolle", nr: 95, hinten: true });
  assert.equal(s3.hintenZahl, 1);
});

test("Karte markiert die hinten Angestellten", () => {
  const k = vorschauKarte("Montag", anrufReihe(P, { hinten: ["1"] }), ["1"]);
  assert.match(k.items[2].text, /hinten angestellt/);
  assert.match(k.footer, /Antippen/);
});

test("Freigabe im Probeanruf: wartende Praxen werden gefunden, nach dem Start nicht mehr", async () => {
  const { merken, holen, mitProbeanruf, vergessen } = await import("../src/clara/lueckeDelegieren.js");
  merken("praxisA", { auftrag: { patienten: [] }, probe: { anrufId: "p1", ms: Date.now() } });
  merken("praxisB", { auftrag: { patienten: [] } });
  assert.deepEqual(mitProbeanruf().filter((k) => k.startsWith("praxis")), ["praxisA"]);
  merken("praxisA", { ...holen("praxisA"), startet: true });
  assert.deepEqual(mitProbeanruf().filter((k) => k.startsWith("praxis")), []);
  vergessen("praxisA"); vergessen("praxisB");
});
