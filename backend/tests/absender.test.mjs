// Absender-Postfach per Sprache (Michael 04.12.2026: "Sie muss wissen, über welche E-Mail-Adresse, wenn ich mehrere
// habe"). Ohne Firestore und ohne Sprachmodell (Attrappe). Erfundene Postfaecher.
import test from "node:test";
import assert from "node:assert/strict";
import { absenderAusAuftrag, absenderFuerVorgang, kontenFiltern, kontenSprechen, postfachAusAntwort } from "../src/mail/absender.js";

const PRAXIS = { id: "a1", label: "Praxis", email: "info@test-praxis.de", visibility: "praxis", active: true };
const CHEF = { id: "a2", label: "Dr. Test", email: "chef@test-praxis.de", visibility: "private", ownerUserId: "u1", active: true };
const ALT = { id: "a3", label: "Alt", email: "alt@test-praxis.de", visibility: "praxis", active: false };
const antwort = (text) => async () => ({ ok: true, text });

test("Antwort lesen: Nummer im Bereich, 0 heisst nicht genannt, sonst null", () => {
  assert.equal(postfachAusAntwort('{"postfach": 2}', 2), 2);
  assert.equal(postfachAusAntwort('<think>x</think>```json\n{"postfach": 0}\n```', 2), 0);
  assert.equal(postfachAusAntwort('{"postfach": 3}', 2), null);
  assert.equal(postfachAusAntwort("das zweite", 2), null);
});

test("Zur Wahl: nur aktive Postfaecher im Sichtbereich des Chefs", () => {
  assert.deepEqual(kontenFiltern([PRAXIS, CHEF, ALT]).map((k) => k.id), ["a1", "a2"]);
  assert.deepEqual(kontenFiltern([PRAXIS, CHEF, ALT], ["a1"]).map((k) => k.id), ["a1"]);
});

test("Postfach aus dem Auftrag: genannt, nicht genannt, Modellfehler; eines ohne Modell", async () => {
  const konten = [PRAXIS, CHEF];
  assert.equal((await absenderAusAuftrag("Schick es über meine private Mail", konten, { chatFn: antwort('{"postfach": 2}') }))?.id, "a2");
  assert.equal(await absenderAusAuftrag("Schick ihm den Plan", konten, { chatFn: antwort('{"postfach": 0}') }), null);
  assert.equal(await absenderAusAuftrag("Schick ihm den Plan", konten, { chatFn: async () => ({ ok: false }) }), null);
  assert.equal((await absenderAusAuftrag("egal", [PRAXIS], { chatFn: async () => { throw new Error("nicht fragen"); } }))?.id, "a1");
});

test("Versand: Postfach am Vorgang, sonst nur bei einem einzigen; nie raten", () => {
  assert.equal(absenderFuerVorgang({ absenderKontoId: "a2" }, [PRAXIS, CHEF])?.id, "a2");
  assert.equal(absenderFuerVorgang({}, [PRAXIS, CHEF]), null);
  assert.equal(absenderFuerVorgang({ absenderKontoId: "weg" }, [PRAXIS, CHEF]), null);
  assert.equal(absenderFuerVorgang({}, [PRAXIS])?.id, "a1");
});

test("Ansage: doppelte Bezeichnungen werden zur Adresse", () => {
  assert.deepEqual(kontenSprechen([PRAXIS, CHEF]), ["Praxis", "Dr. Test"]);
  assert.deepEqual(kontenSprechen([PRAXIS, { ...CHEF, label: "Praxis" }]), ["info@test-praxis.de", "chef@test-praxis.de"]);
});
