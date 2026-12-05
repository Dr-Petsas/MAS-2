// Team-Notiz "an alle" fuer Bianca und Auftraege an Clara (Handy-Seite /notiz, 05.12.2026).
// Reine Funktionen, ohne Datenbank. Alle Namen sind erfunden.
import test from "node:test";
import assert from "node:assert/strict";
import { openCallerHits, teamNotizItems } from "../src/bianca/callerContext.js";
import { EINGANG_TEXT, auftragZeile, offeneAuftraege, vonPerson } from "../src/brain/claraAuftraege.js";

const NUMMER = "+491776004600";
const JETZT = Date.UTC(2026, 11, 5, 16, 0);

function teamNotiz(id, ts, summary, status = "open") {
  return {
    id, ts, status, channel: "frontdesk", type: "note", direction: "internal", extractor: "teamnotiz-alle",
    counterparty: { kind: "other", name: "Ganzes Team", ref: null }, subject: { name: "Ganzes Team" }, summary,
  };
}

test("Team-Notiz an alle: Bianca kennt sie, traegt sie nicht vor und schliesst sie nie", () => {
  const events = [
    teamNotiz("t1", JETZT - 60_000, "Morgen ab 12 Uhr ist die Praxis geschlossen."),
    // steht zufaellig die Nummer des Anrufers im Text, wird sie trotzdem kein Treffer zur Nummer
    teamNotiz("t2", JETZT - 120_000, "Paket fuer 0177 6004600 liegt am Empfang."),
    teamNotiz("t3", JETZT - 180_000, "Erledigte Sache", "resolved"),
  ];
  assert.deepEqual(openCallerHits(events, NUMMER), [], "Team-Notizen sind keine Treffer zur Rufnummer");
  const items = teamNotizItems(events);
  assert.equal(items.length, 2, "nur offene");
  assert.equal(items[0].id, "t1", "neueste zuerst");
  assert.ok(items.every((i) => i.nicht_vortragen === true && i.art === "team_notiz"));
  assert.ok(items[0].grund.includes("Morgen ab 12 Uhr ist die Praxis geschlossen."), items[0].grund);
  assert.ok(items[0].grund.includes("ganze Team"), items[0].grund);
});

test("Team-Notiz an alle: hoechstens drei, gewoehnliche Notizen bleiben unberuehrt", () => {
  const viele = [1, 2, 3, 4, 5].map((n) => teamNotiz(`t${n}`, JETZT - n * 1000, `Hinweis ${n}`));
  assert.equal(teamNotizItems(viele).length, 3);
  const zurNummer = { id: "n1", ts: JETZT, status: "open", channel: "frontdesk", summary: "Zahnersatz ist fertig",
    counterparty: { kind: "patient", name: "Erika Probe", ref: NUMMER } };
  assert.deepEqual(openCallerHits([zurNummer, ...viele], NUMMER).map((e) => e.id), ["n1"]);
  assert.deepEqual(teamNotizItems([zurNummer]), []);
});

function auftrag({ id = "c1", status = "in_progress", createdBy = "Michael Petsas", updates = [] } = {}) {
  return {
    id, status, assignee: "Clara", createdBy, title: "Laborauftrag Frau Probe nachfragen",
    createdAt: JETZT - 3_600_000,
    handoff: { assignee: "Clara", instruction: "Frag beim Labor nach, wann die Krone von Frau Probe kommt.", by: createdBy },
    updates: [
      { by: createdBy, kind: "note", ts: JETZT - 3_600_000, text: "Frag beim Labor nach, wann die Krone von Frau Probe kommt." },
      { by: createdBy, kind: "note", ts: JETZT - 3_599_000, text: "Delegiert an Clara: Frag beim Labor nach, wann die Krone von Frau Probe kommt." },
      ...updates,
    ],
  };
}

test("Auftrag an Clara: Wortlaut, Claras letzte Meldung und die Antwort danach", () => {
  const c = auftrag({ updates: [
    { by: "Clara", kind: "note", ts: JETZT - 3_000_000, text: "Rückfrage: Welches Labor?" },
    { by: "Clara", kind: "status", ts: JETZT - 3_000_000, text: "Status: in_progress → waiting" },
    { by: "Michael Petsas", kind: "note", ts: JETZT - 1_000_000, text: "Das Labor Beispiel." },
  ] });
  const z = auftragZeile(c);
  assert.equal(z.auftrag, "Frag beim Labor nach, wann die Krone von Frau Probe kommt.");
  assert.equal(z.letzteMeldung.text, "Rückfrage: Welches Labor?");
  assert.deepEqual(z.antworten.map((a) => a.text), ["Das Labor Beispiel."]);
});

test("Auftrag an Clara: nur offene, nur Clara, nur die Person (Nachname genuegt)", () => {
  const cases = [
    auftrag({ id: "a" }),
    auftrag({ id: "b", status: "resolved" }),
    { ...auftrag({ id: "c" }), assignee: "Nadine" },
    auftrag({ id: "d", createdBy: "Bernd Beispiel" }),
  ];
  assert.deepEqual(offeneAuftraege(cases, { wer: "Dr. Petsas" }).map((z) => z.id), ["a"]);
  assert.deepEqual(offeneAuftraege(cases).map((z) => z.id).sort(), ["a", "d"]);
  assert.equal(vonPerson({ createdBy: "Michael Petsas" }, ""), false);
});

test("Auftrag an Clara: die Eingangsbestaetigung ist keine Meldung", () => {
  const z = auftragZeile(auftrag({ updates: [
    { by: "Clara", kind: "note", ts: JETZT - 3_598_000, text: EINGANG_TEXT },
    { by: "Michael Petsas", kind: "note", ts: JETZT - 3_000_000, text: "Es eilt." },
  ] }));
  assert.equal(z.letzteMeldung, null);
  assert.deepEqual(z.antworten.map((a) => a.text), ["Es eilt."]);
});
