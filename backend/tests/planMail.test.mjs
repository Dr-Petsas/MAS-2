// Plan per Mail (Michael 07.12.2026): Lesen der Modellantwort, Rueckfragen, Aufbau der Anfrage. Ohne Netz, ohne Modell.
import test from "node:test";
import assert from "node:assert/strict";
import { wahlLesen, planWaehlen, rueckfrage, planSprechen } from "../src/mail/planMail.js";

const plaene = [
  { planart: "Kostenvoranschlag Schiene", geaendert: "2026-12-01T10:00:00Z", betrag: 380, status: "entwurf", satz: "Kostenvoranschlag Schiene 12",
    inhalt: "Positionen: 7000 Aufbissbehelf mit adjustierter Oberfläche (Zahn OK)" },
  { planart: "Heil- und Kostenplan", geaendert: "2026-11-29T19:35:00Z", betrag: 2100, status: "wartet_auf_freigabe", satz: "Heil- und Kostenplan",
    inhalt: "Versorgung laut Plan: Teleskopprothese UK\nPositionen: 91d Teleskopkrone (Zahn 33, 43) x2" },
];

test("Antwort lesen: eine sichere Wahl", () => {
  const w = wahlLesen('<think>x</think>{"versorgung":["Aufbissschiene im Oberkiefer","Teleskopprothese im Unterkiefer"],"passend":[1],"sicher":true}', 2);
  assert.deepEqual(w.passend, [0]);
  assert.equal(w.sicher, true);
  assert.equal(w.versorgung[1], "Teleskopprothese im Unterkiefer");
});

test("Antwort lesen: sicher gilt nur bei genau einem Plan", () => {
  const w = wahlLesen('{"versorgung":["a","b"],"passend":[1,2],"sicher":true}', 2);
  assert.equal(w.sicher, false);
  assert.deepEqual(w.passend, [0, 1]);
});

test("Antwort lesen: Nummern ausserhalb der Liste fallen weg, unklar wird leer", () => {
  const w = wahlLesen('{"versorgung":["unklar"],"passend":[3,0,1],"sicher":false}', 2);
  assert.deepEqual(w.passend, [0]);
  assert.equal(w.versorgung[0], "");
});

test("Antwort lesen: kaputtes JSON oder fehlende Felder geben null", () => {
  assert.equal(wahlLesen("kein json", 2), null);
  assert.equal(wahlLesen('{"passend":[1]}', 2), null);
});

test("Anfrage ans Modell traegt Datum, Beschreibung und Inhalt jedes Plans", async () => {
  let gesehen = null;
  const chatFn = async (msgs) => { gesehen = msgs; return { ok: true, text: '{"versorgung":["Schiene","Teleskop"],"passend":[1],"sicher":true}' }; };
  const w = await planWaehlen("den Knirscherschienen-Plan", plaene, { heute: new Date("2026-12-07T09:00:00"), chatFn });
  assert.deepEqual(w.passend, [0]);
  const text = gesehen[1].content;
  assert.match(text, /Montag, 7\.12\.2026/);
  assert.match(text, /Knirscherschienen-Plan/);
  assert.match(text, /7000 Aufbissbehelf/);
  assert.match(text, /Teleskopkrone/);
});

test("Modell nicht erreichbar: null, damit nichts geraten wird", async () => {
  const w = await planWaehlen("x", plaene, { chatFn: async () => ({ ok: false, reason: "timeout" }) });
  assert.equal(w, null);
});

test("Rueckfragen nennen die Plaene nach Inhalt und sagen, dass nichts geschickt ist", () => {
  const v = ["Aufbissschiene", "Teleskopprothese im Unterkiefer"];
  const keiner = rueckfrage("Michael Petsas", plaene, { passend: [], sicher: false, versorgung: v });
  assert.match(keiner, /finde ich für Michael Petsas nicht/);
  assert.match(keiner, /Teleskopprothese im Unterkiefer/);
  assert.match(keiner, /Geschickt habe ich noch nichts/);
  const zwei = rueckfrage("Michael Petsas", plaene, { passend: [0, 1], sicher: false, versorgung: v });
  assert.match(zwei, /2 Pläne in Frage/);
  const einer = rueckfrage("Michael Petsas", plaene, { passend: [1], sicher: false, versorgung: v });
  assert.match(einer, /Meinst du den\?/);
  assert.doesNotMatch(keiner + zwei + einer, /\bSie\b/);
});

test("Plan zum Vorlesen: Planart, Datum, Versorgung", () => {
  assert.equal(planSprechen(plaene[0], "Aufbissschiene"), "Kostenvoranschlag Schiene vom 1.12. (Aufbissschiene)");
});

test("ohne Beschreibung und ohne Treffer: alle Pläne zur Auswahl, kein 'finde ich nicht'", async () => {
  const { planWaehlen } = await import("../src/mail/planMail.js");
  const plaene = [{ planart: "A", inhalt: "x" }, { planart: "B", inhalt: "y" }];
  const chatFn = async () => ({ ok: true, text: '{"versorgung":["a","b"],"passend":[],"sicher":false}' });
  const w = await planWaehlen("", plaene, { chatFn });
  assert.deepEqual(w.passend, [0, 1]);
  const w2 = await planWaehlen("Implantatplan", plaene, { chatFn });
  assert.deepEqual(w2.passend, []);
});
