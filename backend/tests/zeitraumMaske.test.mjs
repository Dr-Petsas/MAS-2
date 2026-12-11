// FillR-Maske laedt nach wie der Sprachweg (Michael 10.12.2026): reine Regeln. node tests/zeitraumMaske.test.mjs
import assert from "node:assert/strict";
import { aktionUebernehmen, maskenSicht, maskenZeitraum, naechsteLuecke, poolFuerRunde } from "../src/clara/zeitraumFuellen.js";

let n = 0;
const t = (name, fn) => { fn(); n += 1; console.log(`OK   ${name}`); };

const luecke = { date: "2026-12-14", startMin: 615, minutes: 30, calendarId: "k1", calendarName: "Dr. Muster" };
const basis = { id: "z1", clientId: "c", locationId: "L", luecke, aktionId: "a1" };

t("Maske: die erste Runde ist die Aktion der Maske, eine einzelne offene Luecke", () => {
  const z = maskenZeitraum({ ...basis, angerufen: ["p1", "p2", "p1", ""], ausser: ["p9"], text: "Bitte siezen." }, 1000);
  assert.equal(z.status, "laeuft");
  assert.equal(z.einzeln, true);
  assert.equal(z.quelle, "maske");
  assert.equal(z.aktionId, "a1");
  assert.deepEqual(z.aktionen, ["a1"]);
  assert.deepEqual(z.angerufen, ["p1", "p2"]);
  assert.deepEqual(z.ausser, ["p9"]);
  assert.equal(z.text, "Bitte siezen.");
  assert.equal(z.luecken.length, 1);
  assert.equal(z.luecken[0].status, "offen");
  assert.equal(z.fenster.startMs, z.luecken[0].startMs);
  assert.equal(z.fenster.endMs - z.fenster.startMs, 30 * 60_000);
});

t("Maske: ohne Aktion, Ort oder Luecke entsteht nichts", () => {
  assert.equal(maskenZeitraum({ ...basis, aktionId: "" }), null);
  assert.equal(maskenZeitraum({ ...basis, locationId: "" }), null);
  assert.equal(maskenZeitraum({ ...basis, luecke: { ...luecke, minutes: 0 } }), null);
  assert.equal(maskenZeitraum({ ...basis, luecke: { ...luecke, calendarId: "" } }), null);
});

t("Maske: endet die erste Runde ohne Zusage, bleibt die Luecke offen und die naechste Runde kommt", () => {
  const z = maskenZeitraum(basis, 0);
  const aktion = {
    status: "beendet", startMs: z.luecken[0].startMs, calendarId: "k1",
    patienten: [{ patientId: "p1", status: "abgelehnt" }, { patientId: "p2", status: "nicht_erreicht" }, { patientId: "p3", status: "wartet" }],
  };
  assert.equal(aktionUebernehmen(z, aktion, z.luecken[0].startMs - 86_400_000), true);
  assert.equal(z.status, "laeuft");
  assert.deepEqual(z.angerufen.sort(), ["p1", "p2"]);
  assert.ok(naechsteLuecke(z.luecken, z.luecken[0].startMs - 86_400_000));
});

t("Maske: Zusage in der Luecke schliesst sie, der Zeitraum ist fertig", () => {
  const z = maskenZeitraum(basis, 0);
  const aktion = { status: "gefuellt", startMs: z.luecken[0].startMs, calendarId: "k1", patienten: [{ patientId: "p1", name: "Erika Beispiel", status: "termin" }] };
  aktionUebernehmen(z, aktion, 0);
  assert.equal(z.luecken[0].status, "zu");
  assert.equal(naechsteLuecke(z.luecken, 0), null);
});

t("Maske: Stopp der Maske beendet den Zeitraum", () => {
  const z = maskenZeitraum(basis, 0);
  aktionUebernehmen(z, { status: "gestoppt", startMs: z.luecken[0].startMs, calendarId: "k1", patienten: [] }, 0);
  assert.equal(z.status, "gestoppt");
});

t("Maske: Nachladen ohne Grenze ueber Runden, niemand zweimal, Abgewaehlte nie, frueher Angerufene hinten", () => {
  const z = maskenZeitraum({ ...basis, angerufen: ["p1"], ausser: ["p2"] }, 0);
  const kandidaten = Array.from({ length: 45 }, (_, i) => ({ patientId: `p${i + 1}`, name: `N${i + 1}`, overdueDays: 1000 - i }));
  const runde1 = poolFuerRunde(kandidaten, { angerufen: [...z.angerufen, ...z.ausser], frueher: ["p3"] });
  assert.equal(runde1.length, 20);
  assert.ok(!runde1.some((p) => p.patientId === "p1" || p.patientId === "p2"));
  assert.ok(!runde1.some((p) => p.patientId === "p3")); // hinten: kommt erst, wenn vorn niemand mehr ist
  assert.equal(runde1[0].patientId, "p4");
  const runde2 = poolFuerRunde(kandidaten, { angerufen: [...z.angerufen, ...z.ausser, ...runde1.map((p) => p.patientId)], frueher: ["p3"] });
  assert.equal(runde2.length, 20);
  assert.ok(!runde2.some((p) => runde1.includes(p)));
  const runde3 = poolFuerRunde(kandidaten, { angerufen: [...z.angerufen, ...z.ausser, ...runde1, ...runde2].map((p) => (typeof p === "string" ? p : p.patientId)), frueher: ["p3"] });
  assert.equal(runde3[runde3.length - 1].patientId, "p3");
});

t("Maske: Sicht fuer die Maske nennt Stand, laufende Runde und alle Runden", () => {
  const z = { ...maskenZeitraum(basis, 0), aktionId: "a2", aktionen: ["a1", "a2"], angerufen: ["p1", "p2"], ausser: ["p9"] };
  assert.deepEqual(maskenSicht(z), {
    id: "z1", status: "laeuft", aktionId: "a2", aktionen: ["a1", "a2"], angerufen: 2, ausgenommen: 1, hinten: 0, warteGrund: "", lueckeStatus: "offen", quelle: "maske",
  });
});

t("Abgewaehlte ganz hinten: nach allen anderen, auch nach den frueher Angerufenen", () => {
  const k = [{ patientId: "a", overdueDays: 900 }, { patientId: "b", overdueDays: 800 }, { patientId: "c", overdueDays: 700 }, { patientId: "d", overdueDays: 600 }];
  const r = poolFuerRunde(k, { frueher: ["b"], ganzHinten: ["a"] }).map((p) => p.patientId);
  assert.deepEqual(r, ["c", "d", "b", "a"]);
  const z = maskenZeitraum({ ...basis, hinten: ["a", "a", ""] }, 0);
  assert.deepEqual(z.hinten, ["a"]);
  assert.equal(maskenSicht(z).hinten, 1);
});

console.log(`\n${n} Tests bestanden.`);
