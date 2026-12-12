// Lena fuellt den HKP aus ihrem Befund vor (12.12.2026). Echte HKP-Engine,
// aber ohne Firestore: es wird kein Plan gespeichert.
import test from "node:test";
import assert from "node:assert/strict";
import { auftragSatz, befundFuerPlan, planLesen, worksheetHkp } from "../src/lena/worksheetHkp.js";
import * as H from "../src/routes/hkp.js";
import { akteVon } from "../src/hkp/coach.js";

const k = { clientId: "c1", locationId: "l1", appointmentId: "a1" };
const db = (patient) => {
  const ref = (pfad) => ({ collection: (n) => ({ doc: (id) => ref(`${pfad}/${n}/${id}`) }),
    get: async () => ({ exists: /\/(a1|p1)$/.test(pfad), data: () => (pfad.endsWith("a1") ? { patient: { id: "p1" } } : patient) }) });
  return ref("");
};
const ANNA = { firstName: "Anna", lastName: "Beispiel", birthDate: "1980-05-03" };
const fehlt = (...z) => Object.fromEntries(z.map((x) => [x, { missing: true, mark: {} }]));
const marke = (id) => ({ mark: { [id]: true } });
function quellen(hkps = []) {
  const angelegt = [];
  return { angelegt, akteVon, hkpListe: async () => hkps, praxisLaden: async () => ({ preislisten: [], eigen: [], einstellungen: {} }),
    hkpAnlegen: async (_c, d, wer) => { angelegt.push({ ...d, wer }); return { id: "neu", ...d }; }, dateiAnhaengen: async () => {},
    implantatStandard: H.implantatStandard, ohneRegelversorgung: H.ohneRegelversorgung, summenAus: H.summenAus, versorgungTextVon: H.versorgungTextVon, befundDateiBauen: H.befundDateiBauen };
}
const bau = async (zaehne, plan, o = {}) => {
  const q = quellen(o.hkps);
  const r = await worksheetHkp(db(o.patient || ANNA), k, { zaehne, plan, befundAm: "2026-12-11", seit: "2026-12-12T08:00:00Z" }, q);
  return { r, h: q.angelegt[0], n: q.angelegt.length };
};
const BRUECKE = { art: "bruecke", zaehne: [25], von: 24, bis: 26 };

test("Bruecke und Krone werden zum Entwurf, der auf die Freigabe wartet", async () => {
  const { r, h } = await bau({ ...fehlt(25), 46: marke("zahn_zerstoert") }, [BRUECKE, { art: "krone", zaehne: [46] }]);
  assert.equal(r.ok, true, r.text);
  assert.equal(h.status, "wartet_auf_freigabe");
  assert.equal(h.erstelltVon, "lena");
  assert.deepEqual(h.befundQuelle, { art: "lena01", datum: "2026-12-11" });
  assert.deepEqual(h.patient, { id: "p1", firstName: "Anna", lastName: "Beispiel", birthDate: "1980-05-03", label: "Anna Beispiel" });
  const b = JSON.parse(h.befundJson);
  assert.deepEqual([b[25], b[46], b[24]], ["f", "ww", ""]);
  assert.deepEqual([h.zusammenfassung.kronen.map(String).sort(), h.zusammenfassung.glieder.map(String)], [["24", "26", "46"], ["25"]]);
  assert.ok(JSON.parse(h.planJson).zaehne);
  assert.ok(r.annahmen.some((x) => /Bonus/.test(x)) && r.annahmen.some((x) => /46 ist im Befund zerstört/.test(x)), r.annahmen.join("|"));
});

test("Totalprothese, Teleskope und Implantatkronen", async () => {
  const oben = fehlt(...[18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28]);
  const a = await bau({ ...oben, ...fehlt(36, 37, 45, 46, 47) }, [{ art: "total", kiefer: "OK" }, { art: "teleskop", zaehne: [33, 43] }]);
  assert.equal(a.r.ok, true, a.r.text);
  const i = await bau(fehlt(36, 46), [{ art: "implantatkrone", zaehne: [36, 46] }]);
  assert.equal(i.r.ok, true, i.r.text);
});

test("Was die Engine anders versteht, wird nicht angelegt", async () => {
  // Krone neben Teleskopen macht die Engine zum dritten Teleskop, Implantat neben Bruecke vertauscht sie.
  for (const [z, plan] of [
    [{ ...fehlt(36, 37, 45, 46, 47), 34: marke("zahn_zerstoert") }, [{ art: "teleskop", zaehne: [33, 43] }, { art: "krone", zaehne: [34] }]],
    [fehlt(15, 25), [BRUECKE, { art: "implantatkrone", zaehne: [15] }]],
    [fehlt(25), [{ ...BRUECKE, von: 23 }]],
    [{}, [BRUECKE]],
  ]) {
    const { r, n } = await bau(z, plan);
    assert.deepEqual([r.ok, n], [false, 0], JSON.stringify(plan));
    assert.ok(r.text);
  }
});

test("Nur vollstaendige Auswahl, vollstaendige Person, kein zweiter HKP, kein Kassenplan fuer Privat", async () => {
  assert.equal(planLesen([{ art: "bruecke", zaehne: [25], von: 24 }]), null);
  assert.equal(planLesen([{ art: "bruecke", zaehne: [25], von: 24, bis: 36 }]), null);
  assert.equal(planLesen([{ art: "krone", zaehne: ["<b>"] }]), null);
  const f = async (o) => { const { r, n } = await bau(fehlt(25), [BRUECKE], o); return [r.error, n]; };
  const alt = { patient: { firstName: "Anna", lastName: "Beispiel", birthDate: "1980-05-03" }, status: "wartet_auf_freigabe", erstellt: "2026-12-12T09:00:00Z" };
  assert.deepEqual(await f({ hkps: [alt] }), ["schon_da", 0]);
  assert.deepEqual(await f({ hkps: [{ ...alt, erstellt: "2026-03-01T09:00:00Z" }, { ...alt, status: "verworfen" }, { ...alt, patient: { ...alt.patient, birthDate: "1950-01-01" } }] }), [undefined, 1]);
  assert.deepEqual(await f({ patient: { ...ANNA, birthDate: "" } }), ["patient", 0]);
  assert.deepEqual(await f({ patient: { ...ANNA, privateInsurance: true } }), ["privat", 0]);
});

test("Befund und Satz: vorhandene Krone bleibt, Kiefer getrennt", () => {
  const plan = planLesen([BRUECKE, { art: "krone", zaehne: [47] }]);
  assert.equal(auftragSatz(plan), "Oberkiefer: Brücke von 24 auf 26. Unterkiefer: Krone an 47.");
  assert.equal(befundFuerPlan({ 47: { mark: { krone: true, ze_insuffizient: true } } }, plan).befund[47], "kw");
});
