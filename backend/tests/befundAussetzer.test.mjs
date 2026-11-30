// Befund aus dem Praxisprogramm ueber PlanR: ein Aussetzer ist kein fehlendes Praxisprogramm.
// Live 30.11.2026, 00:38 bis 00:40: PlanR startete neu (Deploy), der Proxy antwortete statt PlanR, und Clara meldete
// anderthalb Minuten lang "kein Praxisprogramm angebunden".
import test from "node:test";
import assert from "node:assert/strict";

process.env.PLANR_HKP_KEY = "k";
process.env.PLANR_URL = "http://planr.test";

const { _setHolen, befundAendernPvs, befundWerkzeug, pvsBefund } = await import("../src/hkp/befundQuelle.js");
const CID = "zzz-mas2-befund-aussetzer";
let nr = 9000;
const patient = () => ({ id: String(++nr), quelle: "pvs", label: "Paula Probe", anredeLabel: "Frau Probe", firstName: "Paula", lastName: "Probe", birthDate: "1970-01-01" });
const json = (status, d) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });
const gut = () => json(200, { ok: true, pvs: "DS-Win", patient: "9", datum: "2026-11-29", zaehne: { 16: "k" }, offen: {} });

test.after(() => _setHolen(null));

test("Proxy antwortet statt PlanR (502 ohne JSON): Aussetzer, nicht 'kein Praxisprogramm'", async () => {
  _setHolen(async () => new Response("<html>Bad Gateway</html>", { status: 502 }));
  const p = patient();
  const r = await pvsBefund(CID, p);
  assert.deepEqual(r, { ok: false, pvs: "", meldung: "PlanR antwortet gerade nicht.", aussetzer: true });
  const w = await befundWerkzeug(CID, patient());
  assert.equal(w.message, "Befund aus dem Praxisprogramm gerade nicht da.");
  assert.doesNotMatch(w.message, /kein Praxisprogramm/);
});

test("PlanR nicht erreichbar oder zu langsam: Aussetzer, auch beim Lesen", async () => {
  _setHolen(async () => { throw new Error("connect ECONNREFUSED"); });
  assert.equal((await pvsBefund(CID, patient())).aussetzer, true);
  const a = await befundAendernPvs(CID, "9", { 16: "kw" }, "Clara");
  assert.deepEqual(a, { ok: false, meldung: "PlanR antwortet gerade nicht." });
});

test("Serverfehler von PlanR ohne Namen des Praxisprogramms: Aussetzer", async () => {
  _setHolen(async () => json(500, { ok: false, error: "boom" }));
  assert.equal((await pvsBefund(CID, patient())).aussetzer, true);
});

test("PlanR antwortet selbst und nennt kein Praxisprogramm: wie bisher 'kein Praxisprogramm angebunden'", async () => {
  _setHolen(async () => json(409, { ok: false, meldung: "Kein Praxisprogramm eingestellt bzw. die Verbindung dorthin ist aus (Einstellungen)." }));
  assert.equal(await pvsBefund(CID, patient()), null);
  const w = await befundWerkzeug(CID, patient());
  assert.match(w.message, /kein Praxisprogramm angebunden/);
  _setHolen(async () => json(401, { ok: false }));
  assert.equal(await pvsBefund(CID, patient()), null);
  const a = await befundAendernPvs(CID, "9", { 16: "kw" }, "Clara");
  assert.match(a.meldung, /kein Praxisprogramm angebunden/);
});

test("Bridge nicht verbunden: PlanR nennt das Praxisprogramm, die Meldung bleibt die von PlanR", async () => {
  _setHolen(async () => json(503, { ok: false, pvs: "DS-Win", meldung: "Die PlanR-Bridge der Praxis ist nicht verbunden." }));
  assert.deepEqual(await pvsBefund(CID, patient()), { ok: false, pvs: "DS-Win", meldung: "Die PlanR-Bridge der Praxis ist nicht verbunden." });
});

test("ein Fehlschlag gilt nur zehn Sekunden, ein gelesener Befund anderthalb Minuten", async (t) => {
  t.mock.timers.enable({ apis: ["Date"] });
  const p = patient();
  let rufe = 0;
  _setHolen(async () => { rufe++; return new Response("", { status: 502 }); });
  assert.equal((await pvsBefund(CID, p)).aussetzer, true);
  _setHolen(async () => { rufe++; return gut(); });
  t.mock.timers.tick(5_000);
  assert.equal((await pvsBefund(CID, p)).aussetzer, true, "innerhalb von zehn Sekunden kein neuer Abruf");
  assert.equal(rufe, 1);
  t.mock.timers.tick(6_000);
  const da = await pvsBefund(CID, p);
  assert.equal(da.ok, true);
  assert.equal(da.pvs, "DS-Win");
  assert.equal(rufe, 2);
  t.mock.timers.tick(60_000);
  assert.equal((await pvsBefund(CID, p)).ok, true);
  assert.equal(rufe, 2, "der gelesene Befund gilt weiter");
  t.mock.timers.tick(31_000);
  await pvsBefund(CID, p);
  assert.equal(rufe, 3);
});