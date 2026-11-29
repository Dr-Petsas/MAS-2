// Tatsachen neben dem gesprochenen Satz: Beträge als Zahl, Satz in Ziffern, Auswahl als Liste, Frage mit Kennung.
import test from "node:test";
import assert from "node:assert/strict";
import { euroSprech, zahlWort, summenSatz } from "../src/hkp/sprech.js";
import { spanneSatz, reglerSatz } from "../src/hkp/zielpreis.js";
import { AUSFUEHRUNG_FRAGEN, ausfuehrungAuswahl, betraege, inSchrift, werkzeugAntwort, wortZahl } from "../src/hkp/werkzeugAntwort.js";

test("wortZahl ist die Umkehrung von zahlWort", () => {
  for (let n = 0; n <= 30000; n++) assert.equal(wortZahl(zahlWort(n)), n, `${n}: ${zahlWort(n)}`);
  for (const n of [99999, 100000, 101000, 121001, 300021, 999999, 500500, 111111, 201000, 81000]) assert.equal(wortZahl(zahlWort(n)), n, zahlWort(n));
  for (const w of ["und", "statt", "Euro", "", "hundert", "einundtausend", "tausendnull", "zweihundertnull"]) assert.equal(wortZahl(w), null, w);
});

test("inSchrift: Eurobeträge aus euroSprech werden Ziffern, der Rest des Satzes bleibt", () => {
  assert.equal(inSchrift(`Gesamtkosten ${euroSprech(2144.01)}, Festzuschuss ${euroSprech(1650.66)}, Eigenanteil ${euroSprech(493.35)}.`),
    "Gesamtkosten 2.144,01 €, Festzuschuss 1.650,66 €, Eigenanteil 493,35 €.");
  assert.equal(inSchrift(`Der Eigenanteil wäre dann ${euroSprech(800)} statt ${euroSprech(1)}. Soll ich das so ändern?`),
    "Der Eigenanteil wäre dann 800,00 € statt 1,00 €. Soll ich das so ändern?");
  assert.equal(inSchrift(spanneSatz({ min: 328.49, max: 2514.58 })), "Den Eigenanteil kann ich mit den Reglern zwischen 328,00 € und 2.515,00 € einstellen.");
  for (const betrag of [0.01, 0.99, 1, 1.01, 19.9, 20, 100, 999.99, 1000, 1000.5, 12345.67, 99999.99, 250000]) {
    const soll = `${betrag.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    assert.equal(inSchrift(`Summe ${euroSprech(betrag)}.`), `Summe ${soll}.`);
    assert.equal(inSchrift(`Summe ${euroSprech(betrag)} und mehr`), `Summe ${soll} und mehr`);
  }
});

test("inSchrift: Prozent und Faktor, andere Wörter bleiben stehen", () => {
  assert.equal(inSchrift("Angenommen habe ich Bonus sechzig Prozent."), "Angenommen habe ich Bonus 60 %.");
  const regler = reglerSatz({ ziel: 800, stand: { gozZusatzStufe: 0, honorarFaktor: 2.3, eigenKasseProzent: 80, eigenPrivatStufe: 0, eigenPrivatAufschlag: 0 } });
  const schrift = inSchrift(regler);
  assert.match(schrift, /Wunsch von 800,00 €/);
  assert.match(schrift, /GOZ-Faktor 2,3/);
  assert.match(schrift, /Eigenlabor Kasse 80 %/);
  assert.equal(inSchrift("Der Plan für Herrn Euro ist angelegt. Zwei Kronen auf 16 und 17."), "Der Plan für Herrn Euro ist angelegt. Zwei Kronen auf 16 und 17.");
  assert.equal(inSchrift(""), "");
});

test("betraege: nur bekannte Felder, als Zahl mit zwei Stellen", () => {
  assert.deepEqual(betraege({ gesamt: 2144.006, festzuschuss: "1650.66", eigenanteil: 493.35, kassenanteilX: 3, fremd: "x", eigenanteilVon: undefined }),
    { gesamt: 2144.01, festzuschuss: 1650.66, eigenanteil: 493.35 });
  assert.deepEqual(betraege({ teile: [{ planart: "impl", summe: 1200 }, { planart: "kasse", gesamt: 900, eigenanteil: 400 }, { planart: "leer" }] }),
    { teile: [{ planart: "impl", summe: 1200 }, { planart: "kasse", gesamt: 900, eigenanteil: 400 }] });
});

test("Ausführung: der gesprochene Satz und die Auswahlpunkte kommen aus einer Quelle", () => {
  const a = ausfuehrungAuswahl(["werkstoff", "abformung", "labor", "implantatSystem"]);
  assert.deepEqual(a.map((x) => x.frage), [AUSFUEHRUNG_FRAGEN.werkstoff.frage, AUSFUEHRUNG_FRAGEN.verblendung.frage, AUSFUEHRUNG_FRAGEN.abformung.frage, AUSFUEHRUNG_FRAGEN.labor.frage]);
  assert.deepEqual(a[0].punkte, ["Nichtedelmetall", "Zirkon", "Presskeramik", "Gold"]);
  assert.ok(a.every((x) => x.mehrere === false));
  assert.deepEqual(ausfuehrungAuswahl(["werkstoff"], { nurTeleskope: true })[0].punkte, ["Nichtedelmetall", "Gold"]);
  assert.deepEqual(ausfuehrungAuswahl(["implantatSystem"]), []);
});

test("werkzeugAntwort: Satz bleibt, Schrift, Kennung und Auswahl kommen dazu", () => {
  const satz = `Teleskop-HKP für Herrn Probe. ${summenSatz({ gesamt: 2144.01, festzuschuss: 1650.66, eigenanteil: 493.35 })}. Anlegen?`;
  const a = werkzeugAntwort({ ok: true, rueckfrage: "freigabe", message: satz, betraege: { gesamt: 2144.01, festzuschuss: 1650.66, eigenanteil: 493.35, zuschussProzent: 70 } });
  assert.equal(a.message, satz);
  assert.equal(a.text, "Teleskop-HKP für Herrn Probe. Gesamtkosten 2.144,01 €, Festzuschuss 1.650,66 €, Eigenanteil 493,35 €. Anlegen?");
  assert.deepEqual(a.betraege, { gesamt: 2144.01, festzuschuss: 1650.66, eigenanteil: 493.35, zuschussProzent: 70 });
  assert.deepEqual(a.auswahl, []);

  const planart = werkzeugAntwort({ ok: false, fehlt: "planart", message: "Welche Planart: …?" });
  assert.equal(planart.rueckfrage, "planart");
  assert.equal(planart.fehlt, "planart");
  assert.deepEqual(planart.auswahl[0].werte, ["kasse", "privat", "impl", "kons", "mkv", "schiene"]);
  assert.equal(planart.auswahl[0].punkte.length, 6);

  const versorgung = werkzeugAntwort({ ok: false, fehlt: "versorgung", message: "Welche Versorgung soll ich rechnen?" });
  assert.equal(versorgung.rueckfrage, "versorgung");
  assert.deepEqual(versorgung.auswahl, []);

  const wahl = werkzeugAntwort({ ok: true, message: "Für Herrn Probe gibt es 2 HKPs: … Welchen meinen Sie?", hkpAuswahl: ["a", "b"] });
  assert.equal(wahl.rueckfrage, "hkp_wahl");

  const ohneFrage = werkzeugAntwort({ ok: true, geaendert: true, message: "Erledigt." });
  assert.equal("rueckfrage" in ohneFrage, false);
  assert.equal("auswahl" in ohneFrage, false);
  assert.deepEqual(werkzeugAntwort({ error: "x" }), { error: "x" });
});

test("werkzeugAntwort: merken wie bisher, getrennt nur auf Verlangen des Aufrufers", () => {
  const roh = { ok: true, rueckfrage: "engine", message: "Laut Befund ist 47 noch vorhanden.", befundstand: "Befundstand, nicht sprechen: 47 vorhanden", anweisung: "Offene Rückfrage zu den Zähnen 47, nicht sprechen: …" };
  const alt = werkzeugAntwort(roh);
  assert.equal(alt.merken, "Befundstand, nicht sprechen: 47 vorhanden\nOffene Rückfrage zu den Zähnen 47, nicht sprechen: …");
  assert.equal("anweisung" in alt, false);
  assert.equal("befundstand" in alt, false);
  const neu = werkzeugAntwort(roh, { merkenGetrennt: true });
  assert.equal(neu.merken, "Befundstand, nicht sprechen: 47 vorhanden");
  assert.equal(neu.anweisung, "Offene Rückfrage zu den Zähnen 47, nicht sprechen: …");
  const nurAnweisung = werkzeugAntwort({ ok: true, message: "x", anweisung: "Nicht noch einmal planart impl." }, { merkenGetrennt: true });
  assert.equal("merken" in nurAnweisung, false);
  assert.equal(nurAnweisung.anweisung, "Nicht noch einmal planart impl.");
});
