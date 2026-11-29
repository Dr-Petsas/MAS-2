// 14-Tage-Sperre in "Luecke fuellen": sie liest das ganze Fenster, nicht nur die aeltesten 1000 Eintraege.
// Befund 27.11.2026: 1458 Eintraege im Fenster, gelesen wurde bis zum 24.11.; die Kontakte danach fehlten.
// Ohne Datenbank: die Seiten liefert der Test.
import test from "node:test";
import assert from "node:assert/strict";
import { alleSeiten } from "../src/brain/eventStore.js";
import { recentlyContactedKeys } from "../src/clara/gapFill.js";

/** Seitenweise Abfrage ueber eine Liste, wie Firestore mit startAfter und limit. */
function quelle(liste) {
  const aufrufe = [];
  const seite = async (nach, n) => {
    aufrufe.push({ nach: nach ? nach.id : null, n });
    const ab = nach ? liste.indexOf(nach) + 1 : 0;
    return liste.slice(ab, ab + n);
  };
  return { seite, aufrufe };
}
const docs = (n) => Array.from({ length: n }, (_, i) => ({ id: i }));

test("mehr Eintraege als eine Seite: alle kommen an, jede Seite beginnt nach dem letzten der vorigen", async () => {
  const liste = docs(1458);
  const q = quelle(liste);
  const r = await alleSeiten(q.seite, { groesse: 1000 });
  assert.equal(r.docs.length, 1458);
  assert.equal(r.voll, false);
  assert.deepEqual(r.docs.map((d) => d.id), liste.map((d) => d.id));
  assert.deepEqual(q.aufrufe, [{ nach: null, n: 1000 }, { nach: 999, n: 1000 }]);
});

test("genau volle Seiten: eine leere Seite beendet das Lesen; leere Sammlung: ein Aufruf", async () => {
  const q = quelle(docs(2000));
  const r = await alleSeiten(q.seite, { groesse: 1000 });
  assert.equal(r.docs.length, 2000);
  assert.equal(r.voll, false);
  assert.equal(q.aufrufe.length, 3);
  const leer = quelle([]);
  assert.deepEqual(await alleSeiten(leer.seite), { docs: [], voll: false });
  assert.equal(leer.aufrufe.length, 1);
});

test("Obergrenze: nicht mehr als erlaubt, und es wird gemeldet, dass etwas fehlen kann", async () => {
  const q = quelle(docs(5000));
  const r = await alleSeiten(q.seite, { groesse: 1000, hoechstens: 2500 });
  assert.equal(r.docs.length, 2500);
  assert.equal(r.voll, true);
  assert.deepEqual(q.aufrufe.map((a) => a.n), [1000, 1000, 500]);
});

test("Sperre: ein Lisa-Kontakt sperrt, egal wie viele Eintraege im Fenster davor liegen", async () => {
  const anderes = (i) => ({ channel: "bianca_call", counterparty: { ref: `+4930${100000 + i}` }, subject: { patientId: `b${i}` } });
  const fenster = [
    { channel: "lisa_call", counterparty: { ref: "+4915253904756" }, subject: { patientId: "neu" } },
    ...Array.from({ length: 1457 }, (_, i) => anderes(i)),
    { channel: "lisa_sms", counterparty: { ref: "+4930222222" }, subject: { patientId: "alt" } },
  ];
  let gefragt = null;
  const keys = await recentlyContactedKeys("praxis", async (clientId, since, o) => { gefragt = { clientId, since, o }; return fenster; });
  assert.deepEqual([...keys].sort(), ["p:alt", "p:neu", "t:+4915253904756", "t:+4930222222"]);
  assert.equal(gefragt.clientId, "praxis");
  const tage = (Date.now() - gefragt.since) / 86400000;
  assert.ok(Math.abs(tage - 14) < 0.01, `Fenster ${tage} Tage`);
  assert.deepEqual(gefragt.o.felder, ["channel", "counterparty.ref", "subject.patientId"]);
});

test("scheitert das Lesen, bleibt das Verhalten wie bisher: keine Sperre statt Abbruch", async () => {
  const keys = await recentlyContactedKeys("praxis", async () => { throw new Error("nicht erreichbar"); });
  assert.equal(keys.size, 0);
});
