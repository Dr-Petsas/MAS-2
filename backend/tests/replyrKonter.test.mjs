// Kuerzungen kontern aus dem ReplyR-Wissen (04.12.2026). Aufruf: node tests/replyrKonter.test.mjs
import assert from "node:assert/strict";
const { konter, gebuehrNorm, zitierbar, passt, einwandListe, wissenLaden, zitat } = await import("../src/clara/replyr/konter.js");
const w = wissenLaden();
let n = 0; const t = (name, f) => { f(); n++; console.log("  ok -", name); };

t("Wissen geladen", () => { assert.equal(einwandListe().length, 41); assert.ok(w.nachId.size > 700); });
t("Rueckfragen: Kostentraeger, Land, Grund", () => {
  assert.equal(konter({}).grund, "kostentraeger");
  assert.equal(konter({ kostentraeger: "beihilfe" }).grund, "land");
  const r = konter({ kostentraeger: "PKV", gebuehr: "2100" });
  assert.equal(r.grund, "einwand"); assert.match(r.sagen, /GOZ 2100/);
});
t("Gebuehr normalisieren", () => {
  assert.equal(gebuehrNorm("2100"), "GOZ 2100"); assert.equal(gebuehrNorm("goz 2197"), "GOZ 2197"); assert.equal(gebuehrNorm("Ä5000"), "GOÄ 5000");
});
t("Jede genannte Fundstelle ist zitierbar und passt zum Kostentraeger", () => {
  for (const kt of ["PKV", "Beihilfe", "Zusatz"]) for (const land of kt === "Beihilfe" ? ["Bund", "Bayern", "NRW", "Sachsen"] : [""]) {
    for (const e of w.einwaende) {
      const r = konter({ kostentraeger: kt, land, einwand: e.id });
      assert.equal(r.status, "ok");
      const erlaubt = new Set([...w.nachId.values()].filter((b) => zitierbar(b) && passt(b, kt, land)).map(zitat));
      for (const it of r.card.items.filter((i) => i.level === "info" && i.href && !i.href.includes("replyr.pickadoc.de"))) {
        assert.ok(erlaubt.has(it.text.replace(" (Sekundärquelle, vorsichtig)", "")), `${kt} ${e.id}: ${it.text}`);
      }
    }
  }
});
t("Beihilfe Bayern: keine Normen anderer Laender, keine PKV-Normen", () => {
  const r = konter({ kostentraeger: "Beihilfe", land: "Bayern", einwand: "E-FAKTOR-BEGRUENDUNG" });
  assert.doesNotMatch(r.context, /BVO BW|BVO NRW|BBhV|VVG|MB\/KK/);
  const p = konter({ kostentraeger: "PKV", einwand: "E-FAKTOR-BEGRUENDUNG" });
  assert.doesNotMatch(p.context, /BayBhV|BVO|BBhV/);
});
t("Unsichere Eintraege und offene Urteile nie zitiert", () => {
  assert.equal(zitierbar({ sicherheit: "unsicher" }), false);
  assert.equal(zitierbar({ art: "urteil", sicherheit: "belegt", ergebnis: "offen" }), false);
  assert.equal(passt({ norm: "VVG § 192" }, "Beihilfe", "Bund"), false);
});
t("Antwort: Einwand, Gegenargument mit Beleg, Karte mit ReplyR-Link", () => {
  const r = konter({ kostentraeger: "PKV", einwand: "E-FAKTOR-BEGRUENDUNG", gebuehr: "2100" });
  assert.match(r.sagen, /Faktor über 2,3: Begründung unzureichend/);
  assert.match(r.sagen, /Beleg: GOZ § 5 Abs\. 1/);
  assert.equal(r.card.kind, "replyr");
  assert.ok(r.card.items.some((i) => i.href === "https://replyr.pickadoc.de/app/"));
  assert.ok(r.card.items.some((i) => i.level === "warn" && i.text.startsWith("Berechtigt")));
});
t("Einwand passt nicht zum Kostentraeger: Clara sagt es", () => {
  assert.match(konter({ kostentraeger: "PKV", einwand: "E-BH-IMPLANTAT" }).sagen, /eigentlich bei Beihilfe/);
});
console.log(`${n} Tests gruen`);
