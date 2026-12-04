// Antworten der Planwerkzeuge als Tatsachen für Text-Clara (Dr. Petsas 29.11.2026): Beträge als Zahlen, ein Text mit
// Ziffern, Auswahlpunkte nur zu Fragen mit festen Antworten, eine Kennung an jeder Rückfrage, "angelegt" samt
// Plankennung beim Ablegen und der Befundstand getrennt von der Anweisung. Der gesprochene Satz bleibt, wie er war.
// PlanR ist ein lokaler Nachbau; Entwürfe landen in der Test-Praxis und werden wieder gelöscht.
import "dotenv/config";
process.env.MAS_HKP_MUND ??= "0";
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";

const CID = "zzz-mas2-plantatsachen";
process.env.PLANR_HKP_KEY = "k";
process.env.MAS_HKP_AUSFUEHRUNG_FRAGE = "0";

const OK = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28"];
const UK = ["48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
const DAMPSOFT = Object.fromEntries([...OK, ...UK].map((z) => [z, ""]));
Object.assign(DAMPSOFT, { 18: "f", 28: "f", 46: "f", 16: "i", 13: "i", 14: "i", 23: "i", 24: "i", 26: "i", 36: "pw" });
let offen = { 45: "ww" };
const aenderungen = [];

const planr = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://planr");
  let roh = "";
  for await (const teil of req) roh += teil;
  const senden = (status, d) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  if (req.headers["x-planr-key"] !== "k" || u.searchParams.get("clientId") !== CID) return senden(401, { ok: false });
  if (u.pathname === "/api/intern/pvs/patienten") {
    return senden(200, { ok: true, patienten: [{ id: "4714", vorname: "Karl", name: "Kassentest", geburtsdatum: "1971-02-05" }] });
  }
  if (u.pathname === "/api/intern/befund/vorgang") return senden(200, { ok: true, vorgang: {} });
  if (u.pathname === "/api/intern/befund/aenderung") {
    const zaehne = JSON.parse(roh || "{}").zaehne;
    aenderungen.push(zaehne);
    offen = { ...offen, ...zaehne };
    return senden(200, { ok: true, befund: { ...DAMPSOFT, ...offen } });
  }
  if (u.pathname === "/api/intern/pvs/befund") {
    return senden(200, { ok: true, pvs: "Dampsoft", patient: "4714", datum: "2026-10-12", zaehne: DAMPSOFT, offen });
  }
  return senden(404, { ok: false });
});
await new Promise((r) => planr.listen(0, "127.0.0.1", r));
process.env.PLANR_URL = `http://127.0.0.1:${planr.address().port}`;

const { _setBillingLaden } = await import("../src/hkp/planrClara.js");
_setBillingLaden(async () => ({ subscriptions: { planr: { enabled: true, sprachsteuerung: true } } }));
const { default: router } = await import("../src/routes/hkp.js");
const { hkpLesen, hkpLoeschenFuerTest } = await import("../src/hkp/store.js");
const { entwurfLoeschenFuerTest } = await import("../src/hkp/planrEntwuerfe.js");

const app = express();
app.use(express.json());
app.use(router);
const mas = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const basis = `http://127.0.0.1:${mas.address().port}`;
const angelegt = [];
const hkps = [];

async function rufe(pfad, body) {
  const r = await fetch(`${basis}${pfad}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Client-Id": CID }, body: JSON.stringify({ name: "Karl Kassentest", ...body }),
  });
  const d = await r.json();
  if (d.entwurfId) angelegt.push(d.entwurfId);
  if (d.hkpId) hkps.push(d.hkpId);
  return d;
}

test.after(async () => {
  for (const id of angelegt) await entwurfLoeschenFuerTest(CID, id).catch(() => {});
  for (const id of hkps) await hkpLoeschenFuerTest(CID, id).catch(() => {});
  _setBillingLaden(null);
  mas.close();
  planr.close();
});

const cent = (x) => Math.round(x * 100) / 100;

test("Rückfrage planart: Kennung und die Planarten als Auswahl; Rückfrage versorgung: offene Frage ohne Auswahl", async () => {
  const p = await rufe("/tools/plan-rechnen", { versorgung: "Komposit 37 o" });
  assert.equal(p.rueckfrage, "planart");
  assert.equal(p.auswahl.length, 1);
  assert.equal(p.auswahl[0].mehrere, false);
  assert.equal(p.auswahl[0].feld, "planart");
  assert.equal(p.auswahl[0].punkte.length, p.auswahl[0].werte.length);
  assert.deepEqual(p.auswahl[0].werte, ["kasse", "privat", "impl", "kons", "mkv", "schiene"]);
  const v = await rufe("/tools/plan-rechnen", { planart: "mkv" });
  assert.equal(v.rueckfrage, "versorgung");
  assert.deepEqual(v.auswahl, []);
  // Der Wert aus der Auswahl wird im Aufruf genommen wie das kurze Wort.
  const m = await rufe("/tools/plan-rechnen", { planart: "kons-mkv" });
  assert.equal(m.rueckfrage, "versorgung");
  const fremd = await rufe("/tools/plan-rechnen", { planart: "privat-par", versorgung: "Komposit 37 o" });
  assert.equal(fremd.rueckfrage, "planart");
});

test("Kassen-HKP: Beträge als Zahlen, Text mit Ziffern neben dem gesprochenen Satz, Ablegen meldet angelegt und die Plankennung", async () => {
  const v = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Brücke von 45 auf 47, ohne Bonus" });
  assert.equal(v.rueckfrage, "freigabe", v.message);
  assert.deepEqual(v.auswahl, []);
  for (const feld of ["gesamt", "festzuschuss", "eigenanteil"]) assert.equal(typeof v.betraege[feld], "number", feld);
  assert.equal(cent(v.betraege.gesamt - v.betraege.festzuschuss), cent(v.betraege.eigenanteil));
  assert.ok(v.betraege.eigenanteilVon <= v.betraege.eigenanteilBis);
  assert.equal(v.betraege.zuschussProzent, 60);
  // Der gesprochene Satz bleibt in Worten, der Text für die Anzeige trägt dieselben Beträge in Ziffern.
  assert.doesNotMatch(v.message, /\d+,\d\d €/);
  assert.match(v.text, /\d €/);
  assert.equal(v.text.startsWith("Brücken-HKP für Karl Kassentest."), true, v.text);

  const ohne = await rufe("/tools/plan-ablegen", {});
  assert.equal(ohne.rueckfrage, "freigabe");
  assert.equal(ohne.angelegt, false);
  assert.equal(typeof ohne.betraege.eigenanteil, "number");

  const fertig = await rufe("/tools/plan-ablegen", { freigabe: true, alte_verwerfen: true });
  assert.ok(fertig.hkpId, fertig.message);
  assert.equal(fertig.angelegt, true);
  assert.equal(fertig.planart, "hkp");
  assert.equal(fertig.plan, `hkp|${fertig.hkpId}`);
  assert.equal(fertig.nummer, fertig.hkpId);
  assert.equal(typeof fertig.betraege.eigenanteil, "number");
  assert.equal((await hkpLesen(CID, fertig.hkpId)).art, "kasse");

  const nochmal = await rufe("/tools/plan-ablegen", { freigabe: true });
  assert.equal(nochmal.ok, false);
  assert.equal(nochmal.angelegt, false);
});

test("MKV: Summe als Zahl; der Entwurf ist angelegt, seine Nummer vergibt PlanR", async () => {
  const v = await rufe("/tools/plan-rechnen", { planart: "mkv", versorgung: "Komposit an 36 mo und 37 okklusal" });
  assert.equal(v.rueckfrage, "freigabe", v.message);
  assert.equal(typeof v.betraege.gesamt, "number");
  assert.ok(v.betraege.gesamt > 0);
  const fertig = await rufe("/tools/plan-ablegen", { freigabe: true });
  assert.ok(fertig.entwurfId, fertig.message);
  assert.equal(fertig.angelegt, true);
  assert.equal(fertig.planart, "kons-mkv");
  assert.equal(fertig.plan, undefined, "ein Entwurf hat noch keine Plankennung");
});

test("Engine-Rückfrage: merken wie bisher; mit merken_getrennt der Befundstand allein und die Anweisung daneben", async () => {
  const allOn = "All-on-6 im Oberkiefer auf den Implantaten 16, 13, 14, 23, 24 und 26, festsitzende Prothese, ohne Bonus";
  const alt = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: allOn });
  assert.equal(alt.rueckfrage, "engine", alt.message);
  assert.match(alt.merken, /entfernen="15, 12, 11, 21, 22, 25"/);
  assert.equal(alt.anweisung, undefined);
  assert.equal(alt.befundstand, undefined);
  const neu = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: allOn, merken_getrennt: true });
  assert.equal(neu.rueckfrage, "engine", neu.message);
  assert.match(neu.anweisung, /entfernen="15, 12, 11, 21, 22, 25"/);
  assert.doesNotMatch(String(neu.merken || ""), /entfernen=/);
  // Zusammen ergeben beide Teile, was bisher in merken stand.
  assert.equal([neu.merken, neu.anweisung].filter(Boolean).join("\n"), alt.merken);
  assert.equal(neu.message, alt.message);
});

// Befund bc-72f55c29, 29.11.2026: "Krone auf 16 über die Kasse" fragte nach der Kronenbedürftigkeit und stellte dieselbe
// Frage wieder, auch wenn die Antwort in der Versorgung stand. Die Engine liest den Befund nur aus der Befundkarte.
test("Kronenbedürftigkeit: die Frage nennt Feld und Auswahl; die Antwort wird Befund des Zahns und die Frage kommt nicht wieder", async () => {
  const start = { ...offen };
  try {
    const frage = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Krone auf 21 über die Kasse, ohne Bonus" });
    assert.equal(frage.rueckfrage, "engine", frage.message);
    assert.match(frage.message, /überkronungsbedürftig oder ist die Krone erneuerungsbedürftig\?/);
    assert.deepEqual(frage.offen, { grund: "krone_befund", zaehne: ["21"] });
    assert.deepEqual(frage.auswahl, [{
      frage: "Ist 21 überkronungsbedürftig, oder ist die Krone erneuerungsbedürftig?",
      punkte: ["überkronungsbedürftig", "Krone erneuerungsbedürftig"], mehrere: false, feld: "zahnbefund", werte: ["21 ww", "21 kw"],
    }]);
    assert.match(frage.merken, /zahnbefund="21 ww" \(überkronungsbedürftig\) oder zahnbefund="21 kw"/);
    assert.equal(aenderungen.length, 0, "ohne Antwort ändert sich am Befund nichts");

    // Die Antwort steht in der Versorgung, ohne Zahnnummer am Befundwort: sie gilt dem Zahn, nach dem die Engine fragt.
    const satz = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Krone 21 Keramik, erneuerungsbedürftig, ohne Bonus" });
    assert.equal(satz.rueckfrage, "freigabe", satz.message);
    assert.deepEqual(aenderungen.at(-1), { 21: "kw" });
    assert.match(satz.message, /^Auf dem Handy steht jetzt: /);
    assert.equal(typeof satz.betraege.festzuschuss, "number");
    assert.ok(satz.betraege.festzuschuss > 0, "die Engine setzt den Festzuschuss auf den Befund kw");

    // Der Befund steht jetzt offen im Zahnschema: derselbe Auftrag ohne die Antwort fragt nicht noch einmal.
    const wieder = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Krone auf 21 über die Kasse, ohne Bonus" });
    assert.equal(wieder.rueckfrage, "freigabe", wieder.message);
    assert.equal(aenderungen.length, 1);
  } finally {
    offen = { ...start };
    aenderungen.length = 0;
  }
});

test("Kronenbedürftigkeit: das Feld zahnbefund beantwortet die Frage; was sie nicht erledigt, bleibt ohne Wirkung", async () => {
  // Zahn 12: der gemerkte Befund an 21 aus der Prüfung davor bleibt in der Sitzung.
  const start = { ...offen };
  try {
    // Ein Befund, der keine Kronenbedürftigkeit ist, und ein Zahn, nach dem nicht gefragt ist: die Frage bleibt, nichts wird eingetragen.
    const falsch = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Krone auf 12, ohne Bonus", zahnbefund: "12 k, 11 ww" });
    assert.equal(falsch.rueckfrage, "engine", falsch.message);
    assert.deepEqual(falsch.offen, { grund: "krone_befund", zaehne: ["12"] });
    assert.equal(aenderungen.length, 0);
    const ohneWort = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Krone auf 12, der Zahn ist zerstört, ohne Bonus" });
    assert.equal(ohneWort.rueckfrage, "engine", ohneWort.message);
    assert.equal(aenderungen.length, 0);

    const feld = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Krone auf 12, ohne Bonus", zahnbefund: "12 ww" });
    assert.equal(feld.rueckfrage, "freigabe", feld.message);
    assert.deepEqual(aenderungen.at(-1), { 12: "ww" });

    // Zwei Zähne, eine Antwort: der beantwortete wird Befund, nach dem anderen fragt die Engine weiter.
    const zwei = await rufe("/tools/plan-rechnen", { planart: "kasse", versorgung: "Kronen auf 11 und 22, ohne Bonus", zahnbefund: { 11: "kw" } });
    assert.equal(zwei.rueckfrage, "engine", zwei.message);
    assert.deepEqual(zwei.offen, { grund: "krone_befund", zaehne: ["22"] });
    assert.deepEqual(aenderungen.at(-1), { 11: "kw" });
    assert.deepEqual(zwei.auswahl[0].werte, ["22 ww", "22 kw"]);
  } finally {
    offen = { ...start };
    aenderungen.length = 0;
  }
});

// Wünsche bc-72f55c29, 30.11.2026.
test("Planart: der Name des Planers rechnet wie das kurze Wort", async () => {
  const satz = { versorgung: "Brücke von 45 auf 47, ohne Bonus" };
  const kurz = await rufe("/tools/plan-rechnen", { planart: "kasse", ...satz });
  const lang = await rufe("/tools/plan-rechnen", { planart: "hkp", ...satz });
  assert.equal(lang.rueckfrage, "freigabe", lang.message);
  assert.deepEqual(lang.betraege, kurz.betraege);
  assert.equal(lang.message, kurz.message);
});

test("Ausführung: jede Frage nennt feld und werte; die Antwort in den Feldern rechnet wie dieselbe Antwort im Satz", async () => {
  const satz = "Brücke von 45 auf 47, ohne Bonus";
  process.env.MAS_HKP_AUSFUEHRUNG_FRAGE = "1";
  try {
    const frage = await rufe("/tools/plan-rechnen", { planart: "hkp", versorgung: satz });
    assert.equal(frage.rueckfrage, "engine", frage.message);
    assert.deepEqual(frage.offen, { grund: "ausfuehrung", zaehne: [] });
    // Schritt für Schritt (Michael 04.12.2026): erst Material und Verblendung, nach der Antwort Abformung und Labor.
    assert.deepEqual(frage.auswahl.map((a) => a.feld), ["werkstoff", "verblendung"], JSON.stringify(frage.auswahl));
    const zweite = await rufe("/tools/plan-rechnen", { planart: "hkp", versorgung: satz, werkstoff: "zirkon", verblendung: "voll" });
    assert.equal(zweite.rueckfrage, "engine", zweite.message);
    assert.deepEqual(zweite.auswahl.map((a) => a.feld), ["abformung", "labor"], JSON.stringify(zweite.auswahl));
    for (const a of [...frage.auswahl, ...zweite.auswahl]) assert.equal(a.punkte.length, a.werte.length, a.frage);
    // Die Antworten kommen als Werte der Auswahl zurück.
    const felder = await rufe("/tools/plan-rechnen", { planart: "hkp", versorgung: satz, werkstoff: "zirkon", verblendung: "voll", abformung: "scan", labor: "gewerbe" });
    assert.equal(felder.rueckfrage, "freigabe", felder.message);
    const gesagt = await rufe("/tools/plan-rechnen", { planart: "hkp", versorgung: `${satz}, Zirkon, Vollverblendung, Intraoralscan, Fremdlabor` });
    assert.deepEqual(felder.betraege, gesagt.betraege);
    assert.equal(felder.message, gesagt.message);
    // Eine andere Antwort ist ein anderer Plan: die Felder wirken.
    const anders = await rufe("/tools/plan-rechnen", { planart: "hkp", versorgung: satz, werkstoff: "nem", abformung: "abdruck", labor: "praxis" });
    assert.equal(anders.rueckfrage, "freigabe", anders.message);
    assert.notEqual(anders.betraege.gesamt, felder.betraege.gesamt);
    // Was der Satz selbst sagt, gilt vor dem Feld.
    const satzGilt = await rufe("/tools/plan-rechnen", { planart: "hkp", versorgung: `${satz}, Zirkon, Vollverblendung, Intraoralscan, Fremdlabor`, werkstoff: "nem", labor: "praxis" });
    assert.deepEqual(satzGilt.betraege, gesagt.betraege);
  } finally {
    process.env.MAS_HKP_AUSFUEHRUNG_FRAGE = "0";
  }
});

test("Fall aus Implantation und Versorgung: die Frage nennt das Feld prothese, die Antwort darin rechnet beide Teile", async () => {
  const satz = "Implantatversorgung UK mit 4 Implantaten an 32, 34, 42 und 44 inklusive der späteren All-on-4-Prothetik";
  const frage = await rufe("/tools/plan-rechnen", { planart: "privat-impl", versorgung: satz });
  assert.equal(frage.rueckfrage, "fall", frage.message);
  assert.deepEqual(frage.auswahl, [{ frage: "Über die Kasse oder privat?", punkte: ["Kasse", "privat"], mehrere: false, feld: "prothese", werte: ["kasse", "privat"] }]);
  const start = { ...offen };
  try {
    // Mit der Antwort fragt das Werkzeug nicht noch einmal nach Kasse oder privat; jetzt spricht die Engine (der Kiefer ist nicht zahnlos).
    const weiter = await rufe("/tools/plan-rechnen", { planart: "privat-impl", versorgung: satz, prothese: "privat" });
    assert.equal(weiter.rueckfrage, "engine", weiter.message);
    assert.doesNotMatch(weiter.message, /Kasse/);
    const fall = await rufe("/tools/plan-rechnen", { planart: "privat-impl", versorgung: satz, prothese: "privat", entfernen: "48, 47, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38" });
    assert.equal(fall.rueckfrage, "freigabe", fall.message);
    assert.deepEqual(fall.betraege.teile.map((t) => t.planart), ["impl", "privat"]);
    for (const t of fall.betraege.teile) assert.ok(Object.values(t).some((v) => typeof v === "number" && v > 0), JSON.stringify(t));
  } finally {
    offen = { ...start };
    aenderungen.length = 0;
  }
});
