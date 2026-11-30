// Regelversorgung, zweite Runde (Dr. Petsas 30.11.2026): Teilplanung. Bestellt die Praxis nur eine Brücke und bleiben
// andere Lücken desselben Kiefers ohne Ersatz, führt der Plan diese Zähne in `unversorgt`, Zeile R des HKP (`zeileR`)
// zeigt die Regelversorgung des ganzen Kiefers, gerechnet und in Zeile TP eingetragen wird nur der geplante Teil.
// Der MAS behält die neuen Planfelder beim Ablegen und beim Speichern aus dem Planer, sagt die Teilplanung an und
// reicht die Rückfrage zu einem Zahn durch, den der Befund nicht nennt.
// PlanR ist ein lokaler Nachbau; die HKPs landen in der Test-Praxis und werden wieder gelöscht.
import "dotenv/config";
process.env.MAS_HKP_MUND ??= "0";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";

const CID = "zzz-mas2-regelrunde2";
process.env.PLANR_HKP_KEY = "k";
process.env.MAS_HKP_AUSFUEHRUNG_FRAGE = "0";

const ZAEHNE = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28",
  "48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
const leer = () => Object.fromEntries(ZAEHNE.map((z) => [z, ""]));
// Zwei erfundene Patienten: zwei Lücken im Unterkiefer (46 und 36); ein Befund, der Zahn 46 gar nicht nennt.
const LUECKEN = { id: "4721", vorname: "Tilda", name: "Teilplantest", geburtsdatum: "1964-05-11", zaehne: { ...leer(), 46: "f", 36: "f" } };
const OHNE46 = { id: "4722", vorname: "Udo", name: "Unbekannttest", geburtsdatum: "1957-09-02", zaehne: Object.fromEntries(Object.entries(leer()).filter(([z]) => z !== "46")) };

const planr = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://planr");
  for await (const teil of req) void teil;
  const senden = (status, d) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.headers["x-planr-key"] !== "k" || u.searchParams.get("clientId") !== CID) return senden(401, { ok: false });
  if (u.pathname === "/api/intern/pvs/patienten") {
    return senden(200, { ok: true, patienten: [LUECKEN, OHNE46].map(({ zaehne, ...p }) => p) });
  }
  if (u.pathname === "/api/intern/befund/vorgang") return senden(200, { ok: true, vorgang: {} });
  if (u.pathname === "/api/intern/pvs/befund") {
    const wer = /4722|Unbekannttest/.test(decodeURIComponent(u.search)) ? OHNE46 : LUECKEN;
    return senden(200, { ok: true, pvs: "Dampsoft", patient: wer.id, datum: "2026-10-12", zaehne: wer.zaehne, offen: {} });
  }
  return senden(404, { ok: false });
});
await new Promise((r) => planr.listen(0, "127.0.0.1", r));
process.env.PLANR_URL = `http://127.0.0.1:${planr.address().port}`;

const { _setBillingLaden } = await import("../src/hkp/planrClara.js");
_setBillingLaden(async () => ({ subscriptions: { planr: { enabled: true, sprachsteuerung: true } } }));
const { default: router, teilplanungSatz } = await import("../src/routes/hkp.js");
const { rueckfrageMerken } = await import("../src/hkp/mitdenken.js");
const { hkpLesen, hkpLoeschenFuerTest } = await import("../src/hkp/store.js");
const E = await import("../src/vendor/hkp-engine.mjs");

const app = express();
app.use(express.json());
app.use(router);
const mas = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const basis = `http://127.0.0.1:${mas.address().port}`;
const hkps = [];

async function rufe(pfad, body) {
  const r = await fetch(`${basis}${pfad}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Client-Id": CID }, body: JSON.stringify({ name: "Tilda Teilplantest", ...body }),
  });
  const d = await r.json();
  if (d.hkpId) hkps.push(d.hkpId);
  return d;
}
async function planer(methode, pfad, body) {
  const r = await fetch(`${basis}${pfad}?clientId=${CID}`, {
    method: methode, headers: { "Content-Type": "application/json", "X-PlanR-Key": "k" }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: r.status, d: await r.json() };
}
const abgelegt = async (id) => JSON.parse((await hkpLesen(CID, id)).planJson);
const zeile = (plan, k) => Object.fromEntries(Object.entries(plan.zaehne).filter(([, z]) => z?.[k]).map(([n, z]) => [n, z[k]]));
const gesetzt = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v));
const GANZER_KIEFER = { 35: "K", 36: "B", 37: "K", 45: "K", 46: "B", 47: "K" };
const GEPLANT = { 45: "K", 46: "B", 47: "K" };

test.after(async () => {
  for (const id of hkps) await hkpLoeschenFuerTest(CID, id).catch(() => {});
  _setBillingLaden(null);
  mas.close();
  planr.close();
});

test("teilplanungSatz: nur aus dem Feld unversorgt des Plans", () => {
  assert.equal(teilplanungSatz({ unversorgt: [] }), "");
  assert.equal(teilplanungSatz({}), "");
  assert.equal(teilplanungSatz(null), "");
  assert.match(teilplanungSatz({ unversorgt: ["36"] }), /^Teilplanung: 36 bleibt in diesem Plan ohne Ersatz\. Zeile R zeigt die ganze Regelversorgung des Kiefers/);
  assert.match(teilplanungSatz({ unversorgt: ["36", "26"] }), /^Teilplanung: 36 und 26 bleiben /);
});

test("Teilbestellung: erst die Frage nach der zweiten Lücke; bleibt sie ohne Ersatz, sagt die Vorschau die Teilplanung an", async () => {
  const satz = "Brücke von 45 auf 47 über die Kasse, Nichtedelmetall, ohne Bonus";
  const frage = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: satz });
  assert.equal(frage.rueckfrage, "engine", frage.message);
  assert.deepEqual(frage.offen, { grund: "weitere_luecke", zaehne: ["36"] });
  assert.equal("betraege" in frage, false);

  const v = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: satz, erhalten: "36" });
  assert.equal(v.rueckfrage, "freigabe", v.message);
  assert.deepEqual(v.teilplanung, { unversorgt: ["36"] });
  assert.match(v.message, /Teilplanung: 36 bleibt in diesem Plan ohne Ersatz\..* Anlegen\?$/);
  // Der Festzuschuss gilt nur der bestellten Brücke: derselbe Betrag wie bei einem Befund mit dieser einen Lücke.
  const nurEine = E.hkpEntwurf(satz, { ...leer(), 46: "f" }, { bonus: "60" }, {});
  assert.equal(nurEine.status, "ok");
  assert.equal(v.betraege.festzuschuss, Math.round(nurEine.ergebnis.summen.festzuschuss * 100) / 100);
  assert.ok(v.betraege.festzuschuss > 0);

  const a = await rufe("/tools/plan-ablegen", { freigabe: true });
  assert.equal(a.angelegt, true, a.message);
  const erst = await abgelegt(a.hkpId);
  assert.deepEqual(erst.unversorgt, ["36"]);
  assert.deepEqual(gesetzt(erst.zeileR), GANZER_KIEFER);
  assert.deepEqual(zeile(erst, "R"), GEPLANT);
  assert.deepEqual(zeile(erst, "TP"), GEPLANT);
  assert.deepEqual(erst.befunde.map((b) => [b.nr, b.zahnGebiet]), [["2.1", "47-45"]]);

  // Speichern aus dem Planer: die neuen Planfelder bleiben, auch ein klinisches Kennzeichen der Deckprothese.
  const offen = await planer("GET", `/planr/hkp/${a.hkpId}`);
  assert.equal(offen.status, 200);
  const imPlaner = E.planNormalisieren(JSON.parse(offen.d.hkp.planJson));
  assert.deepEqual(imPlaner.unversorgt, ["36"]);
  assert.deepEqual(gesetzt(imPlaner.zeileR), GANZER_KIEFER);
  imPlaner.klinisch = { ...imPlaner.klinisch, deckprotheseOK: true, deckprotheseUK: false };
  const gespeichert = await planer("PUT", `/planr/hkp/${a.hkpId}`, { plan: imPlaner, version: offen.d.hkp.version });
  assert.equal(gespeichert.status, 200, JSON.stringify(gespeichert.d));
  const danach = await abgelegt(a.hkpId);
  assert.deepEqual(danach.unversorgt, ["36"]);
  assert.deepEqual(gesetzt(danach.zeileR), GANZER_KIEFER);
  assert.deepEqual(zeile(danach, "R"), GEPLANT);
  assert.deepEqual(zeile(danach, "TP"), GEPLANT);
  assert.equal(danach.klinisch.deckprotheseOK, true);
  assert.equal(danach.klinisch.deckprotheseUK, false);
});

test("Zahn in der bestellten Brücke, den der Befund nicht nennt: Rückfrage glied_unbekannt, nichts wird vorgelesen oder angelegt", async () => {
  const v = await rufe("/tools/plan-rechnen", { name: "Udo Unbekannttest", planart: "kasse", versorgung: "Brücke von 45 auf 47 über die Kasse, ohne Bonus" });
  assert.equal(v.rueckfrage, "engine", v.message);
  assert.deepEqual(v.offen, { grund: "glied_unbekannt", zaehne: ["46"] });
  assert.match(v.message, /46/);
  assert.equal("betraege" in v, false);
  assert.match(v.merken, /Offene Rückfrage zum Befund an 46, nicht sprechen: .*hkp_befund/);
  const a = await rufe("/tools/plan-ablegen", { name: "Udo Unbekannttest", freigabe: true });
  assert.equal(a.angelegt, false, a.message);
  assert.equal("hkpId" in a, false);
  assert.equal(rueckfrageMerken("glied_unbekannt", []), "");
});
