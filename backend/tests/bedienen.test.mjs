// Clara bedient Pickadoc am PC (08.12.2026). Start: node backend/tests/bedienen.test.mjs
// Ohne Firestore und ohne Sprachmodell: beides sind Attrappen.
import assert from "node:assert/strict";
const B = await import("../src/clara/bedienen.js");
const { pinLesen } = await import("../src/clara/handbuch.js");

let ok = 0;
async function t(name, fn) { await fn(); ok += 1; console.log("  ok -", name); }

const seite = {
  route: "/settings-v2/visitmotives",
  titel: ["Besuchsgründe"],
  elemente: [
    { id: "e1", art: "button", label: "Neuer Besuchsgrund", schritt: 2 },
    { id: "e2", art: "text", label: "Suche", wert: "" },
    { id: "e3", art: "button", label: "Löschen" },
    { id: "e4", art: "button", label: "Speichern", aus: true },
  ],
};
const llm = (antworten) => { let i = 0; return async () => ({ ok: true, text: antworten[Math.min(i++, antworten.length - 1)] }); };

await t("plant einen gültigen Klick", async () => {
  const r = await B.planen({ auftrag: "Besuchsgrund Kontrolle anlegen", seite }, { llm: llm(['{"aktion":"klicken","ziel":"e1","sagen":"Ich lege einen neuen an."}']) });
  assert.equal(r.aktion.aktion, "klicken");
  assert.equal(r.aktion.ziel, "e1");
  assert.equal(r.aktion.label, "Neuer Besuchsgrund");
});

await t("erfundenes Element: zweiter Versuch mit Fehlerhinweis", async () => {
  const gesehen = [];
  const r = await B.planen({ auftrag: "x", seite }, { llm: async (m) => { gesehen.push(m[1].content); return { ok: true, text: gesehen.length === 1 ? '{"aktion":"klicken","ziel":"e99"}' : '```json\n{"aktion":"klicken","ziel":"e1"}\n```' }; } });
  assert.equal(r.aktion.ziel, "e1");
  assert.match(gesehen[1], /e99/);
});

await t("Löschen wird nie geklickt", async () => {
  const r = await B.planen({ auftrag: "x", seite }, { llm: llm(['{"aktion":"klicken","ziel":"e3"}']) });
  assert.equal(r.aktion.aktion, "fertig");
  assert.equal(r.aktion.fehler, true);
});

await t("gesperrter Knopf und Ausfüllen eines Knopfs werden abgelehnt", async () => {
  assert.ok(B.pruefen({ aktion: "klicken", ziel: "e4" }, seite).fehler);
  assert.ok(B.pruefen({ aktion: "ausfuellen", ziel: "e1", wert: "x" }, seite).fehler);
  assert.equal(B.pruefen({ aktion: "ausfuellen", ziel: "e2", wert: "Kontrolle" }, seite).aktion.wert, "Kontrolle");
});

await t("Navigieren nur innerhalb der App", async () => {
  assert.ok(B.pruefen({ aktion: "navigieren", route: "https://evil.example" }, seite).fehler);
  assert.ok(B.pruefen({ aktion: "navigieren", route: "//evil.example" }, seite).fehler);
  assert.equal(B.pruefen({ aktion: "navigieren", route: "/settings-v2/users" }, seite).aktion.route, "/settings-v2/users");
});

await t("Frage und Fertig", async () => {
  assert.equal(B.pruefen({ aktion: "frage", sagen: "Wie soll er heißen?" }, seite).aktion.aktion, "frage");
  assert.ok(B.pruefen({ aktion: "frage" }, seite).fehler);
  assert.equal(B.pruefen({ aktion: "fertig" }, seite).aktion.sagen, "Erledigt.");
});

await t("ohne Sprachmodell: sauber aufhören", async () => {
  const r = await B.planen({ auftrag: "x", seite }, { llm: async () => ({ ok: false }) });
  assert.equal(r.aktion.aktion, "fertig");
  assert.equal(r.aktion.fehler, true);
});

await t("zu viele Schritte: aufhören", async () => {
  const r = await B.planen({ auftrag: "x", seite, verlauf: Array.from({ length: B.MAX_SCHRITTE }, () => ({ aktion: "klicken" })) }, { llm: llm(['{"aktion":"klicken","ziel":"e1"}']) });
  assert.equal(r.aktion.fehler, true);
});

await t("Nachricht enthält Auftrag, Handbuch, Seite und Verlauf", async () => {
  const handbuch = [{ art: "fuehrung", f: { titel: "Besuchsgrund hinzufügen", wo: "Einstellungen", schritte: [{ titel: "Öffnen", text: "Liste öffnen" }] } }];
  const n = B.nachricht({ auftrag: "Kontrolle anlegen", hinweise: ["30 Minuten"], handbuch, seite, verlauf: [{ aktion: "navigieren", route: "/settings-v2/visitmotives" }] });
  assert.match(n, /Kontrolle anlegen/);
  assert.match(n, /30 Minuten/);
  assert.match(n, /Besuchsgrund hinzufügen/);
  assert.match(n, /e1 \| Knopf \| „Neuer Besuchsgrund“ \| Handbuch-Schritt 2/);
  assert.match(n, /navigieren \/settings-v2\/visitmotives/);
});

await t("starten: PIN fehlt, unklar, unbekannt, ok", async () => {
  const deps = { geraetZuPin: async (_c, p) => (p === "4711" ? { id: "g1", name: "Empfang" } : null), anlegen: async (_c, d) => { deps.doc = d; return "b1"; } };
  assert.equal((await B.starten({ clientId: "c", auftrag: "x" }, [], deps, 0, pinLesen)).status, "pin_fehlt");
  assert.equal((await B.starten({ clientId: "c", auftrag: "x", pin: "47" }, [], deps, 0, pinLesen)).status, "pin_unklar");
  assert.equal((await B.starten({ clientId: "c", auftrag: "x", pin: "1234" }, [], deps, 0, pinLesen)).status, "pin_unbekannt");
  const handbuch = [{ art: "fuehrung", f: { id: "settings.visitMotive.create" } }, { art: "abschnitt", a: { id: "a1", fuehrung: [] } }];
  const r = await B.starten({ clientId: "c", auftrag: "Besuchsgrund Kontrolle anlegen", pin: "vier sieben eins eins" }, handbuch, deps, 1000, pinLesen);
  assert.equal(r.status, "angefragt");
  assert.match(r.sagen, /Empfang/);
  assert.equal(deps.doc.geraetId, "g1");
  assert.equal(deps.doc.status, "angefragt");
  assert.equal(deps.doc.fuehrungId, "settings.visitMotive.create");
  assert.deepEqual(deps.doc.abschnitte, ["a1"]);
  assert.equal(deps.doc.gueltigBisMs, 1000 + B.ANFRAGE_GUELTIG_MS);
});

await t("Stand für Clara am Telefon", async () => {
  assert.equal(B.standSagen({ status: "frage", frage: "Wie lange dauert er?" }).sagen, "Wie lange dauert er?");
  assert.match(B.standSagen({ status: "speichern", zusammenfassung: "Name Kontrolle, 30 Minuten" }).sagen, /Soll ich speichern/);
});

await t("Erzählen: neue Sätze, Standwechsel, Ende", async () => {
  const d = { status: "laeuft", auftrag: "x", erzaehlt: [{ n: 1, satz: "Ich öffne die Besuchsgründe." }, { n: 2, satz: "Ich klicke auf Neu." }, { n: 3, satz: "Ich trage Kontrolle ein." }] };
  let r = B.neues(d, 0, "angefragt");
  assert.deepEqual(r.saetze, ["Danke, ich übernehme jetzt am Bildschirm.", "Ich klicke auf Neu.", "Ich trage Kontrolle ein."]);
  assert.equal(r.n, 3);
  assert.equal(r.offen, true);
  r = B.neues(d, 3, "laeuft");
  assert.deepEqual(r.saetze, []);
  r = B.neues({ ...d, status: "speichern", zusammenfassung: "Name: Kontrolle" }, 3, "laeuft");
  assert.match(r.saetze[0], /Soll ich speichern/);
  r = B.neues({ ...d, status: "fertig", ergebnis: "Der Besuchsgrund ist angelegt." }, 3, "laeuft");
  assert.deepEqual(r.saetze, ["Der Besuchsgrund ist angelegt."]);
  assert.equal(r.offen, false);
  r = B.neues({ status: "angefragt", gueltigBisMs: 5 }, 0, "angefragt", 10);
  assert.equal(r.offen, false);
  assert.match(r.saetze[0], /niemand/);
});

await t("Anzeige-Felder und Wiederholungen werden abgelehnt", async () => {
  const s2 = { ...seite, elemente: [...seite.elemente, { id: "e9", art: "textarea", label: "SMS-Text", wert: "a", nurLesen: true }] };
  assert.match(B.pruefen({ aktion: "ausfuellen", ziel: "e9", wert: "b" }, s2).fehler, /Anzeige/);
  const gesehen = [];
  const r = await B.planen({ auftrag: "x", seite, verlauf: [{ aktion: "ausfuellen", ziel: "e2", label: "Suche", wert: "K", ergebnis: "ok" }] },
    { llm: async (m) => { gesehen.push(m[1].content); return { ok: true, text: gesehen.length === 1 ? '{"aktion":"ausfuellen","ziel":"e2","wert":"K"}' : '{"aktion":"klicken","ziel":"e1"}' }; } });
  assert.equal(r.aktion.ziel, "e1");
  assert.match(gesehen[1], /gerade schon gemacht/);
});

await t("Ersetzen: genau, und nie über die Höchstlänge", async () => {
  const s3 = { ...seite, elemente: [{ id: "e1", art: "textarea", label: "SMS-Text", wert: "Termin am X. Dringend! Link: [[TerminLink]]", max: 46 }] };
  const ok1 = B.pruefen({ aktion: "ersetzen", ziel: "e1", alt: "Dringend!", neu: "Bitte!" }, s3);
  assert.equal(ok1.aktion.aktion, "ersetzen");
  assert.ok(B.pruefen({ aktion: "ersetzen", ziel: "e1", alt: "Eilig!", neu: "x" }, s3).fehler);
  const lang = B.pruefen({ aktion: "ersetzen", ziel: "e1", alt: "Dringend!", neu: "Bitte unbedingt beachten:" }, s3);
  assert.equal(lang.aktion.aktion, "frage");
  assert.match(lang.aktion.sagen, /46 Zeichen/);
});

await t("Ändern führt nie auf eine Neu-anlegen-Seite", async () => {
  assert.ok(B.pruefen({ aktion: "navigieren", route: "/settings-v2/visitMotive/create" }, seite, "Ändere die Überschrift der Landingpage").fehler);
  assert.equal(B.pruefen({ aktion: "navigieren", route: "/settings-v2/visitMotive/create" }, seite, "Lege einen neuen Besuchsgrund an").aktion.aktion, "navigieren");
  assert.equal(B.pruefen({ aktion: "navigieren", route: "/settings-v2/visitmotives" }, seite, "Ändere die Überschrift").aktion.aktion, "navigieren");
});

await t("Nur bekannte Adressen", async () => {
  const s4 = { ...seite, bekannteSeiten: ["/vera (Marketing-Video erstellen)", "/settings-v2/users (Mitarbeiter)"], elemente: [{ id: "e1", art: "link", label: "Kalender", ziel: "/calendr" }] };
  assert.match(B.pruefen({ aktion: "navigieren", route: "/vera/create" }, s4, "Marketing-Video erstellen").fehler, /gibt es nicht/);
  assert.equal(B.pruefen({ aktion: "navigieren", route: "/vera" }, s4, "x").aktion.route, "/vera");
  assert.equal(B.pruefen({ aktion: "navigieren", route: "/calendr" }, s4, "x").aktion.route, "/calendr");
});

await t("Video-Studio: Elemente bedienbar, Kaufen nie", async () => {
  const s5 = { route: "/vera", titel: ["Video-Studio: Neues Video"], studio: { offen: true }, eingebettet: [], elemente: [
    { id: "e1", art: "button", label: "Vera" },
    { id: "s:e4", art: "text", label: "Worum geht es?", wert: "", bereich: "Video-Studio" },
    { id: "s:e9", art: "button", label: "Credits kaufen", bereich: "Video-Studio" },
  ] };
  assert.match(B.seiteText(s5), /Video-Studio ist offen/);
  assert.doesNotMatch(B.seiteText(s5), /NICHT klicken/);
  assert.equal(B.pruefen({ aktion: "ausfuellen", ziel: "s:e4", wert: "Zahnreinigung" }, s5, "Marketing-Video").aktion.ziel, "s:e4");
  assert.match(B.pruefen({ aktion: "klicken", ziel: "s:e9" }, s5, "Marketing-Video").fehler, /nicht anklicken/);
});

console.log(`bedienen: ${ok} Tests ok`);
