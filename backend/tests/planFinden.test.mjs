// Pläne finden, lesen und der Faden (Michael 08.12.2026: "such mir den Privatplan Zahnersatz von Herrn XY, fass ihn
// zusammen ... egal wo ich ansetze, soll der Kontext erkannt werden"). PlanR ist ein lokaler Nachbau, die Planwahl und
// das Modell der KI-Zeile sind feste Antworten; gerechnet wird mit der echten Sprach-Engine.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const CID = "zzz-mas2-finden";
process.env.PLANR_HKP_KEY = "k";

const S = await import("../src/vendor/plan-ki-engine.mjs");
const lager = new Map();
function lege(modul, nummer, patient, tag) {
  const stand = `2026-12-0${tag}T10:00:00.000Z`;
  const e = { karte: { modul, nummer, patient, betrag: 0, status: "entwurf", geaendert: stand }, plan: S.neu(modul), stand };
  e.karte.betrag = S.bewerten(modul, e.plan).betrag;
  lager.set(`${modul}|${nummer}`, e);
}
const PAR = "privat-par|PAR-2026-0007", IMPL = "privat-impl|IMPL-2026-0011", KB = "privat-kb|KB-2026-0003";
lege("privat-par", "PAR-2026-0007", "Thomas Meier", 5);
lege("privat-impl", "IMPL-2026-0011", "Thomas Meier", 3);
lege("privat-kb", "KB-2026-0003", "Thomas Meier", 1);
lege("privat-par", "PAR-2026-0001", "Erika Einzel", 2);

const planr = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://planr");
  let roh = "";
  for await (const c of req) roh += c;
  const senden = (status, d) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.headers["x-planr-key"] !== "k" || u.searchParams.get("clientId") !== CID) return senden(401, { ok: false });
  if (u.pathname === "/api/intern/plaene") return senden(200, { ok: true, plaene: [...lager.values()].map((e) => ({ ...e.karte, inhalt: true })) });
  if (u.pathname === "/api/intern/plan" && req.method === "GET") {
    const e = lager.get(`${u.searchParams.get("modul")}|${u.searchParams.get("nummer")}`);
    return e ? senden(200, { ok: true, karte: e.karte, plan: e.plan, stand: e.stand, einst: null }) : senden(404, { ok: false });
  }
  const b = JSON.parse(roh || "{}");
  const e = lager.get(`${b.modul}|${b.nummer}`);
  if (!e) return senden(404, { ok: false });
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

const { planSprache, planStattHkp, _setzen } = await import("../src/hkp/planSprache.js");
const { planWaehlen, amPlanEntscheiden, wahlLesen, _benennungLeeren } = await import("../src/mail/planMail.js");
const { planKiNachricht } = await import("../src/hkp/planKi.js");

// --- feste Antworten ---
const gefragt = [];
/** Modell der KI-Zeile: bei "Faktor auf x,y" den Regler stellen (eine Änderung), sonst eine Auskunft. */
const zug = async (b) => {
  gefragt.push(b);
  if (b.nachlauf) return { ok: true, antwort: "Geprüft.", schritte: [], pruefung: true };
  const f = /Faktor auf (\d),(\d)/.exec(b.text);
  if (f) return { ok: true, antwort: `Ich stelle den Faktor auf ${f[1]},${f[2]}.`, schritte: [{ op: "schalter", name: "faktor", wert: Number(`${f[1]}.${f[2]}`) }], pruefung: false };
  return { ok: true, antwort: `Auskunft zum ${b.sprache?.planart || "Plan"}.`, schritte: [], pruefung: false };
};
const gewaehlt = [];
let wahl = () => null;
/** Planwahl: merkt sich, was sie bekam; die Antwort legt jeder Test fest (Kennungen statt Nummern). */
const waehlen = async (text, plaene, opts) => {
  gewaehlt.push({ text, plaene, opts });
  const w = wahl(plaene);
  if (!w) return null;
  return {
    passend: w.passend.map((k) => plaene.findIndex((p) => p.kennung === k)).filter((n) => n >= 0),
    sicher: !!w.sicher, mehrere: false,
    versorgung: plaene.map((p) => ({ [PAR]: "Parodontitisbehandlung", [IMPL]: "Implantat an 36", [KB]: "Knirscherschiene" })[p.kennung] || ""),
  };
};
const namePasst = (g, p) => (String(g).toLowerCase().includes(String(p.lastName).toLowerCase()) ? 1 : 0);
const d = { namePasst };
const neu = () => { _setzen({ zug, waehlen }); _benennungLeeren(); gefragt.length = 0; gewaehlt.length = 0; };
const stand = (k) => lager.get(k).stand;

test("Plan nach Beschreibung: die Planwahl liest die Inhalte, der sichere Treffer wird genommen", async () => {
  neu();
  wahl = () => ({ passend: [IMPL], sicher: true });
  const r = await planSprache(CID, { name: "Herr Meier", text: "Such mir den Implantatplan von Herrn Meier." }, d);
  assert.equal(r.plan, IMPL);
  assert.equal(r.message, "Auskunft zum Kostenvoranschlag Implantologie.");
  const w = gewaehlt.at(-1);
  assert.equal(w.opts.zweck, "plan");
  assert.equal(w.text, "Such mir den Implantatplan von Herrn Meier.");
  assert.deepEqual(w.plaene.map((p) => p.kennung).sort(), [IMPL, KB, PAR].sort());
  assert.ok(w.plaene.every((p) => typeof p.inhalt === "string" && p.planart));
  assert.match(w.plaene.find((p) => p.kennung === PAR).inhalt, /Positionen:/);
  // die KI-Zeile weiß, dass der Satz per Sprache kommt und der Plan schon herausgesucht ist
  assert.deepEqual(gefragt.at(-1).sprache, { patient: "Thomas Meier", planart: "Kostenvoranschlag Implantologie" });
});

test("Faden: der eben besprochene Plan geht als 'zuletzt' in die nächste Wahl, auch wenn der Name mitkommt", async () => {
  neu();
  wahl = () => ({ passend: [IMPL], sicher: true });
  await planSprache(CID, { name: "Herr Meier", text: "Such mir den Implantatplan." }, d);
  await planSprache(CID, { name: "Herr Meier", text: "Was sind die wichtigsten Punkte?" }, d);
  const w = gewaehlt.at(-1);
  assert.equal(w.plaene[w.opts.zuletzt]?.kennung, IMPL);
  assert.deepEqual(w.opts.genannt, []);
});

test("ohne Namen bleibt es ohne Planwahl beim eben besprochenen Plan", async () => {
  neu();
  wahl = () => ({ passend: [KB], sicher: true });
  await planSprache(CID, { name: "Meier", text: "Was kostet der Schienenplan?" }, d);
  const vorher = gewaehlt.length;
  const r = await planSprache(CID, { text: "Und was ist da alles drin?" }, d);
  assert.equal(r.plan, KB);
  assert.equal(gewaehlt.length, vorher);
});

test("nicht eindeutig: Rückfrage nur mit den passenden Plänen, am Inhalt benannt", async () => {
  neu();
  wahl = () => ({ passend: [PAR, IMPL], sicher: false });
  const r = await planSprache(CID, { name: "Herr Meier", text: "Was kostet der Plan vom Dezember?" }, d);
  assert.equal(r.rueckfrage, "plan_wahl");
  assert.deepEqual(r.plaene, [PAR, IMPL]);
  assert.match(r.message, /Parodontitisbehandlung/);
  assert.match(r.message, /Implantat an 36/);
  assert.doesNotMatch(r.message, /Knirscherschiene/);
  assert.match(r.message, /Welchen Plan meinen Sie\?$/);
  assert.equal(gefragt.length, 0);
});

test("Antwort auf die Rückfrage: gewählt wird unter den genannten Plänen, der Auftrag von vorher gilt weiter", async () => {
  neu();
  wahl = () => ({ passend: [PAR, IMPL], sicher: false });
  await planSprache(CID, { name: "Herr Meier", text: "Was kostet der Plan vom Dezember?" }, d);
  wahl = () => ({ passend: [IMPL], sicher: true });
  const r = await planSprache(CID, { text: "der zweite" }, d);
  assert.equal(r.plan, IMPL);
  const w = gewaehlt.at(-1);
  assert.deepEqual(w.plaene.map((p) => p.kennung), [PAR, IMPL]);
  assert.deepEqual(w.opts.genannt, [0, 1]);
  assert.match(gefragt.at(-1).text, /^Was kostet der Plan vom Dezember\? \(Auf die Rückfrage, welcher Plan gemeint ist, sagte er: „der zweite“\)$/);
  // die Frage ist beantwortet: der nächste Satz ohne Namen gilt wieder dem besprochenen Plan
  const n = gewaehlt.length;
  await planSprache(CID, { text: "Und die Laufzeit?" }, d);
  assert.equal(gewaehlt.length, n);
});

test("die Beschreibung passt auf keinen Plan: ehrlich, mit dem, was es gibt", async () => {
  neu();
  wahl = () => ({ passend: [], sicher: false });
  const r = await planSprache(CID, { name: "Herr Meier", text: "Such mir den Plan mit dem Sinuslift." }, d);
  assert.match(r.message, /^Einen solchen Plan finde ich für Thomas Meier nicht\. Es gibt /);
  assert.match(r.message, /Knirscherschiene/);
});

test("Planwahl nicht erreichbar: Rückfrage mit allen Plänen, nichts geraten", async () => {
  neu();
  wahl = () => null;
  const r = await planSprache(CID, { name: "Herr Meier", text: "Was kostet der Implantatplan?" }, d);
  assert.equal(r.rueckfrage, "plan_wahl");
  assert.equal(r.plaene.length, 3);
  assert.equal(gefragt.length, 0);
});

test("ein einziger Plan des Patienten: keine Planwahl nötig", async () => {
  neu();
  const r = await planSprache(CID, { name: "Frau Einzel", text: "Was steht im Plan?" }, d);
  assert.equal(r.plan, "privat-par|PAR-2026-0001");
  assert.equal(gewaehlt.length, 0);
});

test("Lesen über patient_info: Privatpläne werden gefunden; ohne Frage gibt es die Zusammenfassung", async () => {
  neu();
  wahl = () => ({ passend: [PAR], sicher: true });
  const r = await planStattHkp(CID, { name: "Herr Meier" }, d);
  assert.equal(r.plan, PAR);
  assert.equal(gewaehlt.at(-1).text, "", "nur der Name: die Standardaufgabe ist keine Beschreibung des Plans");
  assert.match(gefragt.at(-1).text, /^Fass den Plan kurz zusammen/);
  const f = await planStattHkp(CID, { name: "Herr Meier", frage: "Was kostet der Parodontitisplan?" }, d);
  assert.equal(f.plan, PAR);
  assert.equal(gewaehlt.at(-1).text, "Was kostet der Parodontitisplan?");
  assert.equal(gefragt.at(-1).text, "Was kostet der Parodontitisplan?");
});

test("Lesen über patient_info: ohne Namen, mit Hinweis ohne offene Frage oder ohne Plan des Patienten gilt der alte Weg", async () => {
  neu();
  assert.equal(await planStattHkp(CID, {}, d), null);
  assert.equal(await planStattHkp(CID, { name: "Herr Meier", hint: "der erste" }, d), null);
  assert.equal(await planStattHkp(CID, { name: "Herr Niemand", frage: "Was kostet der Plan?" }, d), null);
});

test("Lesen ändert nichts: ein Änderungswunsch kommt als Tatsache zurück (aenderung), der Plan bleibt", async () => {
  neu();
  wahl = () => ({ passend: [PAR], sicher: true });
  const vorher = stand(PAR);
  const r = await planStattHkp(CID, { name: "Herr Meier", frage: "Stell beim Parodontitisplan den Faktor auf 3,5." }, d);
  assert.equal(r.aenderung, true);
  assert.equal(r.plan, PAR);
  assert.equal(r.auftrag, undefined);
  assert.match(r.message, /Geändert habe ich nichts/);
  assert.equal(stand(PAR), vorher);
  // derselbe Satz über das Schreib-Werkzeug (plan_ki) ändert, mit der Kennung aus der Antwort
  const s = await planSprache(CID, { name: "Herr Meier", plan: r.plan, text: "Stell beim Parodontitisplan den Faktor auf 3,5." }, d);
  assert.equal(s.geaendert, true, s.message);
  assert.notEqual(stand(PAR), vorher);
});

test("Lesen: Antwort auf die Plan-Rückfrage als Hinweis; war der Auftrag eine Änderung, kommt er als auftrag mit", async () => {
  neu();
  wahl = () => ({ passend: [PAR, IMPL], sicher: false });
  const f = await planStattHkp(CID, { name: "Herr Meier", frage: "Stell den Faktor auf 2,8." }, d);
  assert.equal(f.rueckfrage, "plan_wahl");
  wahl = () => ({ passend: [PAR], sicher: true });
  const vorher = stand(PAR);
  const r = await planStattHkp(CID, { name: "Herr Meier", hint: "der erste" }, d);
  assert.equal(r.plan, PAR);
  assert.equal(r.aenderung, true);
  assert.equal(r.auftrag, "Stell den Faktor auf 2,8.");
  assert.equal(stand(PAR), vorher);
});

test("Verlauf gilt nur für denselben Stand des Plans", async () => {
  neu();
  wahl = () => ({ passend: [KB], sicher: true });
  await planSprache(CID, { name: "Meier", text: "Was kostet der Schienenplan?" }, d);
  await planSprache(CID, { text: "Und was ist drin?" }, d);
  assert.ok(gefragt.at(-1).verlauf.some((v) => v.text === "Was kostet der Schienenplan?"));
  // der Plan wird an anderer Stelle geändert (PlanR offen, anderer Arbeitsplatz)
  lager.get(KB).stand = "2026-12-08T09:00:00.000Z";
  await planSprache(CID, { text: "Und jetzt?" }, d);
  assert.deepEqual(gefragt.at(-1).verlauf, []);
});

// --- die Entscheidung aus der Einordnung des Modells (mail/planMail.js) ---
const basis = (bezug, passend = [], sicher = false) => ({ bezug, passend, sicher, mehrere: false, versorgung: ["a", "b", "c"] });

test("amPlanEntscheiden: ohne Beschreibung entscheidet das Programm, nicht das Modell", () => {
  assert.deepEqual(amPlanEntscheiden(basis("keiner"), 3, 1).passend, [1]);
  assert.equal(amPlanEntscheiden(basis("keiner"), 3, 1).sicher, true);
  // ohne Faden stehen alle zur Wahl
  assert.deepEqual(amPlanEntscheiden(basis("keiner"), 3, -1), { ...basis("keiner"), passend: [0, 1, 2], sicher: false });
  // er fragt nach den Plänen: alle nennen, auch wenn eben einer besprochen wurde
  assert.deepEqual(amPlanEntscheiden(basis("alle"), 3, 1).passend, [0, 1, 2]);
  assert.equal(amPlanEntscheiden(basis("alle"), 3, 1).sicher, false);
});

test("amPlanEntscheiden: beschrieben", () => {
  // sicher ein anderer als der eben besprochene: der gilt
  assert.deepEqual(amPlanEntscheiden(basis("beschrieben", [2], true), 3, 0).passend, [2]);
  // nicht eindeutig, der eben besprochene passt dazu: er ist gemeint
  const t = amPlanEntscheiden(basis("beschrieben", [0, 1], false), 3, 1);
  assert.deepEqual([t.passend, t.sicher], [[1], true]);
  // nicht eindeutig, der eben besprochene passt nicht: nachfragen unter den passenden
  const n = amPlanEntscheiden(basis("beschrieben", [0, 2], false), 3, 1);
  assert.deepEqual([n.passend, n.sicher], [[0, 2], false]);
  // nichts passt: leer bleibt leer ("einen solchen Plan finde ich nicht")
  assert.deepEqual(amPlanEntscheiden(basis("beschrieben", [], false), 3, 1).passend, []);
  // mehrere Pläne zugleich gibt es bei der Arbeit an einem Plan nicht
  const m = amPlanEntscheiden({ ...basis("beschrieben", [0, 1], true), mehrere: true }, 3, -1);
  assert.deepEqual([m.mehrere, m.sicher], [false, false]);
});

const drei = [
  { kennung: "a", planart: "Kostenvoranschlag Implantologie", geaendert: "2026-12-05T10:00:00Z", betrag: 1500, inhalt: "Positionen: 9010 Implantat (Zahn 36)" },
  { kennung: "b", planart: "Kostenvoranschlag Zahnersatz", geaendert: "2026-12-03T10:00:00Z", betrag: 700, inhalt: "Positionen: 2210 Vollkrone (Zahn 26)" },
  { kennung: "c", planart: "Kostenvoranschlag Schiene", geaendert: "2026-12-01T10:00:00Z", betrag: 145, inhalt: "Positionen: 7010 Aufbissbehelf" },
];
const modell = (antwort, merk = []) => async (nachrichten) => { merk.push(nachrichten); return { ok: true, text: JSON.stringify(antwort) }; };

test("planWaehlen (Arbeit am Plan): das Modell ordnet den Satz ein, der Faden kommt vom Programm", async () => {
  const merk = [];
  const keiner = { versorgung: ["Implantat", "Krone", "Schiene"], bezug: "keiner", merkmal: [], passend: [], sicher: false };
  const w = await planWaehlen("Was sind die wichtigsten Punkte?", drei, { chatFn: modell(keiner, merk), zuletzt: 1, zweck: "plan" });
  assert.deepEqual([w.passend, w.sicher, w.mehrere], [[1], true, false]);
  assert.deepEqual(w.versorgung, ["Implantat", "Krone", "Schiene"]);
  assert.match(merk[0][0].content, /"bezug"/);
  assert.match(merk[0][0].content, /"merkmal"/);
  assert.doesNotMatch(merk[0][0].content, /per E-Mail schicken/);
  assert.match(merk[0][1].content, /Der Arzt sagt: "Was sind die wichtigsten Punkte\?"\nZuletzt besprochen: Plan 2\./);
  // Claras Frage "Welchen Plan meinen Sie?" ist offen: dann gilt der Faden nicht von selbst
  const o = await planWaehlen("Mach ihn teurer", drei, { chatFn: modell(keiner), zuletzt: 1, genannt: [0, 1], zweck: "plan" });
  assert.deepEqual([o.passend, o.sicher], [[0, 1, 2], false]);
  // "Welche Pläne hat er?": alle nennen
  const a = await planWaehlen("Welche Pläne hat er?", drei, { chatFn: modell({ ...keiner, bezug: "alle" }), zuletzt: 1, zweck: "plan" });
  assert.deepEqual([a.passend, a.sicher], [[0, 1, 2], false]);
  // beschrieben und eindeutig ein anderer als der eben besprochene
  const b = await planWaehlen("der andere, der mit der Krone", drei, {
    chatFn: modell({ ...keiner, bezug: "beschrieben", merkmal: ["ein anderer", "Krone"], passend: [2], sicher: true }), zuletzt: 2, zweck: "plan" });
  assert.deepEqual([b.passend, b.sicher], [[1], true]);
});

test("planWaehlen (Plan per Mail) bleibt, wie es war: kein bezug im Auftrag, mehrere möglich", async () => {
  const merk = [];
  const w = await planWaehlen("alle drei", drei, { chatFn: modell({ versorgung: ["x", "y", "z"], passend: [1, 2, 3], mehrere: true, sicher: true }, merk) });
  assert.deepEqual([w.passend, w.mehrere, w.sicher], [[0, 1, 2], true, true]);
  assert.doesNotMatch(merk[0][0].content, /"bezug"/);
  assert.match(merk[0][0].content, /per E-Mail schicken/);
});

test("wahlLesen: bezug nur mit bekanntem Wert", () => {
  assert.equal(wahlLesen('{"versorgung":["a"],"bezug":"keiner","passend":[],"sicher":false}', 1).bezug, "keiner");
  assert.equal(wahlLesen('{"versorgung":["a"],"bezug":"vielleicht","passend":[1],"sicher":true}', 1).bezug, undefined);
  assert.equal(wahlLesen('{"versorgung":["a"],"passend":[1],"sicher":true}', 1).bezug, undefined);
});

test("KI-Zeile per Sprache: der Hinweis steht vorn; ohne Sprache fehlt er", () => {
  const blick = S.blick("privat-kb", S.neu("privat-kb"));
  const mit = planKiNachricht({ text: "Such mir den Schienenplan von Herrn Meier", blick, sprache: { patient: "Thomas Meier", planart: "Kostenvoranschlag Schiene" } });
  assert.match(mit, /^PER SPRACHE: Der Zahnarzt spricht mit Clara und sieht den Plan nicht\. PLAN ist der Plan „Kostenvoranschlag Schiene“ von Thomas Meier;/);
  assert.match(mit, /kurzen Zusammenfassung/);
  assert.doesNotMatch(planKiNachricht({ text: "Was kostet das?", blick }), /PER SPRACHE/);
});
