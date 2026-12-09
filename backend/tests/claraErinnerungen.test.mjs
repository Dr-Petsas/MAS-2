// Eigene Erinnerungen (Handy-Seite /notiz, Reiter "Für mich", 09.12.2026). Reine Funktionen, ohne Datenbank.
// Alle Namen sind erfunden.
import test from "node:test";
import assert from "node:assert/strict";
import { erinnerungZeile, offeneErinnerungen } from "../src/brain/claraErinnerungen.js";

const e = (id, von, text, seitMs, status = "offen") => ({ id, von, text, seitMs, status });

test("Erinnerungen: nur die der sprechenden Person, offen, aelteste zuerst", () => {
  const docs = [
    e("a", "Erika Probe", "Labor anrufen", 3000),
    e("b", "Max Muster", "Steuerberater zurueckrufen", 1000),
    e("c", "Dr. Erika Probe", "Fortbildung buchen", 2000),
    e("d", "Erika Probe", "Schon erledigt", 500, "erledigt"),
  ];
  assert.deepEqual(offeneErinnerungen(docs, { wer: "Erika Probe" }).map((x) => x.id), ["c", "a"]);
  assert.deepEqual(offeneErinnerungen(docs, { wer: "Max Muster" }).map((x) => x.id), ["b"]);
});

test("Erinnerungen: ohne bekannten Sprecher bekommt Clara keine", () => {
  assert.deepEqual(offeneErinnerungen([e("a", "Erika Probe", "Labor anrufen", 1)], { wer: "" }), []);
});

test("Erinnerungen: hoechstens zehn, leere fallen weg", () => {
  const viele = Array.from({ length: 14 }, (_, i) => e(`x${i}`, "Erika Probe", `Punkt ${i}`, i));
  viele.push(e("leer", "Erika Probe", "   ", 99));
  const out = offeneErinnerungen(viele, { wer: "Erika Probe" });
  assert.equal(out.length, 10);
  assert.ok(!out.some((x) => x.id === "leer"));
});

test("Erinnerungen: Zeile ist kompakt und kennt nur offen oder erledigt", () => {
  const z = erinnerungZeile({ id: "a", text: "  Labor   anrufen ", von: "Erika Probe", status: "irgendwas", seitMs: 5 });
  assert.equal(z.text, "Labor anrufen");
  assert.equal(z.status, "offen");
});
