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

const { planSprache, planStattHkp, plaeneFuerAnhang, patientImSatz, _setzen } = await import("../src/hkp/planSprache.js");
const { planWaehlen, amPlanEntscheiden, wahlLesen, istBetragsMerkmal, _benennungLeeren } = await import("../src/mail/planMail.js");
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

test("ohne Patient gefragt: nach 'für welchen Patienten?' gelten Beschreibung und Auftrag von vorher weiter", async () => {
  neu();
  const frage = await planSprache(CID, { text: "Such mir den Implantatplan." }, d);
  assert.equal(frage.rueckfrage, "patient");
  wahl = (plaene) => ({ passend: [IMPL], sicher: true });
  const r = await planSprache(CID, { name: "Herrn Meier", text: "Von Herrn Meier." }, d);
  assert.equal(r.plan, IMPL);
  // die Planwahl sieht die Beschreibung von vorher, die KI-Zeile den Auftrag von vorher
  assert.match(gewaehlt.at(-1).text, /^Such mir den Implantatplan\. \(Auf die Rückfrage, für welchen Patienten, sagte er: „Von Herrn Meier\.“\)$/);
  assert.match(gefragt.at(-1).text, /^Such mir den Implantatplan\. \(Auf die Rückfrage, für welchen Patienten, sagte er: „Von Herrn Meier\.“\)$/);
  // der Satz von vorher gilt genau einmal
  await planSprache(CID, { name: "Herr Meier", text: "Was kostet der Schienenplan?" }, d);
  assert.equal(gewaehlt.at(-1).text, "Was kostet der Schienenplan?");
});

test("ohne Patient gefragt, dann ein Name ohne Plan: der Satz von vorher bleibt für den richtigen Namen", async () => {
  neu();
  await planSprache(CID, { text: "Such mir den Implantatplan." }, d);
  const leer = await planSprache(CID, { name: "Unbekannt", text: "Von Herrn Unbekannt." }, d);
  assert.match(leer.message, /Für Unbekannt finde ich keinen Plan/);
  wahl = () => ({ passend: [IMPL], sicher: true });
  const r = await planSprache(CID, { name: "Meier", text: "Ich meinte Meier." }, d);
  assert.equal(r.plan, IMPL);
  assert.match(gewaehlt.at(-1).text, /^Such mir den Implantatplan\. \(Auf die Rückfrage, für welchen Patienten, sagte er: „Ich meinte Meier\.“\)$/);
});

test("ohne Patient gefragt, ein einziger Plan: der Auftrag von vorher läuft, ohne Planwahl", async () => {
  neu();
  await planSprache(CID, { text: "Was kostet der PAR-Plan?" }, d);
  const r = await planSprache(CID, { name: "Einzel", text: "Frau Einzel." }, d);
  assert.equal(r.plan, "privat-par|PAR-2026-0001");
  assert.equal(gewaehlt.length, 0);
  assert.match(gefragt.at(-1).text, /^Was kostet der PAR-Plan\? \(Auf die Rückfrage, für welchen Patienten, sagte er: „Frau Einzel\.“\)$/);
});

test("Lesen über patient_info ohne Namen: der Satz gilt für den Aufruf mit dem Namen weiter, auch ohne neue Frage", async () => {
  neu();
  assert.equal(await planStattHkp(CID, { frage: "Such mir den Implantatplan." }, d), null);
  wahl = () => ({ passend: [IMPL], sicher: true });
  const r = await planStattHkp(CID, { name: "Meier" }, d);
  assert.equal(r.plan, IMPL);
  assert.equal(gewaehlt.at(-1).text, "Such mir den Implantatplan.");
  assert.equal(gefragt.at(-1).text, "Such mir den Implantatplan.");
});

// Namensvetter nur für diese Fälle, damit "Herr Meier" in den anderen eindeutig bleibt.
const SABINE = "privat-par|PAR-2026-0009";
// Wie routes/hkp.js namePasst: ein genannter Vorname muss stimmen (sonst passt "Sabine Meier" auch auf Thomas Meier).
const dVetter = { namePasst: (g, p) => {
  const w = String(g).toLowerCase().split(/\s+/).filter((x) => x && !["herr", "herrn", "frau"].includes(x));
  if (w.at(-1) !== String(p.lastName).toLowerCase()) return 0;
  return w.length < 2 ? 1 : w[0] === String(p.firstName).toLowerCase() ? 2 : 0;
} };
const mitVetter = async (lauf) => {
  lege("privat-par", "PAR-2026-0009", "Sabine Meier", 4);
  try { await lauf(dVetter); } finally { lager.delete(SABINE); }
};

test("Namensvetter: die Antwort auf 'Wen meinen Sie?' als Name und Hinweis trifft die Person, der Satz von vorher gilt", () => mitVetter(async (d) => {
  neu();
  const frage = await planStattHkp(CID, { name: "Frau Meier", frage: "Was kostet der Plan von Frau Meier?" }, d);
  assert.equal(frage.rueckfrage, "patient");
  assert.match(frage.message, /Thomas Meier und Sabine Meier\. Wen meinen Sie\?$/);
  const r = await planStattHkp(CID, { name: "Sabine Meier", hint: "Sabine Meier", frage: "Sabine Meier." }, d);
  assert.equal(r.plan, SABINE);
  assert.match(gefragt.at(-1).text, /^Was kostet der Plan von Frau Meier\? \(Auf die Rückfrage, für welchen Patienten, sagte er: „Sabine Meier\.“\)$/);
}));

test("Namensvetter: der Vorname reicht, als Hinweis, als Name oder nur im Satz", () => mitVetter(async (d) => {
  for (const antwort of [{ name: "Meier", hint: "Sabine" }, { name: "Sabine" }]) {
    neu();
    await planStattHkp(CID, { name: "Meier", frage: "Fass mir den Plan zusammen." }, d);
    const r = await planStattHkp(CID, antwort, d);
    assert.equal(r?.plan, SABINE, JSON.stringify(antwort));
  }
  neu();
  await planSprache(CID, { name: "Meier", text: "Fass mir den Plan zusammen." }, d);
  const r = await planSprache(CID, { text: "Die Sabine." }, d);
  assert.equal(r.plan, SABINE);
  assert.match(gefragt.at(-1).text, /^Fass mir den Plan zusammen\. \(Auf die Rückfrage, für welchen Patienten, sagte er: „Die Sabine\.“\)$/);
}));

test("Namensvetter: ein anderer Patient mit demselben Vornamen ist keine Antwort auf die Frage", () => mitVetter(async (d) => {
  neu();
  await planSprache(CID, { name: "Meier", text: "Fass mir den Plan zusammen." }, d);
  const r = await planSprache(CID, { name: "Sabine Einzel", text: "Den Plan von Sabine Einzel." }, d);
  assert.notEqual(r.plan, SABINE);
  assert.match(r.message, /^Für Sabine Einzel finde ich keinen Plan\./);
}));

test("Namensvetter beim Anhang: nach 'Wen meinen Sie?' reicht der Vorname", () => mitVetter(async (d) => {
  neu();
  const frage = await plaeneFuerAnhang(CID, { name: "Meier" }, d);
  assert.deepEqual(frage.personen, ["Thomas Meier", "Sabine Meier"]);
  const r = await plaeneFuerAnhang(CID, { name: "Sabine" }, d);
  assert.deepEqual(r.plaene.map((p) => p.kennung), [SABINE]);
}));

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

test("Name fehlt im Aufruf, steht aber im Satz: der Patient aus dem Satz gilt, auch vor dem zuletzt besprochenen Plan", async () => {
  neu();
  const erst = await planSprache(CID, { name: "Erika Einzel", text: "Zeig mir den Plan von Frau Einzel." }, d);
  assert.equal(erst.plan, "privat-par|PAR-2026-0001");
  wahl = () => ({ passend: [IMPL], sicher: true });
  const r = await planSprache(CID, { text: "Zeig mir den Implantatplan von Herrn Meier." }, d);
  assert.equal(r.plan, IMPL);
  assert.equal(gefragt.at(-1).sprache.patient, "Thomas Meier");
  // ohne Patient im Satz bleibt es beim zuletzt besprochenen Plan
  const weiter = await planSprache(CID, { text: "Was kostet er?" }, d);
  assert.equal(weiter.plan, IMPL);
  // über den Lesepfad (hkp-details) genauso
  neu();
  const l = await planStattHkp(CID, { frage: "Was kostet der Implantatplan von Herrn Meier?" }, d);
  assert.equal(l?.plan, IMPL);
  // und ohne Patient im Satz fragt der alte Weg wie bisher (null)
  neu();
  assert.equal(await planStattHkp(CID, { frage: "Was kostet der Implantatplan?" }, d), null);
});

test("Name fehlt im Aufruf: ist 'Welchen Plan meinen Sie?' offen, wählt die Antwort unter den genannten Plänen", async () => {
  neu();
  wahl = () => ({ passend: [IMPL, PAR], sicher: false });
  const frage = await planSprache(CID, { name: "Herr Meier", text: "Zeig mir den Plan." }, d);
  assert.match(frage.message, /Welchen Plan meinen Sie\?$/);
  wahl = () => ({ passend: [PAR], sicher: true });
  const r = await planSprache(CID, { text: "Den von Herrn Meier mit der Parodontitis." }, d);
  assert.equal(r.plan, PAR);
  assert.deepEqual(gewaehlt.at(-1).plaene.map((p) => p.kennung).sort(), [IMPL, PAR].sort());
});

test("Lesepfad: die Antwort der Plan-KI ist als fertig formuliert gemeldet (Clara spricht sie wörtlich)", async () => {
  neu();
  wahl = () => ({ passend: [IMPL], sicher: true });
  const r = await planStattHkp(CID, { name: "Herr Meier", frage: "Was kostet der Implantatplan von Herrn Meier?" }, d);
  assert.equal(r.plan, IMPL);
  assert.equal(r.woertlich, true);
  // auch die Rückfrage "Welchen Plan meinen Sie?" ist fertig formuliert
  neu();
  wahl = () => ({ passend: [IMPL, PAR], sicher: false });
  const frage = await planStattHkp(CID, { name: "Herr Meier", frage: "Zeig mir den Plan." }, d);
  assert.match(frage.message, /Welchen Plan meinen Sie\?$/);
  assert.equal(frage.woertlich, true);
  // ohne Patient bleibt es beim alten Weg (null), und plan-ki selbst meldet nichts Neues
  neu();
  assert.equal(await planStattHkp(CID, { frage: "Such mir den Implantatplan." }, d), null);
  wahl = () => ({ passend: [IMPL], sicher: true });
  assert.equal("woertlich" in (await planSprache(CID, { name: "Herr Meier", text: "Zeig mir den Implantatplan." }, d)), false);
});

test("Antwort auf 'Zu welchem Patienten?' kommt als Hinweis ohne Namen: der Hinweis ist der Name, wenn es zu ihm Pläne gibt", async () => {
  // ohne offene Frage nach dem Patienten bleibt ein Hinweis ohne Namen beim alten Weg
  neu();
  assert.equal(await planStattHkp(CID, { hint: "Herr Meier", frage: "Was kostet der Implantatplan?" }, d), null);
  // die Frage nach dem Patienten ist offen: "Herr Meier." als Hinweis ist der Name, der Satz von vorher gilt
  neu();
  assert.equal(await planStattHkp(CID, { frage: "Was kostet der Implantatplan?" }, d), null);
  wahl = () => ({ passend: [IMPL], sicher: true });
  const r = await planStattHkp(CID, { hint: "Herr Meier", frage: "Was kostet der Implantatplan?" }, d);
  assert.equal(r?.plan, IMPL);
  assert.equal(r.woertlich, true);
  // ein Hinweis, der keinen Patienten mit Plänen nennt, bleibt beim alten Weg, auch bei ähnlichem Klang
  for (const hinweis of ["der erste", "Jahrgang 68", "Herr Maier", "meier"]) {
    neu();
    assert.equal(await planStattHkp(CID, { frage: "Was kostet der Implantatplan?" }, d), null);
    assert.equal(await planStattHkp(CID, { hint: hinweis, frage: "Was kostet der Implantatplan?" }, d), null, hinweis);
  }
});

test("patientImSatz: nur großgeschriebene Wörter hinter dem Satzanfang; Namensvetter; zwei Patienten", () => {
  const alle = ["Thomas Meier", "Thomas Meier", "Karl Kurz", "Erika Einzel", "Anna Müller-Lüdenscheidt"].map((patient) => ({ patient }));
  assert.equal(patientImSatz(alle, "Zeig mir den KV für die Krone von Herrn Meier."), "Thomas Meier");
  assert.equal(patientImSatz(alle, "Was steht in Meiers Implantatplan?"), "Thomas Meier");
  assert.equal(patientImSatz(alle, "Den Plan von Dr. Meier bitte."), "Thomas Meier");
  assert.equal(patientImSatz(alle, "Den Plan von Frau Mueller-Luedenscheidt."), "Anna Müller-Lüdenscheidt");
  assert.equal(patientImSatz(alle, "Den Schienenplan von Herrn Kurz bitte."), "Karl Kurz");
  assert.equal(patientImSatz(alle, "Zeig mir kurz den Schienenplan."), "", "klein geschrieben ist kein Name");
  assert.equal(patientImSatz(alle, "Kurz den Schienenplan bitte."), "", "Satzanfang");
  assert.equal(patientImSatz(alle, "Ja. Kurz den Schienenplan bitte."), "", "Satzanfang nach dem Punkt");
  assert.equal(patientImSatz(alle, "Den Plan, den Frau Einzel für Herrn Meier wollte."), "", "zwei Patienten: Clara fragt");
  assert.equal(patientImSatz(alle, "Zeig mir den Implantatplan."), "");
  const vettern = [...alle, { patient: "Sabine Meier" }];
  assert.equal(patientImSatz(vettern, "Den Plan von Frau Meier."), "Meier", "Namensvetter: der Nachname, dann folgt 'Wen meinen Sie?'");
  assert.equal(patientImSatz(vettern, "Den Plan von Sabine Meier."), "Sabine Meier");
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

test("amPlanEntscheiden: ein Betrag, auf den er den Plan stellen will, beschreibt keinen Plan", () => {
  const w = (merkmal, passend = []) => ({ passend, mehrere: false, sicher: false, versorgung: ["a", "b", "c"], bezug: "beschrieben", merkmal });
  // "Stell ihn auf 1.800 Euro." nach dem Heraussuchen: kein Plan hat den Betrag, gemeint ist der eben besprochene
  assert.deepEqual(amPlanEntscheiden(w(["1.800 Euro"]), 3, 1).passend, [1]);
  assert.equal(amPlanEntscheiden(w(["1.800 Euro"]), 3, 1).sicher, true);
  assert.deepEqual(amPlanEntscheiden(w(["Gesamtsumme 2000"]), 3, 0).passend, [0]);
  assert.deepEqual(amPlanEntscheiden(w(["Faktor 3,5"]), 3, 2).passend, [2]);
  // ohne Faden stehen alle zur Wahl, ohne "finde ich nicht"
  assert.deepEqual(amPlanEntscheiden(w(["1.800 Euro"]), 3, -1).passend, [0, 1, 2]);
  // hat ein Plan diesen Betrag, ist er gemeint ("der für 700 Euro")
  assert.deepEqual(amPlanEntscheiden({ ...w(["700 Euro"], [2]), sicher: true }, 3, 0).passend, [2]);
  // ein anderes Merkmal, das auf keinen Plan passt, bleibt "finde ich nicht"
  assert.deepEqual(amPlanEntscheiden(w(["Brücke"]), 3, 1).passend, []);
  assert.deepEqual(amPlanEntscheiden(w(["Brücke", "1.800 Euro"]), 3, 1).passend, []);
  assert.deepEqual(amPlanEntscheiden(w(["36"]), 3, 1).passend, [], "eine nackte Zahl unter 100 kann ein Zahn sein");
  assert.deepEqual(amPlanEntscheiden(w(["Zahn 36"]), 3, 1).passend, []);
  assert.deepEqual(amPlanEntscheiden(w(["vom 5.12."]), 3, 1).passend, []);
  for (const [m, soll] of [["1.800 Euro", true], ["auf 1800", true], ["2000", true], ["Faktor 3,5", true], ["ca. 1.500 €", true],
    ["36", false], ["3,5", false], ["Implantat", false], ["Krone an 26", false], ["", false]]) {
    assert.equal(istBetragsMerkmal(m), soll, m);
  }
});

test("wahlLesen: die Merkmale kommen mit, wenn das Modell den Satz eingeordnet hat", () => {
  const r = wahlLesen('{"versorgung":["a","b"],"bezug":"beschrieben","merkmal":["1.800 Euro"],"passend":[],"sicher":false}', 2);
  assert.deepEqual(r.merkmal, ["1.800 Euro"]);
  assert.equal("merkmal" in wahlLesen('{"versorgung":["a","b"],"passend":[1],"sicher":true}', 2), false);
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

test("KI-Zeile per Sprache: die Gesamtsumme steht als Tatsache dabei, auch wenn eine Position keinen Preis hat", async () => {
  const KBE = await import("../src/vendor/privat-kb-engine.mjs");
  const plan = KBE.kbEntwurf({ vorlagen: ["knirscher"] }, { patient: { name: "Meier", vorname: "Thomas" } }).ablagePlan;
  const blick = S.blick("privat-kb", plan);
  assert.ok(blick.positionen.some((p) => p.ohnePreis), "die Vorlage hat eine Position ohne Preis");
  const mit = planKiNachricht({ text: "Was kostet der Plan?", blick, sprache: { patient: "Thomas Meier", planart: "Kostenvoranschlag Schiene" } });
  assert.match(mit, /Die Gesamtsumme hat das Programm gerechnet: 145,38 Euro\. Sie gilt auch, wenn eine Position noch keinen Preis hat/);
  // ein leerer Plan hat keine Summe: dann steht auch kein Betrag da
  const leer = planKiNachricht({ text: "Was kostet der Plan?", blick: S.blick("privat-kb", S.neu("privat-kb")), sprache: { patient: "Thomas Meier" } });
  assert.doesNotMatch(leer, /Die Gesamtsumme hat das Programm gerechnet/);
});
