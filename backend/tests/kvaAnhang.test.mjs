// Kostenvoranschlag als PDF-Anhang (Michael 04.12.2026): Clara nimmt den Auftrag am Telefon an, Nadine schickt die
// E-Mail mit dem PDF. Hier ohne Firestore und ohne Sprachmodell: Anhang-Entscheidung (Modell als Attrappe),
// Tabelle aus der Engine-Rechnung und das PDF selbst. Erfundener Patient, keine echten Daten.
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../src/vendor/hkp-engine.mjs";
import { anhangAusAntwort, kvaAnhangGewuenscht } from "../src/mail/kvaAnhang.js";
import { kvaDateiname, kvaPdfBauen, kvaTabelle, kvaTitel } from "../src/hkp/kvaPdf.js";

const antwort = (text) => async () => ({ ok: true, text });

test("Antwort des Modells: JSON mit anhang, auch hinter Denkblock und Codezaun", () => {
  assert.equal(anhangAusAntwort('{"anhang": true}'), true);
  assert.equal(anhangAusAntwort('<think>hm</think>```json\n{"anhang": false}\n```'), false);
  assert.equal(anhangAusAntwort("ja"), null);
  assert.equal(anhangAusAntwort('{"anhang": "ja"}'), null);
});

test("Anhang nur bei klarem Ja des Modells; Fehler und Notaus heissen kein Anhang", async () => {
  assert.equal(await kvaAnhangGewuenscht("Schick Herrn Test den Kostenvoranschlag", { chatFn: antwort('{"anhang": true}') }), true);
  assert.equal(await kvaAnhangGewuenscht("Erinnere ihn an den Termin", { chatFn: antwort('{"anhang": false}') }), false);
  assert.equal(await kvaAnhangGewuenscht("Schick den Plan", { chatFn: async () => ({ ok: false, reason: "llm_timeout" }) }), false);
  assert.equal(await kvaAnhangGewuenscht("Schick den Plan", { chatFn: async () => { throw new Error("weg"); } }), false);
  assert.equal(await kvaAnhangGewuenscht("", { chatFn: antwort('{"anhang": true}') }), false);
  process.env.MAS_KVA_ANHANG = "0";
  try {
    assert.equal(await kvaAnhangGewuenscht("Schick den Kostenvoranschlag", { chatFn: antwort('{"anhang": true}') }), false);
  } finally {
    delete process.env.MAS_KVA_ANHANG;
  }
});

const entwurf = E.hkpEntwurf("Brücke von 14 auf 16", { 14: "ww", 15: "f", 16: "ww" }, { patient: { vorname: "Erika", name: "Probefall" } },
  { preislisten: [], eigen: [], fremd: [] });
const HKP = { patient: { label: "Erika Probefall", birthDate: "1965-02-11" }, versorgungText: "Brücke", kiefer: "OK", erstellt: "2026-12-04T09:00:00Z" };

test("Tabelle: jede Position mit Betrag, Summen wie die Engine, ohne interne Anmerkungen", () => {
  assert.equal(entwurf.status, "ok");
  const t = kvaTabelle(entwurf.ergebnis);
  const s = entwurf.ergebnis.summen;
  assert.equal(t.zeilen.length, entwurf.ergebnis.positionen.length);
  assert.ok(t.zeilen.every((z) => z.length === 5 && /€$/.test(z[4])));
  assert.ok(t.zeilen.every((z) => !/Katalog der Praxis/.test(z[2])));
  const wert = (text) => t.summen.find((x) => x.text === text)?.wert;
  const euro = (x) => `${x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  assert.equal(wert("Gesamtkosten"), euro(s.gesamt));
  assert.equal(wert("Voraussichtlicher Eigenanteil"), euro(s.eigenanteil));
  assert.equal(wert("Zahnärztliches Honorar"), euro(s.bemaHonorar + s.gozHonorar));
  assert.ok(Math.abs(s.bemaHonorar + s.gozHonorar + s.materialUndLabor - s.gesamt) < 0.02);
});

test("PDF: gueltig, mit Patient, Titel und Eigenanteil; Dateiname ohne Umlaute", async () => {
  const buf = await kvaPdfBauen(HKP, entwurf.ergebnis, { settings: { senderName: "Testpraxis" } });
  assert.equal(buf.subarray(0, 4).toString("latin1"), "%PDF");
  const { PDFParse } = await import("pdf-parse");
  const text = (await new PDFParse({ data: buf }).getText()).text;
  assert.match(text, /Kostenvoranschlag: Brücke im Oberkiefer/);
  assert.match(text, /Erika Probefall \(geb\. 11\.02\.1965\)/);
  assert.match(text, /Voraussichtlicher Eigenanteil/);
  assert.equal(kvaTitel(HKP), "Brücke im Oberkiefer");
  assert.equal(kvaDateiname({ ...HKP, patient: { label: "Jörg Müller" } }), "Kostenvoranschlag-Muller-2026-12-04.pdf");
});
