// Zweite Pruefung (Gespraech 10.12.2026): "9100 neben 9120 abgegolten" widerspricht der Bestimmung der 9100
// ("ein Drittel der Gebuehr"). Das Urteil kommt vom Modell; widerspricht die Antwort, spricht die Bestimmung im Wortlaut.
import "dotenv/config";
import test from "node:test";
import assert from "node:assert/strict";
import { _setAbrechnung, _setAbrechnungPruefer, abrechnungAntwort } from "../src/hkp/antwortVerstehen.js";
import { wissenFuer } from "../src/hkp/wissen.js";

const FRAGE = "Kann GOZ 9100 zusammen mit GOZ 9120 abgerechnet werden?";
const FALSCH = "Laut Bestimmung zur GOZ 9100 ist die Leistung nach der Nummer 9120 abgegolten, sodass eine separate Abrechnung nicht möglich ist.";
const RICHTIG = "Laut Bestimmung zur GOZ 9100 ist ein Drittel der Gebühr der Nummer 9100 berechnungsfähig, wenn sie in derselben Kieferhälfte neben der 9120 erbracht wird.";

test("Wissensbasis: 9120 mit vollem Leistungstext, 9100 mit der Drittel-Regel", () => {
  const w = wissenFuer(FRAGE);
  assert.match(w, /Wundverschluss/);
  assert.match(w, /ein Drittel der Gebühr der Nummer 9100/);
});

test("Pruefung verwirft den Widerspruch: Bestimmung im Wortlaut", async () => {
  _setAbrechnung(async () => ({ ok: true, text: FALSCH }));
  const gesehen = [];
  _setAbrechnungPruefer(async (m) => { gesehen.push(m[1].content); return { ok: true, text: '{"passt": false, "grund": "widerspricht der Bestimmung"}' }; });
  try {
    const a = await abrechnungAntwort({ frage: FRAGE });
    assert.notEqual(a.quelle, "modell", a.message);
    assert.match(a.message, /Drittel/);
    assert.ok(gesehen[0].includes(FALSCH) && gesehen[0].includes("ein Drittel der Gebühr"));
  } finally {
    _setAbrechnung(null);
    _setAbrechnungPruefer(null);
  }
});

test("Pruefung passt oder antwortet nicht: Modellantwort bleibt", async () => {
  _setAbrechnung(async () => ({ ok: true, text: RICHTIG }));
  try {
    _setAbrechnungPruefer(async () => ({ ok: true, text: '{"passt": true, "grund": ""}' }));
    assert.equal((await abrechnungAntwort({ frage: FRAGE })).message, RICHTIG);
    _setAbrechnungPruefer(async () => ({ ok: false }));
    assert.equal((await abrechnungAntwort({ frage: FRAGE })).message, RICHTIG);
  } finally {
    _setAbrechnung(null);
    _setAbrechnungPruefer(null);
  }
});
