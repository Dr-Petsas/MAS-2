// Kostenvoranschlag als PDF-Anhang (Michael 04.12.2026): Clara nimmt den Auftrag am Telefon an, Nadine schickt die
// E-Mail mit dem PDF. Hier ohne Firestore und ohne Sprachmodell: Anhang-Entscheidung (Modell als Attrappe),
// Tabelle aus der Engine-Rechnung und das PDF selbst. Erfundener Patient, keine echten Daten.
import test from "node:test";
import assert from "node:assert/strict";
import * as E from "../src/vendor/hkp-engine.mjs";
import { anhangAusAntwort, kvaAnhangGewuenscht, plaeneWaehlen, wahlAusAntwort } from "../src/mail/kvaAnhang.js";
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

test("Planwahl: Nummern des Modells, ungueltige fallen weg; ein Plan ohne Modell; Fehler heisst nachfragen", async () => {
  assert.deepEqual(wahlAusAntwort('{"plaene": [1, 3, 3, 9, "x"]}', 3), [1, 3]);
  assert.equal(wahlAusAntwort("keine Ahnung", 3), null);
  const plaene = [{ satz: "Heil- und Kostenplan vom 4.12." }, { satz: "PAR-Plan P-2 vom 12.11." }, { satz: "KFO-Kassenplan K-1 vom 3.10." }];
  let gesehen = "";
  const fn = async (msgs) => { gesehen = msgs[1].content; return { ok: true, text: '{"plaene": [1, 2]}' }; };
  assert.deepEqual(await plaeneWaehlen("Schick den HKP und den PAR-Plan", plaene, { chatFn: fn }), [0, 1]);
  assert.match(gesehen, /1\. Heil- und Kostenplan vom 4\.12\.\n2\. PAR-Plan/);
  assert.deepEqual(await plaeneWaehlen("egal", plaene.slice(0, 1), { chatFn: async () => { throw new Error("nicht fragen"); } }), [0]);
  assert.equal(await plaeneWaehlen("Schick alles", plaene, { chatFn: async () => ({ ok: false }) }), null);
});

test("Plaene eines Patienten: Kassen-HKP und PlanR-Plaene, verworfene fallen weg; PDF aus PlanR geprueft", async () => {
  process.env.PLANR_HKP_KEY ||= "k";
  const { _setzen, plaeneFuerAnhang, planPdfHolen } = await import("../src/hkp/planSprache.js");
  const aufrufe = [];
  _setzen({
    holen: async (url) => {
      aufrufe.push(String(url));
      const u = new URL(String(url));
      const body = u.pathname === "/api/intern/plaene"
        ? { ok: true, plaene: [
          { modul: "kassen-par", nummer: "PAR-2", patient: "Erika Probefall", betrag: 0, status: "entwurf", geaendert: "2026-11-12T10:00:00Z" },
          { modul: "privat-kfo", nummer: "KFO-1", patient: "Erika Probefall", betrag: 900, status: "verworfen", geaendert: "2026-10-03T10:00:00Z" },
          { modul: "privat-impl", nummer: "IMPL-7", patient: "Otto Andersfall", betrag: 3000, status: "entwurf", geaendert: "2026-12-01T10:00:00Z" },
        ] }
        : { ok: true, dateiname: "PAR-2.pdf", base64: "JVBERi0=", aktuell: u.searchParams.get("nummer") === "PAR-2" };
      return { ok: true, status: 200, json: async () => body };
    },
  });
  const d = {
    hkpListe: async () => [{ id: "h1", status: "wartet_auf_freigabe", planJson: "{}", patient: { firstName: "Erika", lastName: "Probefall" }, versorgungText: "Brücke", erstellt: "2026-12-04T09:00:00Z", summen: { eigenanteil: 539 } }],
    namePasst: (name, p) => (String(name).toLowerCase().includes(String(p.lastName).toLowerCase()) ? 1 : 0),
  };
  const r = await plaeneFuerAnhang("c1", { name: "Frau Probefall" }, d);
  assert.deepEqual(r.plaene.map((p) => p.kennung), ["hkp|h1", "kassen-par|PAR-2"]);
  assert.ok(r.plaene.every((p) => p.satz));
  const ohne = await plaeneFuerAnhang("c1", { name: "Niemand" }, d);
  assert.match(ohne.frage, /finde ich keinen Plan/);
  assert.deepEqual(await planPdfHolen("c1", "kassen-par", "PAR-2"), { ok: true, dateiname: "PAR-2.pdf", base64: "JVBERi0=" });
  assert.equal((await planPdfHolen("c1", "privat-impl", "IMPL-7")).ok, false);
  assert.ok(aufrufe.every((u) => u.includes("clientId=c1")));
  _setzen({});
});

test("PDF fehlt: PlanR baut es; meldet PlanR, dass der Bau noch läuft, fragt MAS einmal nach (Michael 09.12.2026)", async () => {
  process.env.PLANR_HKP_KEY ||= "k";
  const { _setzen, planPdfHolen } = await import("../src/hkp/planSprache.js");
  let n = 0;
  _setzen({
    holen: async () => {
      n += 1;
      return n === 1
        ? { ok: false, status: 409, json: async () => ({ ok: false, laeuft: true, meldung: "Das PDF wird gerade erstellt. Bitte in einem Moment noch einmal." }) }
        : { ok: true, status: 200, json: async () => ({ ok: true, dateiname: "IMPL-7.pdf", base64: "JVBERi0=", aktuell: true }) };
    },
  });
  assert.deepEqual(await planPdfHolen("c1", "privat-impl", "IMPL-7"), { ok: true, dateiname: "IMPL-7.pdf", base64: "JVBERi0=" });
  assert.equal(n, 2);
  n = 10;
  _setzen({ holen: async () => { n += 1; return { ok: false, status: 409, json: async () => ({ ok: false, meldung: "Im PDF steht eine andere Summe als im Plan." }) }; } });
  assert.equal((await planPdfHolen("c1", "privat-impl", "IMPL-7")).ok, false);
  assert.equal(n, 11, "ohne laeuft kein zweiter Versuch");
  _setzen({});
});

test("Plan per Mail: Inhalt jedes Plans aus der Sicht der KI-Zeile (Positionen zusammengefasst)", async () => {
  process.env.PLANR_HKP_KEY ||= "k";
  const { _setzen, plaeneFuerAnhang } = await import("../src/hkp/planSprache.js");
  _setzen({
    holen: async (url) => {
      const u = new URL(String(url));
      const body = u.pathname === "/api/intern/plaene"
        ? { ok: true, plaene: [{ modul: "privat-schiene", nummer: "S-3", patient: "Erika Probefall", betrag: 380, status: "entwurf", geaendert: "2026-12-01T10:00:00Z" }] }
        : { ok: true, plan: { x: 1 }, stand: 1, karte: { status: "entwurf", betrag: 380 } };
      return { ok: true, status: 200, json: async () => body };
    },
    engine: {
      MODULE_NAMEN: { "privat-schiene": "Kostenvoranschlag Schiene", hkp: "Heil- und Kostenplan" },
      blick: () => ({ positionen: [
        { id: "a", nr: "7000", text: "Aufbissbehelf mit adjustierter Oberfläche", zahn: "OK", anzahl: 1 },
        { id: "b", nr: "8000", text: "Klinische Funktionsanalyse", anzahl: 1 },
        { id: "c", nr: "0010", text: "Eingehende Untersuchung", anzahl: 1 },
      ], hinweise: [] }),
    },
  });
  const d = { namePasst: (n, p) => (p.lastName === "Probefall" ? 1 : 0), hkpListe: async () => [] };
  const r = await plaeneFuerAnhang("praxis", { name: "Erika Probefall", mitInhalt: true }, d);
  assert.equal(r.plaene.length, 1);
  assert.equal(r.plaene[0].planart, "Kostenvoranschlag Schiene");
  assert.match(r.plaene[0].inhalt, /7000 Aufbissbehelf mit adjustierter Oberfläche \(Zahn OK\)/);
  assert.match(r.plaene[0].inhalt, /8000 Klinische Funktionsanalyse/);
  const ohne = await plaeneFuerAnhang("praxis", { name: "Erika Probefall" }, d);
  assert.equal(ohne.plaene[0].inhalt, undefined);
  _setzen({});
});
