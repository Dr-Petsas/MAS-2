import { test } from "node:test";
import assert from "node:assert/strict";
import { planPruefen, versorgungAus } from "../src/hkp/planPruefen.js";
import { optimieren } from "../src/hkp/optimieren.js";

test("Pruefgespraech: Fakten je Plan aus PlanR-Inhalt und Tutor-Engine, kurze Namen", () => {
  const plaene = [
    { kennung: "a", planart: "Kostenvoranschlag Implantologie", betrag: 3120.5, inhalt: "Versorgung laut Plan: Implantat an 37\nPositionen: 9010 Implantat (Zahn 37)" },
    { kennung: "b", planart: "Kostenvoranschlag Kons", betrag: 410, inhalt: "Versorgung laut Plan: Kompositfüllung dreiflächig an 26" },
    { kennung: "c", planart: "Kostenvoranschlag Kons", betrag: 99, inhalt: "Positionen: 2050" },
  ];
  const r = planPruefen(plaene, { optimieren });
  assert.deepEqual(r.map((p) => p.name), ["Implantatplan", "Kons-Plan", "Kons-Plan 2"]);
  assert.equal(r[0].betragText, "3120,50 €");
  assert.ok(r[1].rechnung.some((z) => /Faktor 3,5/.test(z.text)), JSON.stringify(r[1].rechnung));
  assert.ok(r[1].rechnung.some((z) => z.quelle), "Regeln tragen ihre Quelle");
  assert.ok(r[2].hinweis && !r[2].rechnung.length, "ohne Versorgung: nichts erfinden");
  assert.equal(versorgungAus("x\nVersorgung laut Plan: Krone an 37"), "Krone an 37");
});

test("Pruefgespraech: Engine-Fehler wird Hinweis, kein Absturz", () => {
  const r = planPruefen([{ kennung: "a", planart: "Implantologie", inhalt: "Versorgung laut Plan: xyz" }], { optimieren: () => { throw new Error("x"); } });
  assert.equal(r[0].rechnung.length, 0);
  assert.ok(r[0].hinweis);
});

test("kurzName: PAR, HKP, KFO und Kons erkannt (Wortgrenze war ein Steuerzeichen)", async () => {
  const { kurzName } = await import("../src/mail/planMail.js");
  assert.equal(kurzName({ planart: "Kostenvoranschlag Kons" }), "Kons-Plan");
  assert.equal(kurzName({ planart: "PAR-Behandlung" }), "PAR-Plan");
  assert.equal(kurzName({ planart: "HKP" }), "HKP");
  assert.equal(kurzName({ planart: "KFO" }), "KFO-Plan");
  assert.equal(kurzName({ planart: "Kostenvoranschlag Implantologie" }), "Implantatplan");
});
