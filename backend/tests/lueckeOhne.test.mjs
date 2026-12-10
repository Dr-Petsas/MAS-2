// "Ja, aber nicht Johannes Sigiani" (Gespraech 10.12.2026 09:27): Lisa ruft den Ausgenommenen nicht an; die Liste kommt
// als Karte auf die Flipscreen.
import test from "node:test";
import assert from "node:assert/strict";
import { ohneAusgenommene, vorschauKarte } from "../src/clara/lueckeDelegieren.js";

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
