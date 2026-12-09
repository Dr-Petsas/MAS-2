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

// Faelligkeit (09.12.2026): Tag aus der Eingabe oder vom Sprachmodell aus dem Text.
import { faelligAusAntwort, faelligAusText, heuteSatz, tagOk, zeitOk } from "../src/brain/claraErinnerungen.js";

test("Faelligkeit: nur echte Tage und Uhrzeiten", () => {
  assert.equal(tagOk("2026-12-11"), "2026-12-11");
  assert.equal(tagOk("2026-02-30"), "");
  assert.equal(tagOk("11.12.2026"), "");
  assert.equal(zeitOk("09:30"), "09:30");
  assert.equal(zeitOk("24:00"), "");
});

test("Faelligkeit: Antwort des Modells wird als JSON gelesen, sonst nichts", () => {
  assert.deepEqual(faelligAusAntwort('{"tag": "2026-12-11", "uhrzeit": null}'), { tag: "2026-12-11", zeit: "" });
  assert.deepEqual(faelligAusAntwort('Klar: {"tag":"2026-12-11","uhrzeit":"14:00"}'), { tag: "2026-12-11", zeit: "14:00" });
  assert.deepEqual(faelligAusAntwort('{"tag": null, "uhrzeit": "14:00"}'), { tag: "", zeit: "" });
  assert.deepEqual(faelligAusAntwort("weiss nicht"), { tag: "", zeit: "" });
});

test("Faelligkeit: das Modell bekommt heute und die Notiz, ein Ausfall liefert nichts", async () => {
  const JETZT = Date.UTC(2026, 11, 9, 7, 30); // Mittwoch, 09.12.2026, 08:30 Uhr in Berlin
  assert.ok(heuteSatz(JETZT).includes("Mittwoch, der 09.12.2026"), heuteSatz(JETZT));
  let gesehen = null;
  const chat = async (m) => { gesehen = m; return { ok: true, text: '{"tag":"2026-12-11","uhrzeit":null}' }; };
  assert.deepEqual(await faelligAusText("Bank am Freitag klären", { jetzt: JETZT, chat }), { tag: "2026-12-11", zeit: "" });
  assert.ok(gesehen[0].content.includes("Mittwoch") && gesehen[1].content === "Bank am Freitag klären");
  assert.deepEqual(await faelligAusText("x", { jetzt: JETZT, chat: async () => { throw new Error("aus"); } }), { tag: "", zeit: "" });
});

test("Faelligkeit: faellige zuerst, fruehste vorn", () => {
  const docs = [
    { id: "a", von: "Erika Probe", text: "ohne Tag", seitMs: 1, status: "offen" },
    { id: "b", von: "Erika Probe", text: "Freitag", seitMs: 2, status: "offen", faelligTag: "2026-12-11" },
    { id: "c", von: "Erika Probe", text: "morgen 9 Uhr", seitMs: 3, status: "offen", faelligTag: "2026-12-10", faelligZeit: "09:00" },
  ];
  assert.deepEqual(offeneErinnerungen(docs, { wer: "Erika Probe" }).map((x) => x.id), ["c", "b", "a"]);
});
