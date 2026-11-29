// Die KI-Zeile korrigiert die Meldungen, die der Plan zeigt (Dr. Petsas 29.11.2026):
// Schalter im Korrekturlauf nur als Abhilfe einer Meldung, nie Bonus, Härtefall, Versorgungsart oder Kronenmaterial;
// Ausschlüsse auf beiden Wegen; die Zahl der Meldungen zählt das Programm; "zahn" nur mit Zahnnummer aus dem Satz;
// ob ein Auftrag Korrekturlauf ist, legt auch der Aufrufer fest.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.MAS_WISSEN_BEDEUTUNG = "0";

// Das Modell ist hier ein lokaler Nachbau: er gibt zurück, was der Test als nächste Antwort hinlegt.
let naechste = "";
const gesendet = [];
const modell = http.createServer(async (req, res) => {
  let roh = "";
  for await (const c of req) roh += c;
  if (!req.url.endsWith("/chat/completions")) { res.writeHead(404); return res.end(); }
  gesendet.push(JSON.parse(roh || "{}"));
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: { content: naechste } }] }));
});
await new Promise((r) => modell.listen(0, "127.0.0.1", r));
process.env.MAS_LETTER_BASE_URL = `http://127.0.0.1:${modell.address().port}/v1`;
test.after(() => modell.close());

const { blickSaeubern, genannteZaehne, meldungenZahl, mitAusschluessen, nieImKorrekturlauf, planKiLesen, planKiNachricht, zahlSatz } = await import("../src/hkp/planKi.js");
const { planKiBlick, planKiZug } = await import("../src/hkp/planKiZug.js");

const z = { ebene: "GOZ", zahn: "16", anzahl: 1, faktor: 2.3, betrag: 10, text: "x" };
const hkp = (hinweise, mehr = {}) => blickSaeubern({
  planart: "hkp", kann: ["schalter", "setze", "weg", "zahn"], ebenen: ["GOZ", "BEB"],
  positionen: [{ ...z, id: "gips", ebene: "BEB", nr: "0001", text: "Modell aus Gips" }, { ...z, id: "scan", ebene: "BEB", nr: "0009", text: "Modell digital" }],
  schalter: [
    { name: "abformung", text: "Abformung", wert: "konventionell", werte: ["konventionell", "digital"] },
    { name: "bonus", text: "Bonus", wert: 60, werte: [60, 70, 75] },
    { name: "haertefall", text: "Härtefall", wert: false },
    { name: "versorgungsart", text: "Versorgungsart", wert: "regel", werte: ["regel", "gleichartig", "andersartig"] },
    { name: "kronenmaterial", text: "Kronenmaterial", wert: "nem", werte: ["nem", "zirkon"] },
    { name: "reparatur.16", text: "Wiederherstellung an 16", wert: false },
    { name: "labor", text: "Labor", wert: "fremd", werte: ["fremd", "eigen"] },
  ],
  zahnfelder: [{ name: "befund", text: "Befund", werte: { "": "leer", f: "fehlt", kw: "Krone erneuern" } }],
  hinweise,
  ...mehr,
});
const korrektur = (blick, schritte, mehr = {}) => planKiLesen(JSON.stringify({ antwort: "a", pruefung: true, schritte, ...mehr }), blick);
const stellt = (name, wert) => ({ op: "schalter", name, wert });

test("Meldung mit abhilfe: das Feld erreicht das Modell, fremde Schalternamen fallen", () => {
  const b = hkp([{ stufe: "fehler", text: "Gipsmodell und digitales Modell zugleich", art: "ausschluss", ids: ["gips", "scan"], abhilfe: ["abformung", "gibt.es.nicht"] }]);
  assert.deepEqual(b.hinweise[0].abhilfe, ["abformung"]);
  const n = planKiNachricht({ text: "prüfe den Plan", blick: b });
  assert.match(n, /- \[fehler\] art=ausschluss ids=gips\(hand\),scan\(hand\) abhilfe=abformung: Gipsmodell/);
  // Nennt eine Meldung nur unbekannte Schalter, bleibt das Feld weg.
  assert.equal("abhilfe" in hkp([{ stufe: "fehler", text: "t", art: "rechnung", abhilfe: ["fremd"] }]).hinweise[0], false);
});

test("Korrekturlauf: ein Schalter nur, wenn eine Meldung ihn als Abhilfe nennt", () => {
  const b = hkp([{ stufe: "fehler", text: "Die Abformung passt nicht zum Modell", art: "rechnung", abhilfe: ["abformung"] }]);
  const r = korrektur(b, [stellt("abformung", "digital"), stellt("labor", "eigen")]);
  assert.deepEqual(r.schritte, [stellt("abformung", "digital")]);
  assert.deepEqual(r.verworfen, ["schalter ohne Abhilfe einer Meldung"]);
  // Eine Meldung der Rechnung ohne abhilfe ist kein Auftrag für irgendeinen Schalter.
  const ohne = hkp([{ stufe: "warnung", text: "Der Zuschuss ist niedriger als erwartet", art: "rechnung" }]);
  assert.deepEqual(korrektur(ohne, [stellt("abformung", "digital"), stellt("labor", "eigen")]).schritte, []);
});

test("Korrekturlauf: Bonus, Härtefall, Versorgungsart, Kronenmaterial und Wiederherstellungen stellt er nie", () => {
  const nie = ["bonus", "haertefall", "versorgungsart", "kronenmaterial", "reparatur.16"];
  for (const name of [...nie, "kronenDazu", "bruecke", "zielEigenanteil", "zielbetrag"]) assert.equal(nieImKorrekturlauf(name), true, name);
  assert.equal(nieImKorrekturlauf("abformung"), false);
  // Auch dann nicht, wenn eine Meldung sie als Abhilfe nennt oder die Praxis entschieden hat.
  const b = hkp([
    { stufe: "fehler", text: "Zuschuss stimmt nicht", art: "rechnung", abhilfe: nie },
    { stufe: "fehler", text: "A und B schliessen sich aus", art: "ausschluss", ids: ["gips", "scan"] },
  ]);
  const schritte = [stellt("bonus", 75), stellt("haertefall", true), stellt("versorgungsart", "gleichartig"), stellt("kronenmaterial", "zirkon"), stellt("reparatur.16", true)];
  for (const mehr of [{}, { entschieden: true }]) {
    const r = korrektur(b, schritte, mehr);
    assert.deepEqual(r.schritte, []);
    assert.deepEqual(r.verworfen, Array(5).fill("schalter nie im Korrekturlauf"));
  }
  // Außerhalb des Korrekturlaufs bleibt der Auftrag des Arztes ("Bonus auf 75") unberührt.
  const frei = planKiLesen(JSON.stringify({ antwort: "a", pruefung: false, schritte: [stellt("bonus", 75)] }), b);
  assert.deepEqual(frei.schritte, [stellt("bonus", 75)]);
});

test("Korrekturlauf: bei Ausschluss gilt die Abhilfe erst, wenn die Praxis entschieden hat", () => {
  const b = hkp([{ stufe: "fehler", text: "Gipsmodell und digitales Modell zugleich", art: "ausschluss", ids: ["gips", "scan"], abhilfe: ["abformung"] }]);
  const vor = korrektur(b, [stellt("abformung", "digital")]);
  assert.deepEqual(vor.schritte, []);
  assert.match(vor.frage, /Hier entscheiden Sie: Gipsmodell und digitales Modell zugleich\./);
  const nach = korrektur(b, [stellt("abformung", "digital")], { entschieden: true });
  assert.deepEqual(nach.schritte, [stellt("abformung", "digital")]);
  assert.equal(nach.frage, "");
});

test("Der Aufrufer legt den Korrekturlauf fest; das Modell kann ihn nicht abschalten", () => {
  const b = hkp([{ stufe: "warnung", text: "w", art: "rechnung" }]);
  const roh = JSON.stringify({ antwort: "a", pruefung: false, schritte: [stellt("bonus", 75), stellt("labor", "eigen")] });
  assert.equal(planKiLesen(roh, b).schritte.length, 2);
  const r = planKiLesen(roh, b, { korrektur: true });
  assert.equal(r.pruefung, true);
  assert.deepEqual(r.schritte, []);
  assert.match(planKiNachricht({ text: "x", blick: b, korrektur: true }), /KORREKTURLAUF: Der Aufrufer hat das Prüfen und Korrigieren dieses Plans verlangt/);
  assert.doesNotMatch(planKiNachricht({ text: "x", blick: b }), /KORREKTURLAUF:/);
});

test("Schritt zahn: nur an einem Zahn, dessen Nummer der Arzt genannt hat", () => {
  const b = hkp([]);
  const mit = (text, verlauf, zaehne, mehr = {}) => planKiLesen(
    JSON.stringify({ antwort: "a", pruefung: false, schritte: zaehne.map((zahn) => ({ op: "zahn", zahn, felder: { befund: "f" } })), ...mehr }), b, { text, verlauf });
  const zaehne = (r) => r.schritte.map((s) => s.zahn);
  // Der genannte Zahn bleibt, der dazuerfundene fällt mit einem Grund für den zweiten Versuch.
  const r = mit("Zahn 16 fehlt", [], ["16", "26"]);
  assert.deepEqual(zaehne(r), ["16"]);
  assert.deepEqual(r.verworfen, ["zahn nicht genannt"]);
  assert.match(r.gruende[0], /an 26: Diesen Zahn hat der Arzt nicht genannt/);
  // Ohne Zahnnummer im Satz kein Schritt, auch wenn das Modell einen ganzen Kiefer füllt.
  assert.deepEqual(zaehne(mit("Der Oberkiefer ist zahnlos", [], ["18", "17", "16"])), []);
  // Früher vom Arzt genannte Zähne zählen, die Antworten der Zeile nicht.
  assert.deepEqual(zaehne(mit("der fehlt auch", [{ wer: "ich", text: "Krone auf 36" }, { wer: "clara", text: "An 46 steht nichts." }], ["36", "46"])), ["36"]);
  // Zwei nacheinander genannte Zähne eines Kiefers nennen auch die Zähne dazwischen.
  assert.deepEqual(zaehne(mit("Brücke von 14 auf 16", [], ["14", "15", "16", "17"])), ["14", "15", "16"]);
  assert.deepEqual(zaehne(mit("18 bis 28 fehlen", [], ["18", "11", "21", "28", "38"])), ["18", "11", "21", "28"]);
  // Über die Kiefergrenze gibt es kein Dazwischen.
  assert.deepEqual([...genannteZaehne("16 und 46")].sort(), ["16", "46"]);
  // Ohne Satz (ältere Aufrufer von planKiLesen) und mit dem Notaus gilt die Prüfung nicht.
  assert.deepEqual(planKiLesen(JSON.stringify({ antwort: "a", pruefung: false, schritte: [{ op: "zahn", zahn: "26", felder: { befund: "f" } }] }), b).schritte.length, 1);
  process.env.MAS_PLAN_KI_ZAHN_HERKUNFT = "0";
  try { assert.deepEqual(zaehne(mit("Der Oberkiefer ist zahnlos", [], ["18"])), ["18"]); } finally { delete process.env.MAS_PLAN_KI_ZAHN_HERKUNFT; }
});

test("Ausschlüsse kommen auf beiden Wegen als Meldung mit Art und betroffenen Zeilen an, nie doppelt", () => {
  const roh = {
    planart: "privat-impl", kann: ["weg"], ebenen: ["GOZ"],
    positionen: [{ ...z, id: "a", nr: "9130" }, { ...z, id: "b", nr: "9100" }, { ...z, id: "c", nr: "9010" }],
    hinweise: [{ stufe: "info", text: "Hinweis der Rechnung", art: "rechnung" }],
  };
  const b = planKiBlick(roh);
  const aus = b.hinweise.filter((h) => h.art === "ausschluss");
  assert.equal(aus.length, 1);
  assert.equal(aus[0].stufe, "fehler");
  assert.deepEqual(aus[0].ids, ["a", "b"]);
  assert.deepEqual(meldungenZahl(b), { fehler: 1, warnungen: 0, hinweise: 1 });
  // Bringt der offene Plan die Meldung schon mit (Prüfmodul), bleibt es bei der einen.
  const nochmal = mitAusschluessen(b);
  assert.equal(nochmal.hinweise.filter((h) => h.art === "ausschluss").length, 1);
  assert.equal(nochmal, b);
  // Ohne Ausschluss bleibt der Blick, wie er war.
  const ohne = blickSaeubern({ ...roh, positionen: [roh.positionen[2]] });
  assert.equal(mitAusschluessen(ohne), ohne);
});

test("ZÄHLUNG: die Zahl der Meldungen steht vom Programm gezählt in der Nachricht", () => {
  const b = hkp([
    { stufe: "fehler", text: "f1", art: "rechnung" }, { stufe: "fehler", text: "f2", art: "rechnung" },
    { stufe: "warnung", text: "w", art: "rechnung" }, { stufe: "info", text: "i", art: "rechnung" },
  ]);
  assert.deepEqual(meldungenZahl(b), { fehler: 2, warnungen: 1, hinweise: 1 });
  assert.equal(zahlSatz(meldungenZahl(b)), "2 Fehler, 1 Warnung und 1 Hinweis");
  assert.match(planKiNachricht({ text: "x", blick: b }), /ZÄHLUNG \(vom Programm aus PRÜFHINWEISE gezählt, verbindlich\): 2 Fehler, 1 Warnung und 1 Hinweis\./);
  assert.match(planKiNachricht({ text: "x", blick: hkp([]) }), /ZÄHLUNG[^\n]*: 0 Fehler, 0 Warnungen und 0 Hinweise\./);
});

test("planKiZug: Korrekturlauf vom Aufrufer, gezählter Stand statt der Zusage des Modells", async () => {
  const blick = {
    planart: "hkp", kann: ["schalter"], ebenen: ["BEB"],
    positionen: [{ ...z, id: "gips", ebene: "BEB", nr: "0001" }],
    schalter: [{ name: "bonus", text: "Bonus", wert: 60, werte: [60, 70, 75] }, { name: "abformung", text: "Abformung", wert: "konventionell", werte: ["konventionell", "digital"] }],
    hinweise: [{ stufe: "fehler", text: "Der Zuschuss passt nicht zum Befund", art: "rechnung" }, { stufe: "warnung", text: "Labor ohne Preis", art: "rechnung" }],
  };
  // Das Modell meldet keinen Korrekturlauf, behauptet einen fehlerfreien Plan und will den Bonus stellen.
  naechste = JSON.stringify({ art: "aenderung", aendert: true, pruefung: false, antwort: "Der Plan ist jetzt in Ordnung.", schritte: [stellt("bonus", 75)] });
  const r = await planKiZug({ text: "Plan prüfen", blick, korrektur: true });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.pruefung, true);
  assert.deepEqual(r.schritte, []);
  assert.deepEqual(r.offen, { fehler: 1, warnungen: 1, hinweise: 0 });
  assert.doesNotMatch(r.antwort, /in Ordnung/);
  assert.match(r.antwort, /Das Prüfmodul meldet an diesem Plan 1 Fehler, 1 Warnung und 0 Hinweise\./);
  assert.match(gesendet.at(-1).messages.at(-1).content, /KORREKTURLAUF:/);
  // Ohne die Festlegung des Aufrufers gilt, was das Modell meldet: ein gewöhnlicher Auftrag bleibt möglich.
  naechste = JSON.stringify({ art: "aenderung", aendert: true, pruefung: false, antwort: "Ich stelle den Bonus auf 75 Prozent.", schritte: [stellt("bonus", 75)] });
  const frei = await planKiZug({ text: "Bonus auf 75", blick });
  assert.deepEqual(frei.schritte, [stellt("bonus", 75)]);
  assert.equal(frei.pruefung, false);
  assert.equal(frei.art, "aenderung");
  assert.deepEqual(frei.offen, { fehler: 1, warnungen: 1, hinweise: 0 });
});

test("planKiZug: ein Zahn, den der Arzt nicht genannt hat, wird nicht geändert", async () => {
  const blick = { planart: "hkp", kann: ["zahn"], positionen: [], schalter: [], hinweise: [], zahnfelder: [{ name: "befund", text: "Befund", werte: { "": "leer", f: "fehlt" } }] };
  naechste = JSON.stringify({ art: "aenderung", aendert: true, pruefung: false, antwort: "Ich trage 16 und 26 als fehlend ein.", schritte: [{ op: "zahn", zahn: "16", felder: { befund: "f" } }, { op: "zahn", zahn: "26", felder: { befund: "f" } }] });
  const r = await planKiZug({ text: "16 fehlt", blick });
  assert.deepEqual(r.schritte, [{ op: "zahn", zahn: "16", felder: { befund: "f" } }]);
  assert.equal(r.verworfen, 1);
});
