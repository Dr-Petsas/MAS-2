// FillR (Michael 07.12.2026): jeder Vorschlag fuer eine Luecke wird gegen die bevorstehenden Termine geprueft.
// Reine Rechnung mit erfundenen Daten, ohne Zugriff auf die Praxis.
// Start: node backend/tests/lueckeTerminPruefung.test.mjs
import assert from "node:assert/strict";

const L = await import("../src/clara/lueckeFuellen.js");

let ok = 0;
const t = async (name, fn) => { await fn(); ok += 1; console.log("  ok -", name); };

const jetzt = new Date("2030-06-01T08:00:00Z").getTime();
const termin = (pid, iso, mehr = {}) => ({
  patient: { id: pid }, start: new Date(iso), status: "confirmed", visitMotive: { id: "kon", name: "Kontrolle" }, calendar: { name: "Dr. Beispiel" }, ...mehr,
});

await t("Naechster Termin je Patient: nur bevorstehend, bestaetigt oder reserviert, nicht geloescht, nicht abgesagt", () => {
  const n = L.naechsteTermineAus([
    termin("a", "2030-06-20T08:00:00Z"), termin("a", "2030-06-10T08:00:00Z"),       // der fruehere zaehlt
    termin("b", "2030-05-20T08:00:00Z"),                                              // vorbei
    termin("c", "2030-06-20T08:00:00Z", { isDeleted: true }),
    termin("d", "2030-06-20T08:00:00Z", { status: "needsConfirmation" }),            // Recall-Platzhalter
    termin("e", "2030-06-20T08:00:00Z", { patientStatus: 5 }),                        // abgesagt
    termin("f", "2030-06-20T08:00:00Z", { status: "reserved" }),
  ], jetzt);
  assert.deepEqual([...n.keys()].sort(), ["a", "f"]);
  assert.equal(n.get("a").startMs, new Date("2030-06-10T08:00:00Z").getTime());
  assert.equal(n.get("a").grund, "Kontrolle");
});

await t("Gleicher Besuchsgrund faellt heraus, anderer Termin bleibt markiert, alle sind geprueft", () => {
  const naechste = L.naechsteTermineAus([
    termin("1", "2030-06-10T08:00:00Z"),
    termin("2", "2030-06-12T07:30:00Z", { visitMotive: { id: "pzr", name: "Zahnreinigung" } }),
  ], jetzt);
  const aus = L.gegenTermineGeprueft([
    { patientId: "1", visitMotiveId: "kon" },
    { patientId: "2", visitMotiveId: "kon" },
    { patientId: "3", visitMotiveId: "kon" },
  ], naechste);
  assert.deepEqual(aus.map((c) => c.patientId), ["2", "3"]);
  assert.ok(aus.every((c) => c.terminGeprueft === true));
  assert.equal(aus[0].naechsterTermin.grund, "Zahnreinigung");
  assert.equal(aus[1].naechsterTermin, undefined);
});

await t("Die Maske bekommt Pruefung und naechsten Termin in Ortszeit", () => {
  const naechste = L.naechsteTermineAus([termin("2", "2030-06-12T07:30:00Z", { visitMotive: { id: "pzr", name: "Zahnreinigung" } })], jetzt);
  const geprueft = L.gegenTermineGeprueft([
    { patientId: "2", name: "Bernd Muster", visitMotiveId: "kon", visitMotiveName: "Kontrolle", phone: "0" },
    { patientId: "3", name: "Carla Probe", visitMotiveId: "kon", visitMotiveName: "Kontrolle", phone: "0" },
  ], naechste);
  const [g] = L.nachBesuchsgrund([...geprueft, { patientId: "4", name: "Dora Alt", visitMotiveId: "kon", visitMotiveName: "Kontrolle", phone: "0" }]);
  const p = Object.fromEntries(g.patienten.map((x) => [x.patientId, x]));
  assert.deepEqual(p["2"].naechster_termin, { datum: "2030-06-12", uhrzeit: "09:30", grund: "Zahnreinigung", behandler: "Dr. Beispiel" });
  assert.equal(p["2"].termin_geprueft, true);
  assert.equal(p["3"].termin_geprueft, true);
  assert.equal(p["3"].naechster_termin, undefined);
  assert.equal(p["4"].termin_geprueft, undefined, "ohne Pruefung kein Feld");
});

await t("Kurz gemerkt: nach zwei Minuten wird neu gelesen", async () => {
  L._bucketCacheLeeren();
  let gelesen = 0;
  const lesen = async () => { gelesen += 1; return [termin("a", "2030-06-20T08:00:00Z")]; };
  await L.naechsteTermine("px", "ox", { lesen, jetzt });
  await L.kommendeGruende("px", "ox", { lesen, jetzt: jetzt + 60000 });
  assert.equal(gelesen, 1);
  await L.naechsteTermine("px", "ox", { lesen, jetzt: jetzt + 3 * 60000 });
  assert.equal(gelesen, 2);
  L._bucketCacheLeeren();
});

console.log(`\n${ok} Pruefungen gruen`);
process.exit(0);
