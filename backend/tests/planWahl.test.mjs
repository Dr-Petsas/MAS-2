// Plan mit der Wahl aus der Optimierungsberatung (04.12.2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { optimieren } from "../src/hkp/optimieren.js";
import { entwurfMitWahl, wahlNorm } from "../src/hkp/planWahl.js";

const pat = { patient: { name: "Test", vorname: "Tina" } };

test("Optimierung liefert waehlbare Varianten und Exoten mit id", () => {
  const o = optimieren({ versorgung: "Kompositfüllung 36 mod", art: "privat" });
  assert.equal(o.optionen.planart, "kons");
  assert.deepEqual(o.optionen.varianten.hoch, { faktor: 3.5, stufe: 3 });
  assert.ok(o.optionen.extras.some((x) => x.id === "polieren" && x.nr === "GOZ 2130"));
});

test("Kons: Faktor, Stufe und Exoten stehen im Plan und in der Summe", () => {
  const ohne = entwurfMitWahl("kons", "Kompositfüllung 36 mod privat", {}, pat, { faktor: 2.3, stufe: 1 });
  const mit = entwurfMitWahl("kons", "Kompositfüllung 36 mod privat", {}, pat, { faktor: 3.5, stufe: 3, zusatz: ["polieren", "unbekannt"] });
  assert.equal(mit.status, "ok");
  assert.ok(mit.zusammenfassung.summe > ohne.zusammenfassung.summe);
  assert.deepEqual(mit.ablagePlan.regler.faktor, 3.5);
  assert.ok(mit.ablagePlan.zaehne["36"].zusatz.includes("polieren"));
  assert.match(mit.hinweise[0], /Faktor 3,5/);
  assert.ok(mit.hinweise.some((h) => /unbekannt passt nicht/.test(h)));
});

test("Kons: Befundkonflikt bleibt eine Rueckfrage", () => {
  const r = entwurfMitWahl("kons", "Kompositfüllung 36 mod privat", { 36: "f" }, pat, { faktor: 3.5 });
  assert.equal(r.status, "rueckfrage");
});

test("Implantat: Tipps aus der Beratung kommen in den Plan, das Regelwerk entscheidet", () => {
  const v = "Implantat 16 mit externem Sinuslift und Bio-Oss";
  const o = optimieren({ versorgung: v, bereich: "implantat" });
  const tipps = o.optionen.extras.filter((x) => x.art === "tipp").map((x) => x.id);
  assert.ok(tipps.includes("blockEntnahme"));
  const r = entwurfMitWahl("impl", v, {}, pat, { begleitStufe: 4, tipps });
  assert.equal(r.status, "ok");
  assert.ok(r.rechnung.honorarGoz.some((z) => z.nr === "9140"));
  assert.equal(r.ablagePlan.regler.begleitStufe, 4);
});

test("Ohne brauchbare Wahl: alter Weg (null)", () => {
  assert.equal(wahlNorm({ faktor: 9 }), null);
  assert.equal(entwurfMitWahl("kons", "x", {}, pat, null), null);
  assert.equal(entwurfMitWahl("mkv", "Füllung 36 mod", {}, pat, { faktor: 3.5 }), null);
});

// Zahnersatz und Schiene (05.12.2026): die Wahl aus dem Tutor geht in die Regler des Planers.
import * as E from "../src/vendor/hkp-engine.mjs";
import * as P from "../src/vendor/privat-ze-engine.mjs";
import { kasseMitWahl, privatMitWahl, schieneMitWahl } from "../src/hkp/planWahl.js";
import { musterBefundZe } from "../src/hkp/tutorZe.js";

test("Tutor Zahnersatz liefert Varianten und Stufen als Extras", () => {
  const o = optimieren({ versorgung: "Krone 36 vollverblendet", bereich: "zahnersatz", art: "beide" });
  assert.ok(o.optionen.varianten.alle.zusatzStufe > 0 && o.optionen.varianten.alle.gozStufe > 0);
  assert.equal(o.optionen.varianten.hoch.faktor, 3.5);
  assert.ok(o.optionen.extras.some((x) => x.id.startsWith("kasse-stufe-")));
});

test("Kasse: Zusatzstufe und Faktor stehen im Plan, Eigenanteil steigt", () => {
  const v = "Krone 36 vollverblendet";
  const r = E.hkpEntwurf(v, musterBefundZe(v), {});
  const m = kasseMitWahl(r, { zusatzStufe: 7, faktor: 3.5 }, {});
  assert.ok(m.ergebnis.summen.eigenanteil > r.ergebnis.summen.eigenanteil);
  assert.equal(m.plan.einstellungen.gozZusatzStufe, 7);
  assert.match(m.wahlSatz, /Faktor 3,5/);
  assert.equal(kasseMitWahl(r, { zusatz: ["x"] }, {}), null);
  // Extra-Kennung: die hoechste Stufe gilt
  assert.equal(kasseMitWahl(r, { extras: ["kasse-stufe-2", "kasse-stufe-4"] }, {}).plan.einstellungen.gozZusatzStufe, 4);
});

test("Privat: GOZ-Stufe, Faktor und Labor im Regler", () => {
  const v = "Krone 36 vollverblendet";
  const r = P.privatZeEntwurf(v, musterBefundZe(v), {});
  const m = privatMitWahl(r, { gozStufe: 5, faktor: 3.5, extras: ["labor-2"] });
  assert.equal(m.plan.regler.gozStufe, 5);
  assert.equal(m.plan.regler.laborStufe, 2);
  assert.ok(m.kalkulation.gesamt > r.kalkulation.gesamt);
});

test("Schiene: Vorlagen aus dem Tutor kommen dazu, Faktor in die Engine", () => {
  const o = optimieren({ bereich: "schiene", schienen: "michigan" });
  assert.ok(o.optionen.extras.some((x) => x.id === "vorlage-fal"));
  const s = schieneMitWahl({ vorlagen: ["michigan"], abformung: "" }, { faktor: 3.5, extras: ["vorlage-fal", "vorlage-gibtsnicht"] }, (id) => id !== "gibtsnicht");
  assert.deepEqual(s.auftrag.vorlagen, ["michigan", "fal"]);
  assert.equal(s.einstellungen.faktor, 3.5);
});
