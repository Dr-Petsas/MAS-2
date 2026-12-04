// Abrechnungs-Tutor fuer Zahnersatz und Schienen (05.12.2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { optimieren } from "../src/hkp/optimieren.js";
import { musterBefundZe } from "../src/hkp/tutorZe.js";

test("Musterbefund: Pfeiler ww, Glied fehlt", () => {
  assert.deepEqual(musterBefundZe("Brücke 45 auf 47"), { 45: "ww", 47: "ww", 46: "f" });
});

test("Zahnersatz Kasse und privat: Varianten, Zusatzstufen mit GOZ, amtlicher Wortlaut auf der Karte", () => {
  const r = optimieren({ versorgung: "Krone 36 vollverblendet", bereich: "zahnersatz" });
  assert.equal(r.status, "ok");
  assert.match(r.sagen, /^Über die Kasse: Eigenanteil [\d,]+ € ohne Zusatzleistungen/);
  assert.match(r.sagen, /Privat: Gesamt/);
  assert.match(r.sagen, /Adhäsive Befestigung, GOZ 2197, 2040/);
  assert.ok(r.card.items.some((i) => /^GOZ 2197:/.test(i.text) && /gesetze-im-internet/.test(i.href || "")));
  assert.equal(r.card.tag, "Abrechnungs-Tutor");
});

test("Zahnersatz privat: Laborstufen und was das Regelwerk nicht ansetzt", () => {
  const r = optimieren({ versorgung: "Brücke 45 auf 47 Zirkon vollverblendet", bereich: "zahnersatz", art: "privat" });
  assert.doesNotMatch(r.sagen, /Kasse/);
  assert.match(r.sagen, /Im Labor geht noch: Ästhetik/);
  assert.match(r.sagen, /Nicht angesetzt: .*\./);
});

test("Schiene: Faktor-Varianten und passende Vorlagen des Planers", () => {
  const r = optimieren({ bereich: "schiene", schienen: "michigan" });
  assert.match(r.sagen, /^Adjustierte Aufbissschiene: [\d,]+ € bei Faktor 2,3/);
  assert.match(r.sagen, /Klinische Funktionsanalyse, plus/);
  assert.equal(optimieren({ bereich: "schiene", schienen: "gibtsnicht" }).status, "rueckfrage");
});
