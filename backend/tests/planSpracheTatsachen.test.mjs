// Antwort von /tools/plan-ki (planSprache) als Tatsachen für Text-Clara (Dr. Petsas 29.11.2026):
// Plankennung, Zahl offener Meldungen vom Programm gezählt, neue Meldungen nach der Änderung, Rückfrage mit Kennung,
// Korrekturlauf vom Aufrufer, Löschen mit Änderungskennung. PlanR ist ein lokaler Nachbau, das Modell ein fester Zug.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const CID = "zzz-mas2-sprache-tatsachen";
process.env.PLANR_HKP_KEY = "k";

const S = await import("../src/vendor/plan-ki-engine.mjs");
const lager = new Map();
const lege = (modul, nummer, status = "entwurf") => {
  const plan = S.neu(modul);
  lager.set(`${modul}|${nummer}`, { karte: { modul, nummer, patient: "Petra Privattest", betrag: S.bewerten(modul, plan).betrag, status, geaendert: "2026-11-17T10:00:00.000Z" }, plan, stand: "2026-11-17T10:00:00.000Z", weg: false });
};
lege("privat-par", "PAR-2026-0031");
lege("privat-kb", "KB-2026-0032");

const planr = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://planr");
  let roh = "";
  for await (const c of req) roh += c;
  const senden = (status, d) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.headers["x-planr-key"] !== "k" || u.searchParams.get("clientId") !== CID) return senden(401, { ok: false });
  if (u.pathname === "/api/intern/plaene") return senden(200, { ok: true, plaene: [...lager.values()].filter((e) => !e.weg).map((e) => ({ ...e.karte, inhalt: true })) });
  if (u.pathname === "/api/intern/plan" && req.method === "GET") {
    const e = lager.get(`${u.searchParams.get("modul")}|${u.searchParams.get("nummer")}`);
    return e ? senden(200, { ok: true, karte: e.karte, plan: e.plan, stand: e.stand, einst: {} }) : senden(404, { ok: false });
  }
  const b = JSON.parse(roh || "{}");
  const e = lager.get(`${b.modul}|${b.nummer}`);
  if (!e) return senden(404, { ok: false });
  if (u.pathname === "/api/intern/plan/loeschen") { e.weg = true; return senden(200, { ok: true }); }
  if (u.pathname === "/api/intern/plan") {
    if (b.basis !== e.stand) return senden(409, { ok: false, veraltet: true });
    e.plan = b.plan; e.karte.betrag = b.betrag; e.stand = new Date(new Date(e.stand).getTime() + 1000).toISOString();
    return senden(200, { ok: true, stand: e.stand });
  }
  return senden(404, { ok: false });
});
await new Promise((r) => planr.listen(0, "127.0.0.1", r));
process.env.PLANR_URL = `http://127.0.0.1:${planr.address().port}`;
test.after(() => planr.close());

const { planSprache, pruefBericht, _setzen } = await import("../src/hkp/planSprache.js");
const { planKiBlick } = await import("../src/hkp/planKiZug.js");
const { meldungenZahl } = await import("../src/hkp/planKi.js");
const { mitUndo } = await import("../src/clara/rueckgaengig.js");

const gefragt = [];
let antworten = () => ({ ok: true, art: "auskunft", antwort: "Auskunft.", schritte: [], pruefung: false });
_setzen({ zug: async (b) => { gefragt.push(b); return antworten(b); } });
const d = { namePasst: (g, p) => (String(g).toLowerCase().includes(String(p.lastName).toLowerCase()) ? 1 : 0), mitUndo };
const par = { name: "Privattest", planart: "privat-par" };
const stand = () => meldungenZahl(planKiBlick(S.blick("privat-par", lager.get("privat-par|PAR-2026-0031").plan, {})));

test("pruefBericht: behoben, noch offen und neu durch die Änderung zählt das Programm", () => {
  assert.deepEqual(pruefBericht([], []), { text: "", behoben: 0, neu: [] });
  assert.match(pruefBericht(["a"], []).text, /die Meldung ist behoben, es zeigt keine Fehler oder Warnungen mehr/);
  assert.match(pruefBericht(["a", "b"], []).text, /alle 2 Meldungen sind behoben/);
  const r = pruefBericht(["a", "b"], ["b", "c"]);
  assert.equal(r.behoben, 1);
  assert.deepEqual(r.neu, ["c"]);
  assert.equal(r.text, "Prüfmodul: 1 behoben, 2 noch offen. Neu durch die Änderung: c.");
  assert.equal(pruefBericht(["a"], ["a"]).text, "Prüfmodul: 1 offen. Offen: a.");
  assert.match(pruefBericht([], ["a", "b", "c", "d", "e"]).text, /5 offen\. Neu durch die Änderung: a\. b\. c\. \(und 2 weitere\)/);
});

test("Auskunft: Plankennung, Planart, Nummer und die gezählten Meldungen stehen an der Antwort", async () => {
  const r = await planSprache(CID, { ...par, text: "Was steht im Plan?" }, d);
  assert.equal(r.plan, "privat-par|PAR-2026-0031");
  assert.equal(r.planart, "privat-par");
  assert.equal(r.nummer, "PAR-2026-0031");
  assert.deepEqual(r.offen, stand());
  assert.equal(r.geaendert, undefined);
  assert.equal(r.rueckfrage, undefined);
  assert.equal(gefragt.at(-1).korrektur, undefined);
});

test("Die Kennung aus der Antwort trifft den Plan wieder, ohne Namen", async () => {
  const r = await planSprache(CID, { plan: "privat-kb|KB-2026-0032", text: "Was steht im Plan?" }, d);
  assert.equal(r.plan, "privat-kb|KB-2026-0032");
  assert.equal(gefragt.at(-1).blick.planart, S.blick("privat-kb", lager.get("privat-kb|KB-2026-0032").plan, {}).planart);
});

test("mehrere Pläne: Rückfrage plan_wahl mit den Kennungen zur Auswahl", async () => {
  const r = await planSprache(CID, { name: "Privattest", text: "Was kostet das?" }, d);
  assert.equal(r.rueckfrage, "plan_wahl");
  assert.deepEqual([...r.plaene].sort(), ["privat-kb|KB-2026-0032", "privat-par|PAR-2026-0031"]);
  assert.deepEqual(r.auswahl[0].werte, r.plaene);
  assert.equal(r.auswahl[0].punkte.length, 2);
  const niemand = await planSprache(CID, { name: "Herr Niemand", text: "Was kostet das?" }, d);
  assert.equal(niemand.rueckfrage, "patient");
});

// Wünsche bc-72f55c29, 30.11.2026.
test("Planart ohne passenden Plan: die Pläne des Patienten stehen zur Wahl, keiner wird stillschweigend genommen", async () => {
  const vorher = gefragt.length;
  for (const planart of ["privat-kv", "privat"]) {
    const r = await planSprache(CID, { name: "Privattest", planart, text: "Was kostet das?" }, d);
    assert.equal(r.rueckfrage, "plan_wahl", r.message);
    assert.deepEqual([...r.plaene].sort(), ["privat-kb|KB-2026-0032", "privat-par|PAR-2026-0031"]);
    assert.deepEqual(r.auswahl[0].werte, r.plaene);
    assert.equal(r.auswahl[0].feld, "plan");
    assert.match(r.message, /einen solchen Plan finde ich für Petra Privattest nicht\. Es gibt .+ Welchen Plan meinen Sie\?$/);
  }
  assert.equal(gefragt.length, vorher, "ohne gewählten Plan läuft kein Zug");
  // Ein einziger Plan anderer Art wird ebenfalls nur angeboten.
  lager.get("privat-kb|KB-2026-0032").weg = true;
  try {
    const einer = await planSprache(CID, { name: "Privattest", planart: "hkp", text: "Was kostet das?" }, d);
    assert.equal(einer.rueckfrage, "plan_wahl", einer.message);
    assert.deepEqual(einer.plaene, ["privat-par|PAR-2026-0031"]);
    assert.match(einer.message, /Meinen Sie den\?$/);
    assert.equal(gefragt.length, vorher);
  } finally {
    lager.get("privat-kb|KB-2026-0032").weg = false;
  }
});

test("Planart im Aufruf: das kurze Wort von plan-rechnen gilt wie der Name des Planers", async () => {
  const kurz = await planSprache(CID, { name: "Privattest", planart: "schiene", text: "Was steht im Plan?" }, d);
  assert.equal(kurz.plan, "privat-kb|KB-2026-0032");
  assert.equal(kurz.planart, "privat-kb");
  const lang = await planSprache(CID, { name: "Privattest", planart: "privat-kb", text: "Was steht im Plan?" }, d);
  assert.equal(lang.plan, kurz.plan);
});

test("Wen meinen Sie: die Namen stehen als punkte und als werte zum Feld name", async () => {
  const plan = S.neu("privat-kb");
  lager.set("privat-kb|KB-2026-0040", { karte: { modul: "privat-kb", nummer: "KB-2026-0040", patient: "Paul Privattest", betrag: S.bewerten("privat-kb", plan).betrag, status: "entwurf", geaendert: "2026-11-18T10:00:00.000Z" }, plan, stand: "2026-11-18T10:00:00.000Z", weg: false });
  try {
    const r = await planSprache(CID, { name: "Privattest", text: "Was kostet das?" }, d);
    assert.equal(r.rueckfrage, "patient", r.message);
    assert.equal(r.auswahl.length, 1);
    assert.equal(r.auswahl[0].feld, "name");
    assert.deepEqual([...r.auswahl[0].punkte].sort(), ["Paul Privattest", "Petra Privattest"]);
    assert.deepEqual(r.auswahl[0].werte, r.auswahl[0].punkte);
  } finally {
    lager.delete("privat-kb|KB-2026-0040");
  }
});
test("Korrekturlauf vom Aufrufer geht in jeden Zug mit; die Antwort trägt pruefung", async () => {
  antworten = () => ({ ok: true, art: "auskunft", antwort: "Geprüft.", schritte: [], pruefung: false });
  const r = await planSprache(CID, { ...par, text: "Plan prüfen", korrektur: true }, d);
  assert.equal(gefragt.at(-1).korrektur, true);
  assert.equal(r.pruefung, true);
  assert.deepEqual(r.offen, stand());
});

test("Fragt das Modell nach einer Angabe, steht die Rückfrage als Kennung an der Antwort", async () => {
  antworten = () => ({ ok: true, art: "rueckfrage", antwort: "An welchem Zahn?", schritte: [], pruefung: false });
  const r = await planSprache(CID, { ...par, text: "Krone raus" }, d);
  assert.equal(r.rueckfrage, "angabe");
  assert.deepEqual(r.auswahl, []);
  assert.match(r.message, /An welchem Zahn\?/);
});

test("Änderung: neue Meldungen des Prüfmoduls werden gemeldet, die Zahl zählt das Programm am neuen Stand", async () => {
  assert.deepEqual(stand(), { fehler: 0, warnungen: 0, hinweise: 0 });
  // Der Arzt lässt zwei Leistungen eintragen, die sich ausschließen: der Planer der Sprache meldet dazu nichts, das Programm schon.
  const hinzu = (nr) => ({ op: "hinzu", ebene: "GOZ", nr, zahn: "16", anzahl: 1 });
  antworten = (b) => (b.nachlauf
    ? { ok: true, art: "auskunft", antwort: "Geprüft.", schritte: [], pruefung: false }
    : { ok: true, art: "aenderung", antwort: "Ich trage die 9130 und die 9100 ein.", schritte: [hinzu("9130"), hinzu("9100")], pruefung: false });
  const r = await planSprache(CID, { ...par, text: "9130 und 9100 an 16 dazu" }, d);
  assert.equal(r.geaendert, true, r.message);
  assert.equal(r.plan, "privat-par|PAR-2026-0031");
  assert.deepEqual(r.offen, { fehler: 1, warnungen: 0, hinweise: 0 });
  assert.deepEqual(r.offen, stand());
  assert.equal(r.neu.length, 1);
  assert.match(r.neu[0], /9100 nicht neben der GOZ 9130/);
  assert.equal(r.behoben, 0);
  assert.match(r.message, /Prüfmodul: 1 offen\. Neu durch die Änderung: Laut der Abrechnungsbestimmung zur GOZ 9100/);
  assert.equal(typeof r.betraege.gesamt, "number");
  assert.equal(r.undo.art, "plan_ki");
  // Der nächste Zug sieht den Ausschluss als Meldung mit den betroffenen Zeilen, und der Korrekturlauf behebt ihn nach der Entscheidung.
  antworten = (b) => (b.nachlauf
    ? { ok: true, art: "auskunft", antwort: "Geprüft.", schritte: [], pruefung: true }
    : { ok: true, art: "aenderung", antwort: "Ich nehme die 9130 heraus.", schritte: [{ op: "weg", id: planKiBlick(b.blick).positionen.find((p) => p.nr === "9130").id }], pruefung: true });
  const weg = await planSprache(CID, { ...par, text: "Die 9130 soll entfallen", korrektur: true }, d);
  assert.equal(weg.geaendert, true, weg.message);
  const erster = gefragt.findLast((b) => !b.nachlauf);
  assert.equal(erster.korrektur, true);
  assert.equal(planKiBlick(erster.blick).hinweise.find((h) => h.art === "ausschluss").ids.length, 2);
  assert.equal(weg.behoben, 1);
  assert.deepEqual(weg.neu, []);
  assert.deepEqual(weg.offen, { fehler: 0, warnungen: 0, hinweise: 0 });
  assert.match(weg.message, /Prüfmodul: die Meldung ist behoben, es zeigt keine Fehler oder Warnungen mehr\./);
});

test("Rückfrage des Programms (Ausschluss, doppelt): Kennung entscheidung, die Frage steht am Ende", async () => {
  antworten = (b) => (b.nachlauf
    ? { ok: true, art: "auskunft", antwort: "Geprüft.", schritte: [], pruefung: true }
    : { ok: true, art: "aenderung", antwort: "Ich korrigiere.", schritte: [{ op: "schalter", name: "faktor", wert: 3 }], pruefung: true, frage: "Hier entscheiden Sie: A und B. Welche Position soll jeweils entfallen, oder soll es so bleiben?" });
  const r = await planSprache(CID, { ...par, text: "Plan prüfen und korrigieren" }, d);
  assert.equal(r.geaendert, true, r.message);
  assert.equal(r.rueckfrage, "entscheidung");
  assert.equal(r.pruefung, true);
  assert.match(r.message, /oder soll es so bleiben\?$/);
  assert.equal(r.message.split("Hier entscheiden Sie").length, 2, "die Frage steht nur einmal im Satz");
});

test("Löschen: Vorschlag mit Änderungskennung; nur die passende Kennung löscht", async () => {
  const z = { ...par, loeschen: true };
  const frage = await planSprache(CID, z, d);
  assert.equal(frage.needsConfirm, true);
  assert.equal(frage.rueckfrage, "loeschen");
  assert.equal(frage.plan, "privat-par|PAR-2026-0031");
  assert.match(frage.aenderungId, /^[0-9a-f-]{8}$/);
  // Eine fremde oder veraltete Kennung löscht nicht, sondern fragt neu.
  const falsch = await planSprache(CID, { ...z, bestaetigt: true, aenderung_id: "00000000" }, d);
  assert.equal(falsch.needsConfirm, true);
  assert.equal(lager.get("privat-par|PAR-2026-0031").weg, false);
  const r = await planSprache(CID, { ...z, bestaetigt: true, aenderung_id: falsch.aenderungId }, d);
  assert.equal(r.geloescht, true);
  assert.equal(r.plan, "privat-par|PAR-2026-0031");
  assert.equal(lager.get("privat-par|PAR-2026-0031").weg, true);
});
