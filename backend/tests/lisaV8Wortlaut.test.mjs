import { test } from "node:test";
import assert from "node:assert/strict";
import { lisaV8Zeilen, lisaV8Text } from "../src/lisa/outbound.js";

// Stand von Lisa V8 (GET /anruf/{id}): zuege = [{wer: "lisa"|"angerufener", text}]
const STAND = {
  ok: true, zustand: "beendet", dauer_s: 52,
  zuege: [
    { wer: "lisa", text: "Guten Tag, hier ist Lisa von der Praxis. Spreche ich mit Herrn Beispiel?" },
    { wer: "angerufener", text: "Ja, am Apparat." },
    { wer: "angerufener", text: "   " },
    { wer: "lisa", text: "Ihre Schiene ist auf dem Weg." },
  ],
};

test("Zeilen in der Form von transcriptItems, leere fallen weg", () => {
  const z = lisaV8Zeilen(STAND);
  assert.equal(z.length, 3);
  assert.deepEqual(z[0], { role: "agent", message: STAND.zuege[0].text, timeInCallSecs: -1 });
  assert.equal(z[1].role, "user");
});

test("Text liest sich zurueck wie bisher (Rolle: Satz je Zeile)", () => {
  const t = lisaV8Text(lisaV8Zeilen(STAND));
  assert.equal(t.split("\n").length, 3);
  assert.match(t, /^Lisa: Guten Tag/);
  assert.match(t, /\nAngerufener: Ja, am Apparat\.\n/);
  for (const zeile of t.split("\n")) assert.match(zeile, /^([A-Za-z_]+):\s*(.+)$/);
});

test("ohne Stand nichts", () => {
  assert.deepEqual(lisaV8Zeilen(null), []);
  assert.deepEqual(lisaV8Zeilen({ ok: true }), []);
  assert.equal(lisaV8Text([]), "");
});
