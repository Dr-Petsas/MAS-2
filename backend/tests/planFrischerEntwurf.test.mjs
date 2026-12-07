// Frischer Privat-Entwurf (Live 07.12.2026, Bronckhorst): Implantat-Hinweis in der Vorschau, Wunschpreis nicht still
// verlieren, Aenderung gleich nach dem Anlegen rechnet den Entwurf neu und ersetzt ihn beim Ja.
// PlanR ist ein lokaler Nachbau; Entwuerfe landen in der Test-Praxis und werden wieder geloescht.
import "dotenv/config";
process.env.MAS_HKP_MUND ??= "0";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";

const CID = "zzz-mas2-frischer-entwurf";
process.env.PLANR_HKP_KEY = "k";
process.env.MAS_HKP_AUSFUEHRUNG_FRAGE = "0";

const OK = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28"];
const UK = ["48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
const DAMPSOFT = Object.fromEntries([...OK, ...UK].map((z) => [z, ""]));
Object.assign(DAMPSOFT, { 18: "f", 28: "f", 46: "f", 16: "i", 13: "i", 14: "i", 23: "i", 24: "i", 26: "i", 36: "pw" });
const OFFEN_START = { 45: "ww" };
let offen = { ...OFFEN_START };
const aenderungen = [];

const planr = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://planr");
  let roh = "";
  for await (const teil of req) roh += teil;
  const senden = (status, d) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.headers["x-planr-key"] !== "k" || u.searchParams.get("clientId") !== CID) return senden(401, { ok: false });
  if (u.pathname === "/api/intern/pvs/patienten") {
    return senden(200, { ok: true, patienten: [{ id: "4713", vorname: "Karl", name: "Kassentest", geburtsdatum: "1971-02-05" }] });
  }
  if (u.pathname === "/api/intern/befund/vorgang") return senden(200, { ok: true, vorgang: {} });
  if (u.pathname === "/api/intern/befund/aenderung") {
    const body = JSON.parse(roh || "{}");
    aenderungen.push(body.zaehne);
    offen = { ...offen, ...body.zaehne };
    return senden(200, { ok: true, befund: { ...DAMPSOFT, ...offen } });
  }
  if (u.pathname === "/api/intern/pvs/befund") {
    return senden(200, { ok: true, pvs: "Dampsoft", patient: "4713", datum: "2026-10-12", zaehne: DAMPSOFT, offen });
  }
  return senden(404, { ok: false });
});
await new Promise((r) => planr.listen(0, "127.0.0.1", r));
process.env.PLANR_URL = `http://127.0.0.1:${planr.address().port}`;

const { _setBillingLaden } = await import("../src/hkp/planrClara.js");
_setBillingLaden(async () => ({ subscriptions: { planr: { enabled: true, sprachsteuerung: true } } }));
const { default: router } = await import("../src/routes/hkp.js");
const { hkpLesen } = await import("../src/hkp/store.js");
const { entwurfLesen, entwurfLoeschenFuerTest } = await import("../src/hkp/planrEntwuerfe.js");

const app = express();
app.use(express.json());
app.use(router);
const mas = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const basis = `http://127.0.0.1:${mas.address().port}`;
const angelegt = [];

async function rufe(pfad, body) {
  const r = await fetch(`${basis}${pfad}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Client-Id": CID }, body: JSON.stringify({ name: "Karl Kassentest", ...body }),
  });
  const d = await r.json();
  if (d.entwurfId) angelegt.push(d.entwurfId);
  return d;
}

test.after(async () => {
  for (const id of angelegt) await entwurfLoeschenFuerTest(CID, id).catch(() => {});
  _setBillingLaden(null);
  mas.close();
  planr.close();
});


test("Privatplan: Implantat-Hinweis, Wunschpreis, Aenderung nach dem Anlegen ersetzt den Entwurf", async () => {
  const v = await rufe("/tools/plan-rechnen", { planart: "privat", versorgung: "Implantat an 46" });
  assert.match(String(v.message), /Implantat selbst/, v.message);

  const preis = await rufe("/tools/plan-ablegen", { freigabe: true, eigenanteil: 300 });
  assert.equal(preis.angelegt, false);
  assert.match(String(preis.message), /Wunschpreis/, preis.message);

  const a = await rufe("/tools/plan-ablegen", { freigabe: true, eigenanteil: 300 });
  assert.ok(a.entwurfId, JSON.stringify(a));
  const erster = a.entwurfId;

  const n = await rufe("/tools/hkp-ausfuehrung-aendern", { aenderung: "Zirkon statt Nichtedelmetall, mit Intraoralscan" });
  assert.equal(n.rueckfrage, "vorlesen", JSON.stringify(n));
  assert.match(String(n.message), /Entwurf im Eingang von PlanR/, n.message);
  assert.notEqual(n.betraege?.gesamt, undefined);

  const b = await rufe("/tools/plan-ablegen", { freigabe: true });
  assert.ok(b.entwurfId && b.entwurfId !== erster, JSON.stringify(b));
  assert.match(String(b.message), /vorherigen Entwurf habe ich dafür verworfen/, b.message);
  assert.equal((await entwurfLesen(CID, erster)).status, "verworfen");

  const k = await rufe("/tools/plan-ki", { text: "Ändere das Kronenmaterial auf Zirkon und die Abformung auf Intraoralscan" });
  assert.match(String(k.message), /Entwurf im Eingang von PlanR/, k.message);
});
