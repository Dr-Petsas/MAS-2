// Praxis-Einrichtung mit Clara (04.12.2026). Start: node backend/tests/einrichtung.test.mjs
import assert from "node:assert/strict";
const { einrichtung, einrichtungZurueck, offenePunkte, praxisFelder, mitarbeiterEingabe, pruefeAufrufer } = await import("../src/clara/einrichtung.js");
const { mitUndo, zuruecknehmen } = await import("../src/clara/rueckgaengig.js");

let ok = 0;
async function t(name, fn) { await fn(); ok += 1; console.log("  ok -", name); }

function attrappe({ standort = { id: "L1", name: "Praxis Test", street: "Weg 1", postalCode: "40210", city: "Düsseldorf", phoneNumber: "0211 1" }, vergeben = [] } = {}) {
  const daten = { standort: { ...standort }, nutzer: {}, kalender: {}, zugaenge: new Set(), log: [], liste: {} };
  let n = 0;
  const deps = {
    standorte: async () => (standort ? [daten.standort] : []),
    standortSetzen: async (c, lid, f) => { Object.assign(daten.standort, f); daten.log.push(["standort", f]); },
    mitarbeiter: async () => Object.values(daten.nutzer),
    kalender: async () => Object.values(daten.kalender),
    besuchsgruende: async () => 0,
    emailVergeben: async (e) => vergeben.includes(e),
    zugangAnlegen: async (e) => { const id = `auth${++n}`; daten.zugaenge.add(id); return id; },
    zugangRechte: async (uid, claims) => daten.log.push(["claims", uid, claims]),
    zugangLoeschen: async (uid) => { daten.zugaenge.delete(uid); },
    neueId: () => `u${++n}`,
    neueKalenderId: () => `k${++n}`,
    nutzerSchreiben: async (c, uid, d) => { daten.nutzer[uid] = d; },
    nutzerLesen: async (c, uid) => daten.nutzer[uid] || null,
    nutzerLoeschen: async (c, uid) => { delete daten.nutzer[uid]; },
    kalenderSchreiben: async (c, lid, kid, d) => { daten.kalender[kid] = d; },
    kalenderLoeschen: async (c, lid, kid) => { delete daten.kalender[kid]; },
    einrichtungLesen: async () => ({ ...daten.liste }),
    einrichtungMerken: async (c, patch) => { Object.assign(daten.liste, patch); },
    fachgruppeAuftrag: async (c, a) => { daten.log.push(["auftrag", a]); return { status: "ok", besuchsgruende: 42, dokumente: 7 }; },
  };
  return { daten, deps };
}

await t("unbekannte Aktion wird abgelehnt", async () => {
  const { deps } = attrappe();
  const r = await einrichtung("c1", { aktion: "alles" }, { deps, mitUndo });
  assert.equal(r.ok, false);
  assert.equal(r.grund, "aktion_unbekannt");
});

await t("stand nennt offene Punkte", async () => {
  const { deps } = attrappe();
  const r = await einrichtung("c1", { aktion: "stand" }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  assert.deepEqual(r.offen.map((o) => o.punkt), ["fachgruppe", "mitarbeiter", "kalender"]);
  assert.equal(r.fachgruppen.length, 25);
  assert.match(r.sagen, /Praxis Test/);
});

await t("offenePunkte: Praxis-Ebene und persoenliche Ebene getrennt", () => {
  const ich = { id: "u1", calendarIds: ["k1"] };
  const offen = offenePunkte({ standort: { name: "X" }, mitarbeiter: [ich], kalender: [{ id: "k1", userId: "u1", availabilitySlots: [] }], besuchsgruende: 3, ich });
  assert.deepEqual(offen.map((o) => [o.ebene, o.punkt]), [["praxis", "praxis"], ["persoenlich", "sprechzeiten"]]);
  assert.match(offen[0].text, /Straße/);
  const ohneKalender = offenePunkte({ standort: { name: "X" }, mitarbeiter: [{ id: "u2" }], kalender: [{ id: "k1", userId: "u1" }], besuchsgruende: 3, ich: { id: "u2" } });
  assert.deepEqual(ohneKalender.map((o) => o.punkt), ["praxis", "kalender"]);
});

await t("zweiter Behandler: Praxis schon von anderem eingerichtet, nur sein Teil fehlt", async () => {
  const voll = { id: "L1", name: "Praxis Test", street: "Weg 1", postalCode: "40210", city: "Düsseldorf", phoneNumber: "0211 1" };
  const { daten, deps } = attrappe({ standort: voll });
  deps.besuchsgruende = async () => 5;
  daten.liste.praxisVon = { name: "Dr. Meier", userId: "u1" };
  daten.nutzer.u1 = { id: "u1", calendarIds: ["k1"], role: "doctor" };
  daten.nutzer.u2 = { id: "u2", calendarIds: [], role: "doctor" };
  daten.kalender.k1 = { id: "k1", userId: "u1", availabilitySlots: [{}] };
  const r = await einrichtung("c1", { aktion: "stand", userId: "u2" }, { deps, mitUndo });
  assert.match(r.sagen, /Die Praxis hat Dr\. Meier schon eingerichtet\. Für Sie fehlt nur noch: Kalender\./);
  const r1 = await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo });
  assert.match(r1.sagen, /Für Sie ist alles eingerichtet/);
});

await t("fachgruppe: unbekannt -> Auswahl, sonst Vorschau, dann Auftrag; merkt, wer die Praxis eingerichtet hat", async () => {
  const { daten, deps } = attrappe();
  const u = await einrichtung("c1", { aktion: "fachgruppe", fachgruppe: "zahnheilkunde" }, { deps, mitUndo });
  assert.equal(u.status, "rueckfrage");
  assert.equal(u.fachgruppen.length, 25);
  const v = await einrichtung("c1", { aktion: "fachgruppe", fachgruppe: "zahnmedizin" }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.equal(daten.log.length, 0);
  const r = await einrichtung("c1", { aktion: "fachgruppe", fachgruppe: "zahnmedizin", bestaetigt: true, sprecherName: "Dr. Meier", userId: "u1" }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  assert.match(r.sagen, /42 Besuchsgründe für Zahnmedizin und 7 Dokumente/);
  assert.deepEqual(daten.log[0][1], { art: "fachgruppe", catalogKey: "zahnmedizin", locationId: "L1", doctorName: "Dr. Meier" });
  assert.equal(daten.liste.praxisVon.name, "Dr. Meier");
  assert.equal(daten.liste.fachgruppe, "zahnmedizin");
});

await t("fachgruppe nie doppelt", async () => {
  const { daten, deps } = attrappe();
  deps.besuchsgruende = async () => 1;
  const r = await einrichtung("c1", { aktion: "fachgruppe", fachgruppe: "zahnmedizin", bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.grund, "schon_eingerichtet");
  assert.equal(daten.log.length, 0);
});

await t("praxisFelder: nur bekannte Felder, PLZ und E-Mail geprueft", () => {
  assert.deepEqual(praxisFelder({ name: " Praxis  Neu ", postalCode: "123", email: "kaputt", hack: "x", city: "Köln" }), { name: "Praxis Neu", city: "Köln" });
});

await t("praxis: erst Vorschau, dann schreiben, dann zuruecknehmen", async () => {
  const { daten, deps } = attrappe();
  const v = await einrichtung("c1", { aktion: "praxis", felder: { phoneNumber: "0211 999" } }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.equal(daten.standort.phoneNumber, "0211 1");
  const r = await einrichtung("c1", { aktion: "praxis", felder: { phoneNumber: "0211 999" }, bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  assert.equal(daten.standort.phoneNumber, "0211 999");
  assert.equal(r.undo.art, "einrichtung");
  const z = await zuruecknehmen("c1", r.undo, { einrichtungZurueck: (c, u) => einrichtungZurueck(c, u, deps) });
  assert.equal(z.ok, true);
  assert.equal(daten.standort.phoneNumber, "0211 1");
});

await t("mitarbeiterEingabe: Rueckfrage ohne Nachname und Rolle", () => {
  const { fehlt } = mitarbeiterEingabe({ vorname: "Anna" });
  assert.equal(fehlt.length, 2);
  assert.equal(mitarbeiterEingabe({ nachname: "Meier", rolle: "Assistenz" }).person.rolle, "assistant");
  assert.equal(mitarbeiterEingabe({ nachname: "Meier", rolle: "doctor" }).person.kalender, true);
  assert.equal(mitarbeiterEingabe({ nachname: "Meier", rolle: "assistant" }).person.kalender, false);
});

await t("mitarbeiter: Behandler mit Zugang und Kalender, dann zuruecknehmen", async () => {
  const { daten, deps } = attrappe();
  const person = { titel: "Dr.", vorname: "Anna", nachname: "Meier", rolle: "doctor", email: "Anna@Praxis.de" };
  const v = await einrichtung("c1", { aktion: "mitarbeiter", person }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.match(v.sagen, /Dr\. Anna Meier als Behandler, mit eigenem Kalender, mit Zugang für anna@praxis\.de/);
  assert.equal(Object.keys(daten.nutzer).length, 0);

  const r = await einrichtung("c1", { aktion: "mitarbeiter", person, bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  const uid = r.person.id;
  const kid = r.person.kalenderId;
  assert.deepEqual(daten.nutzer[uid].calendarIds, [kid]);
  assert.equal(daten.kalender[kid].userId, uid);
  assert.equal(daten.kalender[kid].name, "Dr. Meier");
  assert.ok(daten.zugaenge.has(uid));
  assert.match(r.sagen, /Passwort vergessen/);

  const z = await einrichtungZurueck("c1", r.undo, deps);
  assert.equal(z.ok, true);
  assert.equal(daten.nutzer[uid], undefined);
  assert.equal(daten.kalender[kid], undefined);
  assert.ok(!daten.zugaenge.has(uid));
});

await t("mitarbeiter ohne E-Mail: kein Zugang, Assistenz ohne Kalender", async () => {
  const { daten, deps } = attrappe();
  const r = await einrichtung("c1", { aktion: "mitarbeiter", person: { vorname: "Lea", nachname: "Kurz", rolle: "Assistenz" }, bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  assert.equal(daten.zugaenge.size, 0);
  assert.equal(Object.keys(daten.kalender).length, 0);
  assert.equal(r.person.kalenderId, null);
});

await t("vergebene E-Mail wird nicht angelegt", async () => {
  const { daten, deps } = attrappe({ vergeben: ["a@b.de"] });
  const r = await einrichtung("c1", { aktion: "mitarbeiter", person: { nachname: "X", rolle: "doctor", email: "a@b.de" }, bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.grund, "email_vergeben");
  assert.equal(Object.keys(daten.nutzer).length, 0);
});

await t("zuruecknehmen trifft nie fremde Nutzer", async () => {
  const { daten, deps } = attrappe();
  daten.nutzer.fremd = { id: "fremd", calendarIds: [] };
  const z = await einrichtungZurueck("c1", { id: "mitarbeiter:L1:fremd::1" }, deps);
  assert.equal(z.ok, false);
  assert.ok(daten.nutzer.fremd);
});

await t("Aufrufer: PC-Nutzer ohne Admin liest nur, Admin schreibt", async () => {
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u1" }, aktion: "praxis" }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u1" }, aktion: "stand" }).ok, true);
  const r = pruefeAufrufer({ auth: { kind: "user", userId: "u1", isAdmin: true }, aktion: "praxis", nutzer: { title: "Dr.", firstName: "A", lastName: "B" } });
  assert.deepEqual([r.ok, r.userId, r.sprecherName], [true, "u1", "Dr. A B"]);
});

await t("Aufrufer: Clara V8 nur von diesem Rechner, Sprecher vom Geraet", async () => {
  const op = { userId: "u2", name: "Dr. C" };
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "tunnel", aktion: "stand", operator: op }).grund, "anmeldung_noetig");
  assert.equal(pruefeAufrufer({ auth: { kind: "public" }, herkunft: "netz", aktion: "stand" }).grund, "anmeldung_noetig");
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "praxis", operator: op, nutzer: { isAdmin: false } }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "stand", operator: op, nutzer: { isAdmin: false } }).ok, true);
  const r = pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "mitarbeiter", operator: op, nutzer: { isAdmin: true } });
  assert.deepEqual([r.ok, r.userId, r.sprecherName], [true, "u2", "Dr. C"]);
  // Aelteres Geraet ohne verknuepften Nutzer: wie bisher
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "praxis", operator: { name: "Chef" } }).ok, true);
});

console.log(`einrichtung: ${ok} Tests gruen`);
