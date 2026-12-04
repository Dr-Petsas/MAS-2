// Termin-Auftrag von Clara an Lisa V8 (Anruf Waldenmeyer 03.12.2026). Reine Tests, kein Anruf, kein Modell.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { terminKontext, besuchsgrundZu, anrufVorschauText } from "../src/lisa/terminKontext.js";
import { telefonkiBundle } from "../src/lisa/outbound.js";

const BOOKING = {
  defaultCalendarId: "kal1",
  calendars: [{ id: "kal1", name: "Dr. Petsas" }, { id: "kal2", name: "Dr. Nikolaou" }],
  visitMotives: [
    { id: "m1", name: "KCH Kontrolluntersuchung" },
    { id: "m2", name: "ZE Besprechung" },
    { id: "m3", name: "PZR" },
  ],
};

test("Besuchsgrund: gleicher Name, sonst genau ein enthaltener Name, sonst keiner", () => {
  assert.equal(besuchsgrundZu(BOOKING, "ze besprechung")?.id, "m2");
  assert.equal(besuchsgrundZu(BOOKING, "PZR")?.id, "m3");
  assert.equal(besuchsgrundZu(BOOKING, "ZE-Besprechung")?.id, "m2");
  assert.equal(besuchsgrundZu(BOOKING, "Kontrolluntersuchung")?.id, "m1");
  assert.equal(besuchsgrundZu(BOOKING, "Implantat"), null);
  assert.equal(besuchsgrundZu(BOOKING, ""), null);
  // Zwei Namen passen: nicht raten.
  assert.equal(besuchsgrundZu({ visitMotives: [{ id: "a", name: "ZE Besprechung" }, { id: "b", name: "ZE Besprechung lang" }] }, "ZE"), null);
});

test("Kontext: Patient, Besuchsgrund und Kalender (Standard oder genannt)", () => {
  const ok = terminKontext(BOOKING, { patientId: "p1", patientName: "Uwe Waldenmeyer", besuchsgrund: "ZE Besprechung" });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.bookingContext, {
    kind: "clara-termin", patientId: "p1", patientName: "Uwe Waldenmeyer",
    visitMotiveId: "m2", visitMotiveName: "ZE Besprechung", calendarId: "kal1", calendarName: "Dr. Petsas", slotIso: null,
  });
  const genannt = terminKontext(BOOKING, { patientId: "p1", besuchsgrund: "PZR", kalender: BOOKING.calendars[1] });
  assert.equal(genannt.bookingContext.calendarId, "kal2");
});

test("Kontext: ohne Patient oder ohne passenden Besuchsgrund wird gefragt, nicht geraten", () => {
  assert.equal(terminKontext(BOOKING, { patientId: "", besuchsgrund: "PZR" }).grund, "patient");
  const r = terminKontext(BOOKING, { patientId: "p1", besuchsgrund: "Implantat" });
  assert.equal(r.grund, "besuchsgrund");
  assert.match(r.message, /KCH Kontrolluntersuchung, ZE Besprechung, PZR/);
  assert.equal(terminKontext({ visitMotives: BOOKING.visitMotives, calendars: BOOKING.calendars }, { patientId: "p1", besuchsgrund: "PZR" }).grund, "kalender");
});

test("Vorschau: der Arzt hoert den Text und ob ein Termin eingetragen wird", () => {
  const ctx = terminKontext(BOOKING, { patientId: "p1", besuchsgrund: "ZE Besprechung" }).bookingContext;
  assert.equal(
    anrufVorschauText({ instruction: "Dr. Petsas möchte Sie zu einer ZE-Besprechung einladen.", bookingContext: ctx }),
    "Lisa richtet aus: „Dr. Petsas möchte Sie zu einer ZE-Besprechung einladen.“ Sie sucht einen freien Termin für ZE Besprechung bei Dr. Petsas und trägt ihn ein.",
  );
  assert.equal(anrufVorschauText({ instruction: "Ihr Zahnersatz ist da." }), "Lisa richtet aus: „Ihr Zahnersatz ist da.“");
});

test("Buendel traegt den Kontext fuer Lisa V8; ohne Kontext bleibt es, wie es war", () => {
  const GRUND = { clientId: "c1", taskId: "t1", to: "+491700000000", fromDid: "+492110000000", auftrag: "x", name: "Anna Muster" };
  const ctx = terminKontext(BOOKING, { patientId: "p1", besuchsgrund: "PZR" }).bookingContext;
  const mit = telefonkiBundle({ ...GRUND, bookingContext: ctx });
  assert.deepEqual(mit.bookingContext, { patientId: "p1", visitMotiveId: "m3", visitMotiveName: "PZR", calendarId: "kal1", calendarName: "Dr. Petsas" });
  assert.equal(mit.patient.id, "p1");
  assert.equal("bookingContext" in telefonkiBundle(GRUND), false);
});

test("delegate-call: Vorschau merkt den Kontext, das Ja gibt ihn an lisaStartCall", () => {
  const q = readFileSync(new URL("../src/routes/tools.js", import.meta.url), "utf8").replace(/\r/g, "");
  const start = q.indexOf('router.post("/tools/delegate-call"');
  const route = q.slice(start, q.indexOf("router.post(", start + 10));
  assert.match(route, /bookingContext: dialTermin/);
  assert.match(route, /setPendingLisaCall\(clientId, \{[\s\S]{0,200}bookingContext,/);
  assert.match(route, /terminKontext\(booking,/);
});
