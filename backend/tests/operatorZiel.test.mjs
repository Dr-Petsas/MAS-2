// Chef 01.12.2026: "Clara muss wissen, mit wem sie redet. Schick mir eine SMS, ruf mich an: das muss
// fluppen." Wer spricht, weiss MAS aus dem gekoppelten Handy (Operator); seine Nummer steht im
// Praxis-Verzeichnis. Die Nummer kommt nie vom Modell.
import { test } from "node:test";
import assert from "node:assert/strict";
import { operatorZiel } from "../src/clara/operatorZiel.js";

const op = { name: "Dr. Michael Petsas", role: "doctor", takeoverPhone: null };

test("Operator mit Eintrag im Verzeichnis: Name vom Operator, Nummer aus dem Verzeichnis", () => {
  const z = operatorZiel(op, { name: "Dr. Petsas", mobile: "0177 6004600", phone: "", email: "chef@example.org" });
  assert.equal(z.name, "Dr. Michael Petsas");
  assert.equal(z.phone, "+491776004600");
  assert.equal(z.email, "chef@example.org");
});

test("Ohne Verzeichnis-Eintrag gilt die am Geraet hinterlegte Nummer", () => {
  const z = operatorZiel({ ...op, takeoverPhone: "+491701234567" }, null);
  assert.equal(z.phone, "+491701234567");
});

test("Operator bekannt, aber keine Nummer: Name bleibt, Nummer leer", () => {
  const z = operatorZiel(op, { name: "Dr. Petsas", mobile: "", phone: "" });
  assert.equal(z.name, "Dr. Michael Petsas");
  assert.equal(z.phone, "");
});

test("Kein Operator: kein Ziel", () => {
  assert.equal(operatorZiel(null, { name: "Dr. Petsas", mobile: "0177 6004600" }), null);
});
