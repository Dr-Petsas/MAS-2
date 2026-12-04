// Optimierungsberatung (04.12.2026). Aufruf: node tests/optimieren.test.mjs
import assert from "node:assert/strict";
const { optimieren, REGELN } = await import("../src/hkp/optimieren.js");
let n = 0; const t = (name, f) => { f(); n++; console.log("  ok -", name); };
t("Ohne Versorgung: Rueckfrage", () => assert.equal(optimieren({}).status, "rueckfrage"));
t("Fuellung 36 mod: Varianten steigen, Kasse mit Mehrkosten, Exoten mit Quelle", () => {
  const r = optimieren({ versorgung: "Kompositfüllung 36 mod" });
  assert.equal(r.status, "ok");
  const b = r.card.items.filter((i) => i.text.startsWith("Faktor")).map((i) => Number(i.text.match(/([\d.]+),(\d\d) €/).slice(1).join(".")));
  assert.equal(b.length, 4); for (let i = 1; i < 4; i++) assert.ok(b[i] >= b[i - 1]);
  assert.match(r.sagen, /Mehrkostenvereinbarung/);
  const ex = r.card.items.filter((i) => i.text.startsWith("Exot:"));
  assert.ok(ex.length > 0); for (const e of ex) assert.match(e.text, /GOZ|BZÄK|Beratungsforum|Analog/);
  assert.match(r.sagen, /nur wenn du es wirklich machst/);
});
t("Nur privat: keine Kassenzeile", () => assert.doesNotMatch(optimieren({ versorgung: "Kompositfüllung 36 mod", art: "privat" }).sagen, /Mehrkosten/));
t("Regeln haben Quellen", () => assert.ok(REGELN.filter((r) => r.quelle).length >= 5));
console.log(`optimieren: ${n} Tests gruen`);
