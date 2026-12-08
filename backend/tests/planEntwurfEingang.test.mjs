// Live 08.12.2026 (Bronckhorst, Implantologie per Sprache): Clara legt den Kostenvoranschlag als Entwurf an, eine Minute
// später "mach das auf ungefähr 2000 Euro" und "zeig mir den Plan nochmal" – beides fand keinen Plan, weil der Entwurf
// noch nicht von PlanR abgeholt war. Jetzt gilt der offene Entwurf in MAS (planrEntwuerfe) als Plan: finden über Name,
// Kennung oder "den eben", ändern auf dem Entwurf, Wunschpreis über den Regler des Planers ohne Modell.
// PlanR ist ein lokaler Nachbau ohne Pläne, das Entwurfslager liegt im Speicher, gerechnet wird mit den echten Engines.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const CID = "zzz-mas2-entwurf-eingang";
process.env.PLANR_HKP_KEY = "k";

const I = await import("../src/vendor/impl-engine.mjs");
const planrPlaene = [];
const planr = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(new URL(req.url, "http://planr").pathname === "/api/intern/plaene" ? { ok: true, plaene: planrPlaene } : { ok: false }));
});
await new Promise((r) => planr.listen(0, "127.0.0.1", r));
process.env.PLANR_URL = `http://127.0.0.1:${planr.address().port}`;
test.after(() => planr.close());

const { planSprache, planMerken, entwurfKennung, betragVon, _setzen } = await import("../src/hkp/planSprache.js");

test("Wunschpreis als Zahl oder gesprochener Betrag", () => {
  assert.equal(betragVon(2000), 2000);
  assert.equal(betragVon("2.000"), 2000);
  assert.equal(betragVon("ungefähr 2000 Euro"), 2000);
  assert.equal(betragVon("1.850,50 €"), 1850.5);
  assert.equal(betragVon("1850.5"), 1850.5);
  assert.ok(Number.isNaN(betragVon("teurer")));
});

// Entwurfslager wie planrEntwuerfe.js: offen, bis PlanR abholt; ändern nur offen und auf dem Stand der Änderung.
const lager = new Map();
let n = 0;
function ablegen(modul, patient, plan, betrag) {
  const id = `e${++n}`;
  lager.set(id, { id, modul, status: "offen", patient: { id: "p1", vorname: "Mario", name: patient }, anzeige: `Mario ${patient}`, betrag, planJson: JSON.stringify(plan), erstellt: `2026-12-08T15:15:${String(n).padStart(2, "0")}.000Z` });
  return id;
}
const d = {
  namePasst: (g, p) => (String(g).toLowerCase().includes(String(p.lastName).toLowerCase()) ? 1 : 0),
  entwuerfeOffen: async () => [...lager.values()].filter((e) => e.status === "offen"),
  entwurfLesen: async (_, id) => lager.get(id) || null,
  entwurfAendern: async (_, id, { planJson, betrag, basis }) => {
    const e = lager.get(id);
    if (!e) return { ok: false, grund: "fehlt" };
    if (e.status !== "offen") return { ok: false, grund: e.status, nummer: e.nummer || "" };
    if (basis && String(e.geaendert || e.erstellt) !== String(basis)) return { ok: false, grund: "veraltet" };
    Object.assign(e, { planJson, betrag, geaendert: new Date(Date.parse(e.geaendert || e.erstellt) + 1000).toISOString() });
    return { ok: true, stand: e.geaendert };
  },
  entwurfVerwerfen: async (_, id) => { const e = lager.get(id); if (e?.status !== "offen") return { ok: false, grund: e?.status }; e.status = "verworfen"; return { ok: true }; },
};
const gefragt = [];
_setzen({ zug: async (b) => { gefragt.push(b); return { ok: true, antwort: `Der Plan hat ${b.blick.positionen.length} Positionen.`, schritte: [], pruefung: false }; } });

const roh = I.implEntwurf("sofortige Implantation an 37", { 37: "x" }, { patient: { name: "Bronckhorst", vorname: "Mario", geburtsdatum: "1978-12-29" } });
const id = ablegen("privat-impl", "Bronckhorst", roh.ablagePlan, roh.zusammenfassung.summe);
const kenn = entwurfKennung("privat-impl", id);

test("Name genannt: der offene Entwurf wird gefunden statt 'finde ich keinen Plan'", async () => {
  const r = await planSprache(CID, { name: "Mario Bronckhorst", planart: "privat-impl", text: "Zeig mir den Plan nochmal." }, d);
  assert.doesNotMatch(r.message, /finde ich keinen Plan/);
  assert.match(r.message, /Positionen/);
  assert.equal(r.plan, kenn);
});

test("ohne Namen: der eben angelegte Entwurf ist gemeint", async () => {
  planMerken(CID, kenn);
  const r = await planSprache(CID, { text: "Jetzt zeig mir die Schieberegler nochmal." }, d);
  assert.equal(r.plan, kenn);
  assert.doesNotMatch(r.message, /Um welchen Plan geht es/);
});

test("Wunschpreis im Rahmen: Regler gestellt, Entwurf in MAS geändert, ohne Modell", async () => {
  const vorher = gefragt.length;
  const r = await planSprache(CID, { plan: kenn, zielbetrag: 1600 }, d);
  assert.equal(r.geaendert, true, r.message);
  assert.equal(gefragt.length, vorher, "kein Modell-Aufruf für den Wunschpreis");
  assert.match(r.message, /Zielbetrag 1\.600,00/);
  assert.ok(Math.abs(lager.get(id).betrag - 1600) < 60, `Betrag ${lager.get(id).betrag}`);
  assert.equal(JSON.parse(lager.get(id).planJson).regler.gozFaktor > 0, true);
});

test("Wunschpreis über dem Möglichen: ehrlich, was geht, nichts verstellt", async () => {
  const vorher = lager.get(id).planJson;
  const r = await planSprache(CID, { plan: kenn, zielbetrag: "ungefähr 20000 Euro" }, d);
  assert.notEqual(r.geaendert, true);
  assert.match(r.message, /möglich/);
  assert.equal(lager.get(id).planJson, vorher);
});

test("PlanR hat den Entwurf inzwischen abgeholt: Clara sagt es, ändert nichts", async () => {
  lager.get(id).status = "abgeholt"; lager.get(id).nummer = "IMPL-2026-0009";
  try {
    planMerken(CID, kenn);
    const r = await planSprache(CID, { name: "Bronckhorst", text: "Mach das teurer." }, d);
    assert.doesNotMatch(r.message, /Erledigt/);
  } finally { lager.get(id).status = "offen"; }
});

test("verwerfen per Sprache: mit Rückfrage, dann verworfen", async () => {
  const id2 = ablegen("privat-impl", "Zweitfall", roh.ablagePlan, roh.zusammenfassung.summe);
  const k2 = entwurfKennung("privat-impl", id2);
  const f = await planSprache(CID, { plan: k2, loeschen: true }, d);
  assert.equal(f.rueckfrage, "loeschen");
  const r = await planSprache(CID, { plan: k2, loeschen: true, bestaetigt: true, aenderung_id: f.aenderungId }, d);
  assert.equal(r.geloescht, true, r.message);
  assert.equal(lager.get(id2).status, "verworfen");
});

test("Wunschpreis an der Vorschau vor dem Anlegen: gestellt, oder ehrlich nicht möglich", async () => {
  const { zielbetragStellen } = await import("../src/hkp/planSprache.js");
  const ok = await zielbetragStellen("privat-impl", roh.ablagePlan, "1.700 Euro");
  assert.equal(ok.geaendert, true, ok.text);
  assert.ok(Math.abs(ok.betrag - 1700) < 60);
  const nein = await zielbetragStellen("privat-impl", roh.ablagePlan, 2000);
  assert.equal(nein.geaendert, false);
  assert.match(nein.text, /möglich/);
  assert.equal(nein.plan, roh.ablagePlan);
});

test("Plan per Mail: gibt es nur den Entwurf im Eingang, sagt Clara das, statt nach dem Patienten zu fragen", async () => {
  const { plaeneFuerAnhang } = await import("../src/hkp/planSprache.js");
  planMerken(CID, kenn);
  const ohneNamen = await plaeneFuerAnhang(CID, {}, d);
  assert.equal(ohneNamen.grund, "nur_entwurf");
  assert.match(ohneNamen.frage, /Kostenvoranschlag Implantologie für Mario Bronckhorst ist noch ein Entwurf im Eingang von PlanR/);
  const mitNamen = await plaeneFuerAnhang(CID, { name: "Bronckhorst" }, d);
  assert.equal(mitNamen.grund, "nur_entwurf");
});

test("Plan per Mail: der eben besprochene Plan wird mitgegeben, der Entwurf ohne PDF bleibt draußen", async () => {
  const { plaeneFuerAnhang } = await import("../src/hkp/planSprache.js");
  planrPlaene.push(
    { modul: "privat-impl", nummer: "IMPL-2026-0007", patient: "Mario Bronckhorst", betrag: 1500, status: "entwurf", geaendert: "2026-12-01T10:00:00.000Z", inhalt: false },
    { modul: "privat-kb", nummer: "KB-2026-0003", patient: "Mario Bronckhorst", betrag: 380, status: "entwurf", geaendert: "2026-11-20T10:00:00.000Z", inhalt: false },
  );
  try {
    planMerken(CID, "privat-kb|KB-2026-0003");
    const r = await plaeneFuerAnhang(CID, {}, d);
    assert.deepEqual(r.plaene.map((p) => p.kennung), ["privat-impl|IMPL-2026-0007", "privat-kb|KB-2026-0003"]);
    assert.equal(r.zuletzt, "privat-kb|KB-2026-0003");
    assert.equal(r.entwurfOffen, true);
    planMerken(CID, kenn);
    const e = await plaeneFuerAnhang(CID, { name: "Bronckhorst" }, d);
    assert.equal(e.zuletzt, "", "ein Entwurf ohne PDF ist nie der Plan für die Mail");
    assert.equal(e.plaene.length, 2);
  } finally { planrPlaene.length = 0; }
});

test("privater Zahnersatz bleibt auf seinem eigenen Weg (frischer Entwurf, neu rechnen)", async () => {
  ablegen("privat-kv", "Zahnersatzfall", { x: 1 }, 900);
  const r = await planSprache(CID, { name: "Zahnersatzfall", text: "Mach das mit Zirkon." }, d);
  assert.match(r.message, /finde ich keinen Plan/);
});
