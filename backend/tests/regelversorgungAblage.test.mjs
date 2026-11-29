// Regelversorgung in der Ablage (Dr. Petsas 29.11.2026): Der abgelegte Kassen-HKP trägt in Zeile TP die Regelversorgung,
// wenn dort nichts Eigenes geplant ist, auch nach dem Speichern aus dem Planer. Kann die Engine aus dem Befund keine
// Regelversorgung bestimmen, wird kein Plan vorgelesen und keiner angelegt; die Praxis hört den Grund.
// PlanR ist ein lokaler Nachbau; die HKPs landen in der Test-Praxis und werden wieder gelöscht.
import "dotenv/config";
process.env.MAS_HKP_MUND ??= "0";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";

const CID = "zzz-mas2-regelablage";
process.env.PLANR_HKP_KEY = "k";
process.env.MAS_HKP_AUSFUEHRUNG_FRAGE = "0";

const ZAEHNE = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28",
  "48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
const leer = () => Object.fromEntries(ZAEHNE.map((z) => [z, ""]));
// Zwei erfundene Patienten, je ein fester Befund: an 16 überkronungsbedürftig; Brückenglied 46 erneuerungsbedürftig ohne Anker.
const KRONE = { id: "4715", vorname: "Rita", name: "Regeltest", geburtsdatum: "1968-03-07", zaehne: { ...leer(), 16: "ww" } };
const BRUECKE = { id: "4716", vorname: "Bodo", name: "Brueckentest", geburtsdatum: "1959-08-21", zaehne: { ...leer(), 46: "bw" } };

const planr = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://planr");
  for await (const teil of req) void teil;
  const senden = (status, d) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.headers["x-planr-key"] !== "k" || u.searchParams.get("clientId") !== CID) return senden(401, { ok: false });
  if (u.pathname === "/api/intern/pvs/patienten") {
    return senden(200, { ok: true, patienten: [KRONE, BRUECKE].map(({ zaehne, ...p }) => p) });
  }
  if (u.pathname === "/api/intern/befund/vorgang") return senden(200, { ok: true, vorgang: {} });
  if (u.pathname === "/api/intern/pvs/befund") {
    const wer = /4716|Brueckentest/.test(decodeURIComponent(u.search)) ? BRUECKE : KRONE;
    return senden(200, { ok: true, pvs: "Dampsoft", patient: wer.id, datum: "2026-10-12", zaehne: wer.zaehne, offen: {} });
  }
  return senden(404, { ok: false });
});
await new Promise((r) => planr.listen(0, "127.0.0.1", r));
process.env.PLANR_URL = `http://127.0.0.1:${planr.address().port}`;

const { _setBillingLaden } = await import("../src/hkp/planrClara.js");
_setBillingLaden(async () => ({ subscriptions: { planr: { enabled: true, sprachsteuerung: true } } }));
const { default: router, ohneRegelversorgung } = await import("../src/routes/hkp.js");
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
    method: "POST", headers: { "Content-Type": "application/json", "X-Client-Id": CID }, body: JSON.stringify({ name: "Rita Regeltest", ...body }),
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

test.after(async () => {
  for (const id of hkps) await hkpLoeschenFuerTest(CID, id).catch(() => {});
  _setBillingLaden(null);
  mas.close();
  planr.close();
});

test("ohneRegelversorgung: Text der Engine nur, wenn Festzuschuss-Befund und Zeile R fehlen", () => {
  const ohne = E.hkpEntwurf("Brücke von 45 auf 47", { 46: "bw" }, { bonus: "60" }, {});
  assert.equal(ohne.status, "ok");
  const text = ohneRegelversorgung(ohne);
  assert.equal(text, ohne.ergebnis.hinweise.find((h) => h.stufe === "fehler").text);
  assert.ok(text.length > 20, text);
  const mit = E.hkpEntwurf("Krone auf 16, Nichtedelmetall", { 16: "ww" }, { bonus: "60" }, {});
  assert.equal(ohneRegelversorgung(mit), "");
  // Ein anderer Fehler der Rechnung an einem Plan mit Regelversorgung hält das Anlegen nicht auf.
  const fremd = { ...mit, ergebnis: { ...mit.ergebnis, hinweise: [{ stufe: "fehler", text: "etwas anderes" }] } };
  assert.equal(ohneRegelversorgung(fremd), "");
  assert.equal(ohneRegelversorgung(null), "");
  assert.equal(ohneRegelversorgung({ status: "rueckfrage" }), "");
});

test("Krone auf 16: abgelegt mit R und TP, TP bleibt nach dem Speichern aus dem Planer, eigene Planung bleibt eigene", async () => {
  const v = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Krone auf 16 über die Kasse, Nichtedelmetall, ohne Bonus" });
  assert.equal(v.rueckfrage, "freigabe", v.message);
  const a = await rufe("/tools/plan-ablegen", { freigabe: true });
  assert.equal(a.angelegt, true, a.message);
  const erst = await abgelegt(a.hkpId);
  assert.deepEqual(zeile(erst, "R"), { 16: "K" });
  assert.deepEqual(zeile(erst, "TP"), { 16: "K" });
  assert.deepEqual(erst.befunde.map((b) => b.nr), ["1.1"]);

  // Der Planer leert Zeile TP beim Laden (so rechnet er). Schickt er den Plan so zurück, steht TP in der Ablage wieder.
  const offen = await planer("GET", `/planr/hkp/${a.hkpId}`);
  assert.equal(offen.status, 200);
  const imPlaner = E.planNormalisieren(JSON.parse(offen.d.hkp.planJson));
  assert.deepEqual(zeile(imPlaner, "TP"), {});
  const gespeichert = await planer("PUT", `/planr/hkp/${a.hkpId}`, { plan: imPlaner, version: offen.d.hkp.version });
  assert.equal(gespeichert.status, 200, JSON.stringify(gespeichert.d));
  const danach = await abgelegt(a.hkpId);
  assert.deepEqual(zeile(danach, "TP"), { 16: "K" });
  assert.deepEqual(zeile(danach, "R"), { 16: "K" });

  // Plant die Praxis selbst etwas in TP, bleibt es dabei und sonst wird nichts gefüllt.
  const eigen = JSON.parse(JSON.stringify(imPlaner));
  eigen.zaehne["16"].TP = "KV";
  const wieder = await planer("PUT", `/planr/hkp/${a.hkpId}`, { plan: eigen, version: gespeichert.d.hkp.version });
  assert.equal(wieder.status, 200, JSON.stringify(wieder.d));
  assert.deepEqual(zeile(await abgelegt(a.hkpId), "TP"), { 16: "KV" });
});

test("Befund ohne bestimmbare Regelversorgung: Clara nennt den Grund, nichts wird vorgelesen oder angelegt", async () => {
  const v = await rufe("/tools/plan-rechnen", { name: "Bodo Brueckentest", planart: "kasse", versorgung: "Brücke von 45 auf 47, ohne Bonus" });
  assert.equal(v.rueckfrage, "engine", v.message);
  assert.deepEqual(v.offen, { grund: "regelversorgung", zaehne: [] });
  assert.match(v.message, /46/);
  assert.equal("betraege" in v, false);
  const a = await rufe("/tools/plan-ablegen", { name: "Bodo Brueckentest", freigabe: true });
  assert.equal(a.angelegt, false, a.message);
  assert.equal("hkpId" in a, false);
});
