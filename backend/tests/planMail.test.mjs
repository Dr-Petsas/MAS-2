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
  assert.match(zwei, /habe ich 2 Pläne: /);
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

// --- Michael 08.12.2026: mehrere Pläne in einer Mail, der Faden vom Bearbeiten zum Verschicken, fester Mailtext ---
const drei = [
  { planart: "Kostenvoranschlag Implantologie", geaendert: "2026-12-08T15:15:00Z", betrag: 1697, status: "entwurf", satz: "Kostenvoranschlag Implantologie IMPL-9", inhalt: "Positionen: 9010 Implantat (Zahn 37)" },
  { planart: "Kostenvoranschlag Zahnersatz", geaendert: "2026-12-01T10:00:00Z", betrag: 2400, status: "entwurf", satz: "Kostenvoranschlag Zahnersatz ZE-4", inhalt: "Positionen: 2210 Krone (Zahn 36)" },
  { planart: "Heil- und Kostenplan", geaendert: "2026-11-29T19:35:00Z", betrag: 800, status: "wartet_auf_freigabe", satz: "Heil- und Kostenplan", inhalt: "Positionen: 20a Krone (Zahn 46)" },
];

test("mehrere Pläne: nur wenn das Modell sagt, dass der Arzt es ausdrücklich will", () => {
  const alle = wahlLesen('{"versorgung":["a","b","c"],"passend":[1,2,3],"mehrere":true,"sicher":true}', 3);
  assert.deepEqual(alle.passend, [0, 1, 2]);
  assert.equal(alle.mehrere, true);
  assert.equal(alle.sicher, true);
  const zweifel = wahlLesen('{"versorgung":["a","b","c"],"passend":[1,2],"mehrere":false,"sicher":true}', 3);
  assert.equal(zweifel.mehrere, false);
  assert.equal(zweifel.sicher, false, "zwei passende ohne 'mehrere' bleiben eine Rückfrage");
  const einer = wahlLesen('{"versorgung":["a"],"passend":[1],"mehrere":true,"sicher":true}', 1);
  assert.equal(einer.mehrere, false, "'alle Pläne' bei einem einzigen Plan ist ein Plan");
  assert.equal(einer.sicher, true);
});

test("Faden: ohne ein Wort zum Plan gilt der eben besprochene, auch wenn das Modell anders oder gar nicht antwortet", async () => {
  const anders = async () => ({ ok: true, text: '{"versorgung":["Implantat an 37","Krone an 36","Krone an 46"],"passend":[1,2,3],"mehrere":false,"sicher":false}' });
  const w = await planWaehlen("", drei, { chatFn: anders, zuletzt: 1 });
  assert.deepEqual(w.passend, [1]);
  assert.equal(w.sicher, true);
  assert.equal(w.versorgung[1], "Krone an 36", "die Versorgung zum Vorlesen kommt weiter vom Modell");
  const stumm = await planWaehlen("", drei, { chatFn: async () => ({ ok: false, reason: "timeout" }), zuletzt: 2 });
  assert.deepEqual(stumm.passend, [2]);
  assert.equal(stumm.sicher, true);
});

test("Faden: nennt der Arzt einen Plan, entscheidet weiter das Modell; der letzte Plan und Claras Liste stehen in der Anfrage", async () => {
  let gesehen = "";
  const chatFn = async (m) => { gesehen = m[1].content; return { ok: true, text: '{"versorgung":["a","b","c"],"passend":[1,2],"mehrere":true,"sicher":true}' }; };
  const w = await planWaehlen("die ersten beiden", drei, { chatFn, zuletzt: 2, genannt: [0, 1, 2] });
  assert.deepEqual(w.passend, [0, 1]);
  assert.equal(w.mehrere, true);
  assert.match(gesehen, /Zuletzt besprochen: Plan 3\./);
  assert.match(gesehen, /Clara hat eben diese Pläne genannt, in dieser Reihenfolge: Plan 1, Plan 2, Plan 3\./);
});

test("Rückfrage bei mehreren Plänen bietet 'alle zusammen in einer Mail' an", async () => {
  const { rueckfrageGenannt } = await import("../src/mail/planMail.js");
  const wahl = { passend: [0, 1, 2], sicher: false, versorgung: ["", "", ""] };
  assert.match(rueckfrage("Erika Beispiel", drei, wahl), /oder alle zusammen in einer Mail\?$/);
  assert.deepEqual(rueckfrageGenannt(drei, wahl), [0, 1, 2]);
  assert.deepEqual(rueckfrageGenannt(drei, { passend: [], versorgung: [] }), [0, 1, 2]);
});

test("Mailtext an den Patienten: Dank, 'anbei übersenden wir', Plan mit Datum, kein Betrag", async () => {
  const { planMailText } = await import("../src/mail/planMail.js");
  const t = planMailText({ patient: "Erika Beispiel", plaene: [drei[0]], gruss: "Zahnarztpraxis Beispiel" });
  assert.equal(t.subject, "Ihr Kostenvoranschlag Implantologie");
  assert.match(t.body, /^Guten Tag Erika Beispiel,\n\nvielen Dank für Ihr Vertrauen in unsere Praxis\./);
  assert.match(t.body, /Anbei übersenden wir Ihnen Ihren Kostenvoranschlag Implantologie vom 8\.12\.2026\./);
  assert.match(t.body, /Mit freundlichen Grüßen\nZahnarztpraxis Beispiel$/);
  assert.doesNotMatch(t.body, /Euro|€|1697|9010|Implantat an/);
});

test("Mailtext mit mehreren Plänen: eine Mail, alle Pläne aufgezählt", async () => {
  const { planMailText, vorschauSatz } = await import("../src/mail/planMail.js");
  const kv = planMailText({ patient: "Erika Beispiel", plaene: [drei[0], drei[1]] });
  assert.equal(kv.subject, "Ihre Kostenvoranschläge");
  assert.match(kv.body, /Anbei übersenden wir Ihnen Ihre Kostenvoranschläge:\n\n- Kostenvoranschlag Implantologie vom 8\.12\.2026\n- Kostenvoranschlag Zahnersatz vom 1\.12\.2026\n/);
  assert.match(kv.body, /Mit freundlichen Grüßen$/, "ohne Namen darunter, wenn das Postfach seine Signatur anhängt");
  const gemischt = planMailText({ patient: "Erika Beispiel", plaene: drei });
  assert.equal(gemischt.subject, "Ihre Behandlungspläne");
  assert.equal(vorschauSatz(["A", "B", "C"]), "3 Pläne in einer Mail: A, B und C");
  assert.equal(vorschauSatz(["A"]), "A");
});

test("Mailtext an eine fremde Adresse und an den Arzt selbst", async () => {
  const { planMailText } = await import("../src/mail/planMail.js");
  const fremd = planMailText({ patient: "Erika Beispiel", plaene: [drei[2]], an: "andere" });
  assert.equal(fremd.subject, "Heil- und Kostenplan für Erika Beispiel");
  assert.match(fremd.body, /^Guten Tag,\n\nanbei übersenden wir Ihnen den Heil- und Kostenplan vom 29\.11\.2026 für Erika Beispiel\./);
  assert.doesNotMatch(fremd.body, /Vertrauen/);
  const ich = planMailText({ patient: "Erika Beispiel", plaene: [drei[0], drei[1]], an: "mich", sprecher: "Michael" });
  assert.match(ich.body, /^Hallo Michael,\n\nim Anhang liegen die Kostenvoranschläge von Erika Beispiel:/);
  const mkv = planMailText({ patient: "Erika Beispiel", plaene: [{ planart: "Füllungs-Mehrkostenvereinbarung", geaendert: "2026-12-02T08:00:00Z" }] });
  assert.equal(mkv.subject, "Ihre Füllungs-Mehrkostenvereinbarung");
  assert.match(mkv.body, /Ihnen Ihre Füllungs-Mehrkostenvereinbarung vom 2\.12\.2026\./);
});

test("kurze Namen: beim ersten Mal Art und Inhalt ohne Datum, danach 'den Implantatplan'; gleiche Planart zweimal bleibt ganz (Michael 09.12.2026, 23:08)", async () => {
  const { planNennen, kurzName, _gesprochenLeeren } = await import("../src/mail/planMail.js");
  _gesprochenLeeren();
  const impl = { kennung: "privat-impl|I-1", planart: "Kostenvoranschlag Implantologie", geaendert: "2026-12-08T10:00:00Z" };
  const ze1 = { kennung: "privat-kv|Z-1", planart: "Kostenvoranschlag Zahnersatz", geaendert: "2026-12-08T10:00:00Z" };
  const ze2 = { kennung: "privat-kv|Z-2", planart: "Kostenvoranschlag Zahnersatz", geaendert: "2026-12-01T10:00:00Z" };
  const kb = { kennung: "privat-kb|K-1", planart: "Kostenvoranschlag Schiene", geaendert: "2026-12-08T10:00:00Z" };
  assert.equal(kurzName(kb), "Schienenplan");
  const alle = [impl, ze1, ze2, kb];
  const erst = planNennen("c", [{ p: impl, versorgung: "Implantat an 37" }, { p: ze1, versorgung: "Krone an 37" }], alle);
  assert.deepEqual(erst, ["den Implantatplan (Implantat an 37)", "Kostenvoranschlag Zahnersatz vom 8.12. (Krone an 37)"]);
  const dann = planNennen("c", [{ p: impl, versorgung: "Implantat an 37" }, { p: ze1, versorgung: "Krone an 37" }], alle);
  assert.deepEqual(dann, ["den Implantatplan", "Kostenvoranschlag Zahnersatz vom 8.12. (Krone an 37)"]);
  assert.deepEqual(planNennen("andere-praxis", [{ p: impl, versorgung: "" }], alle), ["den Implantatplan"]);
});

test("feste Wahl: Planarten beim Namen oder 'alle drei' entscheiden ohne Modell (Gespräch 10.12.2026, 07:14 Bronckhorst)", async () => {
  const { festeWahl } = await import("../src/mail/planMail.js");
  const P = [{ planart: "Kostenvoranschlag Schiene" }, { planart: "Kostenvoranschlag Zahnersatz" }, { planart: "Kostenvoranschlag Implantologie" }];
  assert.deepEqual(festeWahl("Implantatplan, Zahnersatzplan und Schienenplan", P)?.passend, [2, 1, 0]);
  assert.deepEqual(festeWahl("Kostenvoranschläge für Implantat 37, Krone 37 und UKPS", P)?.passend, [2, 1, 0]);
  assert.deepEqual(festeWahl("Du sollst alle drei schicken.", P)?.passend, [0, 1, 2]);
  assert.deepEqual(festeWahl("beide", P, [2, 1])?.passend, [2, 1]);
  assert.equal(festeWahl("Implantat mit Krone an 37", P), null);
  assert.equal(festeWahl("den Schienenplan", P), null);
  assert.equal(festeWahl("alle zwei", P), null);
});
