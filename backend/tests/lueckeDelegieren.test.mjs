// Clara beauftragt Lisa fuer eine Luecke (Michael 07.12.2026): nur die reinen Teile, ohne Netz.
// node tests/lueckeDelegieren.test.mjs
import assert from "node:assert/strict";
import { auftragFuer, berichtSatz, holen, kandidatenFuerLisa, merken, vergessen, vorschauSatz, zuBerichten } from "../src/clara/lueckeDelegieren.js";

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log(`OK   ${name}`); };

const gruppen = [
  { besuchsgrund: "Kontrolle", visitMotiveId: "kon", patienten: [
    { patientId: "a", name: "Anna", telefon: true, overdueDays: 100, quelle: "recall", faellig: "seit 3 Monaten fällig" },
    { patientId: "b", name: "Bernd", telefon: false, overdueDays: 900 },
    { patientId: "c", name: "Carla", telefon: true, overdueDays: 800, naechster_termin: { datum: "2026-12-20", uhrzeit: "10:00" } },
    { patientId: "d", name: "Dieter", telefon: true, overdueDays: 500, anlass_abgleich: "abweichend", anlass_sicher: false },
    { patientId: "e", name: "Eva", telefon: true, overdueDays: 400, anlass_abgleich: "gleich", anlass_sicher: true, quelle: "absage" },
  ] },
  { besuchsgrund: "PZR", visitMotiveId: "pzr", patienten: [
    { patientId: "a", name: "Anna", telefon: true, overdueDays: 100 },
    { patientId: "f", name: "Frank", telefon: true, overdueDays: 50 },
  ] },
];

t("Kandidaten: ohne Telefon, mit anstehendem Termin, mit offener Anlass-Wahl fallen raus; doppelt nur einmal; Faelligste zuerst", () => {
  const k = kandidatenFuerLisa(gruppen);
  assert.deepEqual(k.map((p) => p.patientId), ["e", "a", "f"]);
  assert.equal(k[0].anlass_sicher, true);
  assert.equal(k[1].faellig_tage, 100);
  assert.equal(k[1].grundId, "kon");
  assert.equal(k[2].grundName, "PZR");
});

t("Kandidaten: hoechstens die vorgegebene Zahl", () => {
  assert.equal(kandidatenFuerLisa(gruppen, 2).length, 2);
});

t("Auftrag: Beginn in Berliner Zeit, Ende aus der Dauer", () => {
  const a = auftragFuer({ date: "2026-12-09", startMin: 9 * 60, minutes: 45, calendarId: "k1", calendarName: "Dr. X" }, [], { clientId: "c", locationId: "l" });
  assert.equal(new Date(a.startMs).toISOString(), "2026-12-09T08:00:00.000Z");
  assert.equal(a.endMs - a.startMs, 45 * 60000);
  assert.equal(a.weg, "anruf");
  assert.equal(a.behandler, "Dr. X");
});

const patienten = [{ patientId: "a", name: "Anna" }, { patientId: "e", name: "Eva" }, { patientId: "f", name: "Frank" }, { patientId: "g", name: "Gina" }];

t("Vorschau: Thema, drei Namen, Rest gezaehlt, Frage am Ende", () => {
  const v = vorschauSatz("die Lücke morgen", patienten, { lisa: { imFenster: true }, erreichbar: {}, lisaVorschau: { thema: "Kurzfristig frei gewordener Termin." } });
  assert.equal(v.start, true);
  assert.match(v.text, /Thema: Kurzfristig frei gewordener Termin\./);
  // Seit 10.12.2026 nennt die Vorschau die Gesamtzahl (keine feste Grenze mehr).
  assert.match(v.text, /4 Patienten passen, wer am längsten nicht da war, zuerst: Anna, Eva, Frank und 1 weitere\./);
  assert.match(v.text, /Soll Lisa loslegen\?$/);
});

t("Vorschau: Sperre von Lisa -> kein Start", () => {
  const v = vorschauSatz("die Lücke", patienten, { lisa: { sperre: "Lisa ist für diese Praxis nicht eingeschaltet." } });
  assert.equal(v.start, false);
  assert.match(v.text, /nicht eingeschaltet/);
});

t("Vorschau: nicht anrufbare fallen raus; niemand anrufbar -> kein Start", () => {
  const v = vorschauSatz("die Lücke", patienten, { lisa: {}, erreichbar: { a: { anruf: false }, e: { anruf: true } } });
  assert.deepEqual(v.anrufbar.map((p) => p.patientId), ["e", "f", "g"]);
  const leer = vorschauSatz("die Lücke", patienten.slice(0, 1), { lisa: {}, erreichbar: { a: { anruf: false } } });
  assert.equal(leer.start, false);
});

t("Vorschau: ausserhalb des Fensters und Probebetrieb werden gesagt", () => {
  const v = vorschauSatz("die Lücke", patienten, { lisa: { imFenster: false, fenster: "Lisa ruft erst ab 8 Uhr an.", trocken: true }, erreichbar: {} });
  assert.match(v.text, /ab 8 Uhr/);
  assert.match(v.text, /Probebetrieb/);
});

t("Merken: nur 15 Minuten, vergessen loescht", () => {
  merken("c1", { wo: "x", auftrag: {} }, 1000);
  assert.ok(holen("c1", 1000 + 14 * 60000));
  assert.equal(holen("c1", 1000 + 16 * 60000), null);
  merken("c1", { wo: "x", auftrag: {} });
  vergessen("c1");
  assert.equal(holen("c1"), null);
});

const aktionen = [
  { id: "1", erstelltVon: "clara:Michael", status: "gefuellt", startMs: Date.parse("2026-12-09T08:00:00Z"), patienten: [
    { name: "Eva", status: "termin" }, { name: "Bernd", status: "termin_anders", hinweis: "Termin an anderem Tag gebucht: 14.12.2026 um 11:00 Uhr." }, { name: "Anna", status: "nicht_erreicht" }] },
  { id: "2", erstelltVon: "clara:Michael", status: "laeuft", patienten: [] },
  { id: "3", erstelltVon: "uid123", status: "gefuellt", patienten: [] },
  { id: "4", erstelltVon: "clara:Kiriakos", status: "beendet", patienten: [] },
  { id: "5", erstelltVon: "clara:Michael", status: "beendet", claraBerichtetMs: 1, patienten: [] },
];

t("Bericht: nur fertige, von Clara gestartete, noch nicht gemeldete; je Person", () => {
  assert.deepEqual(zuBerichten(aktionen, "Michael").map((a) => a.id), ["1"]);
  assert.deepEqual(zuBerichten(aktionen).map((a) => a.id), ["1", "4"]);
});

t("Bericht: Satz nennt wer kommt und wer einen anderen Tag gebucht hat", () => {
  const satz = berichtSatz(aktionen[0]);
  assert.match(satz, /Mittwoch, 9\. Dezember um 09:00 Uhr/);
  assert.match(satz, /Lücke geschlossen: Eva kommt/);
  assert.match(satz, /anderen Tag gebucht hat Bernd am 14\.12\. um 11:00 Uhr/);
  assert.match(berichtSatz({ ...aktionen[3], startMs: 0 }), /offen geblieben/);
});

console.log(`\n${n} Tests gruen`);
