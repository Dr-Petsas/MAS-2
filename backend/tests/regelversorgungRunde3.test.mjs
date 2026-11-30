// Regelversorgung, dritte Runde (Dr. Petsas 30.11.2026): Adhäsivbrücke wie die Planungshilfe der KZBV.
// An Schneidezähnen mit Metallgerüst ist sie Regelversorgung (Zeile R und TP A, ABV, A; BEMA 93b; Festzuschuss 2.1 und 2.7).
// Nimmt die Planungshilfe sie nicht an (Seitenzahn), fragt die Engine zurück (grund "adhaesiv"); der MAS reicht die Frage
// durch, rechnet nichts vor und legt nichts an. Die Einträge A und ABV bleiben beim Speichern aus dem Planer in Zeile TP.
// PlanR ist ein lokaler Nachbau; die HKPs landen in der Test-Praxis und werden wieder gelöscht.
import "dotenv/config";
process.env.MAS_HKP_MUND ??= "0";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";

const CID = "zzz-mas2-regelrunde3";
process.env.PLANR_HKP_KEY = "k";
process.env.MAS_HKP_AUSFUEHRUNG_FRAGE = "0";

const ZAEHNE = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28",
  "48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
const leer = () => Object.fromEntries(ZAEHNE.map((z) => [z, ""]));
// Zwei erfundene Patienten: Lücke am Schneidezahn 21; Lücke am Seitenzahn 15.
const FRONT = { id: "4731", vorname: "Frieda", name: "Fronttest", geburtsdatum: "1971-03-08", zaehne: { ...leer(), 21: "f" } };
const SEITE = { id: "4732", vorname: "Sven", name: "Seitentest", geburtsdatum: "1966-12-19", zaehne: { ...leer(), 15: "f" } };

const planr = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://planr");
  for await (const teil of req) void teil;
  const senden = (status, d) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.headers["x-planr-key"] !== "k" || u.searchParams.get("clientId") !== CID) return senden(401, { ok: false });
  if (u.pathname === "/api/intern/pvs/patienten") {
    return senden(200, { ok: true, patienten: [FRONT, SEITE].map(({ zaehne, ...p }) => p) });
  }
  if (u.pathname === "/api/intern/befund/vorgang") return senden(200, { ok: true, vorgang: {} });
  if (u.pathname === "/api/intern/pvs/befund") {
    const wer = /4732|Seitentest/.test(decodeURIComponent(u.search)) ? SEITE : FRONT;
    return senden(200, { ok: true, pvs: "Dampsoft", patient: wer.id, datum: "2026-10-12", zaehne: wer.zaehne, offen: {} });
  }
  return senden(404, { ok: false });
});
await new Promise((r) => planr.listen(0, "127.0.0.1", r));
process.env.PLANR_URL = `http://127.0.0.1:${planr.address().port}`;

const { _setBillingLaden } = await import("../src/hkp/planrClara.js");
_setBillingLaden(async () => ({ subscriptions: { planr: { enabled: true, sprachsteuerung: true } } }));
const { default: router } = await import("../src/routes/hkp.js");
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
    method: "POST", headers: { "Content-Type": "application/json", "X-Client-Id": CID }, body: JSON.stringify({ name: "Frieda Fronttest", ...body }),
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
const ADHAESIV = { 11: "A", 21: "ABV", 22: "A" };

test.after(async () => {
  for (const id of hkps) await hkpLoeschenFuerTest(CID, id).catch(() => {});
  _setBillingLaden(null);
  mas.close();
  planr.close();
});

test("Adhäsivbrücke am Seitenzahn: Rückfrage adhaesiv mit der Frage der Engine, nichts wird vorgerechnet oder angelegt", async () => {
  const v = await rufe("/tools/plan-rechnen", { name: "Sven Seitentest", planart: "kasse", versorgung: "Adhäsivbrücke von 14 auf 16 über die Kasse, ohne Bonus" });
  assert.equal(v.rueckfrage, "engine", v.message);
  assert.deepEqual(v.offen, { grund: "adhaesiv", zaehne: ["15"] });
  assert.match(v.message, /Adhäsivbrücke/);
  assert.equal("betraege" in v, false);
  // Kein stiller Merkzettel: Die Frage selbst nennt den Grund und bietet die übliche Brücke an.
  assert.equal(rueckfrageMerken("adhaesiv", ["15"]), "");
  const a = await rufe("/tools/plan-ablegen", { name: "Sven Seitentest", freigabe: true });
  assert.equal(a.angelegt, false, a.message);
  assert.equal("hkpId" in a, false);
});

test("Adhäsivbrücke an Schneidezähnen: Regelversorgung mit A, ABV, A in Zeile R und TP, auch nach dem Speichern aus dem Planer", async () => {
  const satz = "Adhäsivbrücke von 11 auf 22 über die Kasse, ohne Bonus";
  const v = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: satz });
  assert.equal(v.rueckfrage, "freigabe", v.message);
  const direkt = E.hkpEntwurf(satz, FRONT.zaehne, { bonus: "60" }, {});
  assert.equal(direkt.status, "ok");
  assert.equal(direkt.ergebnis.versorgungsart, "regel");
  assert.equal(v.betraege.festzuschuss, Math.round(direkt.ergebnis.summen.festzuschuss * 100) / 100);
  assert.ok(v.betraege.festzuschuss > 0);

  const a = await rufe("/tools/plan-ablegen", { freigabe: true });
  assert.equal(a.angelegt, true, a.message);
  const erst = await abgelegt(a.hkpId);
  assert.deepEqual(zeile(erst, "R"), ADHAESIV);
  assert.deepEqual(zeile(erst, "TP"), ADHAESIV);
  assert.deepEqual(erst.befunde.map((b) => [b.nr, b.zahnGebiet]), [["2.1", "11-22"], ["2.7", "21"]]);
  const gerechnet = E.rechnen(E.planNormalisieren(erst));
  assert.ok(gerechnet.positionen.some((p) => String(p.nr ?? p.ziffer ?? p.code) === "93b"), "BEMA 93b fehlt");

  const offen = await planer("GET", `/planr/hkp/${a.hkpId}`);
  assert.equal(offen.status, 200);
  const imPlaner = E.planNormalisieren(JSON.parse(offen.d.hkp.planJson));
  assert.deepEqual(zeile(imPlaner, "TP"), ADHAESIV);
  const gespeichert = await planer("PUT", `/planr/hkp/${a.hkpId}`, { plan: imPlaner, version: offen.d.hkp.version });
  assert.equal(gespeichert.status, 200, JSON.stringify(gespeichert.d));
  const danach = await abgelegt(a.hkpId);
  assert.deepEqual(zeile(danach, "R"), ADHAESIV);
  assert.deepEqual(zeile(danach, "TP"), ADHAESIV);
});
