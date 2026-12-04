// Zimmerbelegung fuer Clara (04.12.2026). Aufruf: node tests/zimmerPlan.test.mjs
import assert from "node:assert/strict";
const { zimmerPlan, zimmerFinden } = await import("../src/clara/zimmerPlan.js");
const t0 = Date.parse("2026-12-07T08:00:00Z"); // 9 Uhr Berlin
const h = (min) => t0 + min * 60000;
const appts = [
  { patientId: "p1", patientName: "Anna Muster", startMs: h(0), endMs: h(30), roomName: "OP 1", visitMotive: "Implantat", calendarName: "Dr. Petsas" },
  { patientId: "p2", patientName: "Ben Beispiel", startMs: h(60), endMs: h(90), roomName: "OP 1", calendarName: "Dr. Petsas" },
  { patientId: "p3", patientName: "Cora Test", startMs: h(30), endMs: h(60), roomName: "Behandlung 2" },
  { patientId: "p4", patientName: "Dora Ohne", startMs: h(45), endMs: h(60), roomName: "" },
  { isAbsence: true, startMs: h(0), endMs: h(600), roomName: "OP 2" },
];
let n = 0; const t = (name, f) => { f(); n++; console.log("  ok -", name); };
t("Zimmer finden: genau, sonst alle Woerter", () => {
  assert.deepEqual(zimmerFinden(["OP 1", "OP 2", "Behandlung 2"], "op"), ["OP 1", "OP 2"]);
  assert.deepEqual(zimmerFinden(["OP 1", "OP 2"], "OP-1"), ["OP 1"]);
});
t("Wer als Naechstes in Zimmer X, mit laufendem Termin und Zimmerluecke", () => {
  const r = zimmerPlan(appts, { zimmer: "OP", jetztMs: h(10) });
  assert.match(r.sagen, /^OP 1: gerade 9 Uhr, Anna Muster, Implantat, bei Dr\. Petsas\. Als Nächstes 10 Uhr, Ben Beispiel, bei Dr\. Petsas\./);
  assert.doesNotMatch(r.sagen, /kein Zimmer/);
});
t("Ueberblick je Zimmer, Abwesenheiten zaehlen nicht", () => {
  const r = zimmerPlan(appts, { jetztMs: h(10) });
  assert.match(r.sagen, /^Behandlung 2: als Nächstes Cora Test um 9:30 Uhr\. OP 1: gerade Anna Muster, als Nächstes Ben Beispiel um 10 Uhr\./);
  assert.doesNotMatch(r.sagen, /OP 2/);
  assert.match(r.context, /9:45 Uhr, Dora Ohne$/m);
});
t("Patient: in welchem Zimmer", () => {
  assert.equal(zimmerPlan(appts, { patient: "Frau Muster" }).sagen, "Anna Muster ist heute um 9 Uhr in OP 1 geplant, bei Dr. Petsas.");
  assert.equal(zimmerPlan(appts, { patient: "Dora Ohne" }).sagen, "Dora Ohne ist heute um 9:45 Uhr geplant.");
  assert.match(zimmerPlan(appts, { patient: "Zorro" }).sagen, /hat heute keinen Termin/);
});
t("Unbekanntes Zimmer", () => {
  assert.match(zimmerPlan(appts, { zimmer: "Labor", jetztMs: h(10) }).sagen, /^Für Labor ist heute kein Termin mit Zimmer eingetragen\. Belegt sind heute: Behandlung 2, OP 1\./);
});
t("Wo muss ich hin: naechster eigener Patient mit Zimmer, laufender zaehlt bis zur Haelfte", () => {
  const meine = appts.filter((a) => a.calendarName === "Dr. Petsas");
  assert.equal(zimmerPlan(meine, { meiner: true, jetztMs: h(-5) }).sagen, "Dein nächster Patient ist Anna Muster, Implantat, um 9 Uhr in OP 1. Danach Ben Beispiel um 10 Uhr in OP 1.");
  assert.match(zimmerPlan(meine, { meiner: true, jetztMs: h(10) }).sagen, /^Gerade läuft Anna Muster, Implantat, seit 9 Uhr in OP 1\./);
  assert.match(zimmerPlan(meine, { meiner: true, jetztMs: h(20) }).sagen, /^Dein nächster Patient ist Ben Beispiel um 10 Uhr in OP 1\.$/);
  assert.equal(zimmerPlan(meine, { meiner: true, jetztMs: h(200) }).sagen, "Heute steht bei dir kein Patient mehr an.");
  const ohneZ = zimmerPlan([appts[3]], { meiner: true, jetztMs: h(0) });
  assert.equal(ohneZ.sagen, "Dein nächster Patient ist Dora Ohne um 9:45 Uhr.");
  assert.equal(ohneZ.ortSatz, "");
});
console.log(`zimmerPlan: ${n} Tests gruen`);
