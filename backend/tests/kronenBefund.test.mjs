// Antwort auf die Frage der Engine nach der Kronenbedürftigkeit: als Feld zahnbefund oder aus dem Satz der Versorgung.
import test from "node:test";
import assert from "node:assert/strict";

const E = await import("../src/vendor/hkp-engine.mjs");
const { kronenBefundAntwort, kronenBefundAuswahl, rueckfrageMerken, zahnBefundFeld } = await import("../src/hkp/mitdenken.js");

const kuerzel = Object.keys(E.BEFUND_KUERZEL || {});
const antwort = (x) => kronenBefundAntwort({ kuerzel, lesen: E.befundVerstehen, befundTeil: E.befundAusAuftrag, ...x });

test("zahnbefund als Feld: Text oder Objekt, nur Zahnnummern mit bekanntem Kürzel", () => {
  assert.deepEqual(zahnBefundFeld("16 kw, 26 ww", kuerzel), { 16: "kw", 26: "ww" });
  assert.deepEqual(zahnBefundFeld({ 16: "KW", 26: " ww " }, kuerzel), { 16: "kw", 26: "ww" });
  assert.deepEqual(zahnBefundFeld(["16 kw", "11: ww"], kuerzel), { 16: "kw", 11: "ww" });
  assert.deepEqual(zahnBefundFeld("16 kaputt, 99 kw, kw", kuerzel), {});
  assert.deepEqual(zahnBefundFeld("", kuerzel), {});
  assert.deepEqual(zahnBefundFeld(null, kuerzel), {});
  assert.deepEqual(zahnBefundFeld("16 kw", []), {}, "ohne Kürzelliste zählt nichts");
});

test("Antwort gilt nur den Zähnen, nach denen die Engine fragt; das Feld geht dem Satz vor", () => {
  assert.deepEqual(antwort({ feld: "16 kw, 26 ww", satz: "Krone auf 16", zaehne: ["16"] }), { 16: "kw" });
  assert.deepEqual(antwort({ feld: "26 ww", satz: "Krone auf 16", zaehne: ["16"] }), {});
  assert.deepEqual(antwort({ feld: "16 ww", satz: "Krone 16 Keramik, erneuerungsbedürftig", zaehne: ["16"] }), { 16: "ww" });
});

test("Antwort im Satz der Versorgung: die Engine liest den Befundteil; ohne Zahnnummer gilt er den gefragten Zähnen", () => {
  assert.deepEqual(antwort({ satz: "Krone 16 Keramik, erneuerungsbedürftig", zaehne: ["16"] }), { 16: "kw" });
  assert.deepEqual(antwort({ satz: "Krone auf 16, 16 überkronungsbedürftig", zaehne: ["16"] }), { 16: "ww" });
  assert.deepEqual(antwort({ satz: "Kronen auf 11 und 21, erneuerungsbedürftig", zaehne: ["11", "21"] }), { 11: "kw", 21: "kw" });
  assert.deepEqual(antwort({ satz: "Krone auf 16 über die Kasse", zaehne: ["16"] }), {}, "ohne Antwort kein Befund");
  assert.deepEqual(antwort({ satz: "Krone auf 16, 26 erneuerungsbedürftig", zaehne: ["16"] }), {}, "Befund an einem anderen Zahn zählt nicht");
});

test("Auswahl und gemerkte Anweisung nennen das Feld und beide Werte", () => {
  assert.deepEqual(kronenBefundAuswahl(["16"]), {
    frage: "Ist 16 überkronungsbedürftig, oder ist die Krone erneuerungsbedürftig?",
    punkte: ["überkronungsbedürftig", "Krone erneuerungsbedürftig"], mehrere: false, feld: "zahnbefund", werte: ["16 ww", "16 kw"],
  });
  assert.deepEqual(kronenBefundAuswahl(["11", "21"]).werte, ["11 ww, 21 ww", "11 kw, 21 kw"]);
  const merken = rueckfrageMerken("krone_befund", ["16"]);
  assert.match(merken, /zahnbefund="16 ww" \(überkronungsbedürftig\)/);
  assert.match(merken, /zahnbefund="16 kw" \(Krone erneuerungsbedürftig\)/);
});
