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
const { optimierenImpl } = await import("../src/hkp/optimierenImpl.js");
let m = 0; const u = (name, f) => { f(); m++; console.log("  ok -", name); };
u("Implantat mit Sinuslift extern: 9100 drin zu einem Drittel, 9090 nicht daneben, 9140 als Tipp mit Wortlaut", () => {
  const r = optimierenImpl({ versorgung: "Implantat 16 mit externem Sinuslift und Bio-Oss" });
  assert.equal(r.status, "ok");
  assert.match(r.sagen, /9100 neben 9120 nur zu einem Drittel/);
  assert.match(r.sagen, /9090 ist neben 9100 nicht berechnungsfähig/);
  assert.match(r.sagen, /GOZ 9140/);
  const tipp = r.card.items.find((i) => i.text.startsWith("Tipp GOZ 9140"));
  assert.match(tipp.text, /außerhalb des Aufbaugebietes/); assert.match(tipp.href, /gesetze-im-internet/);
});
u("Implantat ohne Aufbau: 9150 nur mit 9100", () => {
  assert.match(optimierenImpl({ versorgung: "Implantat 36" }).sagen, /9150 ist nur zusammen mit 9100/);
});
console.log(`optimierenImpl: ${m} Tests gruen`);
