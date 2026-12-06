// Praxis-Einrichtung mit Clara (04.12.2026). Start: node backend/tests/einrichtung.test.mjs
import assert from "node:assert/strict";
const { gebuchtAus, modulPreis, einrichtung, einrichtungZurueck, clonrMeinStand, clonrKarte, wavSekunden, zimmerZuordnen, profilSpeichern, einrichtungsKarte, praxisKarte, teamKarte, besuchsgrundAenderungen, benachrichtigungenPatch, benachrichtigungenStand, offenePunkte, praxisFelder, mitarbeiterEingabe, pruefeAufrufer, sprechzeitenEingabe, sprechzeitenSagen, sprechzeitenKarte, arbeitszeitenAus } = await import("../src/clara/einrichtung.js");
const { mitUndo, zuruecknehmen } = await import("../src/clara/rueckgaengig.js");

let ok = 0;
async function t(name, fn) { await fn(); ok += 1; console.log("  ok -", name); }

/** Grundlagen und Clara-Kern erledigt, damit ein Modul an der Reihe ist. */
function grundlagenFertig(daten, deps) {
  deps.besuchsgruende = async () => 5;
  for (const u of Object.values(daten.nutzer)) Object.assign(u, { avatarUrl: u.avatarUrl || "a", signature: u.signature || "b" });
  for (const k of Object.values(daten.kalender)) k.availabilitySlots = [{ startTime: { hour: 8, minute: 0 }, endTime: { hour: 9, minute: 0 } }];
}

function attrappe({ standort = { id: "L1", name: "Praxis Test", street: "Weg 1", postalCode: "40210", city: "Düsseldorf", phoneNumber: "0211 1" }, vergeben = [] } = {}) {
  const daten = { standort: { ...standort }, nutzer: {}, kalender: {}, zugaenge: new Set(), log: [], liste: {}, sicherung: {}, buchbar: [], zimmer: {} };
  let n = 0;
  const deps = {
    standorte: async () => (standort ? [daten.standort] : []),
    standortSetzen: async (c, lid, f) => { Object.assign(daten.standort, f); daten.log.push(["standort", f]); },
    mitarbeiter: async () => Object.values(daten.nutzer).filter((u) => u.isEnabled !== false),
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
    kalenderAendern: async (c, lid, kid, patch) => { Object.assign(daten.kalender[kid], patch); },
    buchbareBesuchsgruende: async () => daten.buchbar || [],
    sicherungAnlegen: async (c, x) => { const id = `s${++n}`; daten.sicherung[id] = { ...x, amMs: Date.now() }; return id; },
    sicherungLesen: async (c, id) => daten.sicherung[id] || null,
    sicherungLoeschen: async (c, id) => { delete daten.sicherung[id]; },
    zimmer: async () => Object.values(daten.zimmer),
    zimmerAnlegen: async (c, lid, z) => { const id = `r${++n}`; daten.zimmer[id] = { id, ...z }; return id; },
    zimmerLoeschen: async (c, lid, rid) => { delete daten.zimmer[rid]; },
    besuchsgruendeListe: async () => Object.values(daten.gruende || {}).map((x) => ({ ...x })),
    besuchsgrundAendern: async (c, lid, id, patch) => { Object.assign(daten.gruende[id], patch); },
    nutzerAendern: async (c, uid, patch) => { Object.assign(daten.nutzer[uid], patch); },
    fotoHochladen: async (c, uid, buf) => { daten.foto = { uid, bytes: buf.length }; return `https://bild/${uid}`; },
    kalenderBildSetzen: async (c, uid, url) => { for (const k of Object.values(daten.kalender)) if (k.userId === uid) k.avatarUrl = url; },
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
  assert.deepEqual(r.offen.map((o) => o.punkt), ["mitarbeiter", "fachgruppe", "kalender"]);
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
  daten.nutzer.u1 = { id: "u1", calendarIds: ["k1"], role: "doctor", avatarUrl: "x", signature: "y" };
  daten.nutzer.u2 = { id: "u2", calendarIds: [], role: "doctor" };
  daten.kalender.k1 = { id: "k1", userId: "u1", availabilitySlots: [{}] };
  const r = await einrichtung("c1", { aktion: "stand", userId: "u2" }, { deps, mitUndo });
  assert.match(r.sagen, /Die Praxis hat Dr\. Meier schon eingerichtet\. Für dich fehlt nur noch: Kalender, Foto und Unterschrift./);
  const r1 = await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo });
  assert.match(r1.sagen, /Für dich ist alles eingerichtet/);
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

await t("Sprechzeiten: Eingabe pruefen, sortieren, Ueberschneidung melden", () => {
  const e = sprechzeitenEingabe([{ tage: ["dienstag", "montag"], von: "14:00", bis: "18:00" }, { tag: "montag", von: "8:00", bis: "12:30" }]);
  assert.deepEqual(e.fehlt, []);
  assert.deepEqual(e.bloecke.map((b) => [b.tag, b.von.hour]), [["montag", 8], ["montag", 14], ["dienstag", 14]]);
  assert.match(sprechzeitenSagen(e.bloecke), /Montag 8 bis 12:30 und 14 bis 18 Uhr, Dienstag 14 bis 18 Uhr/);
  assert.ok(sprechzeitenEingabe([{ tag: "montag", von: "12:00", bis: "08:00" }]).fehlt.length);
  assert.ok(sprechzeitenEingabe([{ tag: "mondtag", von: "08:00", bis: "12:00" }]).fehlt.length);
  assert.ok(sprechzeitenEingabe([]).fehlt.length);
  assert.deepEqual(sprechzeitenEingabe([{ tag: "montag", von: "08:00", bis: "12:00" }, { tag: "montag", von: "11:00", bis: "13:00" }]).konflikte, ["Montag"]);
});

await t("Sprechzeiten: Pausen werden herausgeschnitten, taeglich und je Tag", () => {
  const mofr = ["montag", "dienstag", "mittwoch", "donnerstag", "freitag"];
  const e = sprechzeitenEingabe([{ tage: mofr, von: "08:00", bis: "18:00" }], [{ tage: mofr, von: "12:00", bis: "13:00" }, { tag: "montag", von: "15:30", bis: "16:00" }]);
  assert.deepEqual(e.fehlt, []);
  const karte = sprechzeitenKarte(e.bloecke, {});
  assert.deepEqual([karte.woche[0].offen, karte.woche[0].pausen], [{ von: "08:00", bis: "18:00" }, [{ von: "12:00", bis: "13:00" }, { von: "15:30", bis: "16:00" }]]);
  assert.equal(karte.woche[6].offen, null);
  assert.equal(sprechzeitenSagen(e.bloecke), "Montag 8 bis 12 und 13 bis 15:30 und 16 bis 18 Uhr, Dienstag bis Freitag 8 bis 12 und 13 bis 18 Uhr");
  assert.deepEqual(sprechzeitenEingabe([{ tag: "montag", von: "08:00", bis: "12:00" }], [{ tag: "dienstag", von: "12:00", bis: "13:00" }]).pauseDaneben, ["Dienstag"]);
  assert.deepEqual(sprechzeitenEingabe([{ tag: "montag", von: "08:00", bis: "12:00" }], [{ tag: "montag", von: "07:00", bis: "13:00" }]).bloecke, []);
  assert.equal(sprechzeitenEingabe([{ tag: "montag", von: "8 Uhr", bis: "12:00" }]).fehlt.length, 1);
});

await t("Sprechzeiten: gleiche Folgetage werden zusammengefasst", () => {
  const { bloecke } = sprechzeitenEingabe([{ tage: ["montag", "dienstag", "mittwoch", "donnerstag", "freitag"], von: "08:00", bis: "12:00" }, { tag: "samstag", von: "09:00", bis: "11:00" }]);
  assert.equal(sprechzeitenSagen(bloecke), "Montag bis Freitag 8 bis 12 Uhr, Samstag 9 bis 11 Uhr");
  const oh = arbeitszeitenAus(sprechzeitenEingabe([{ tag: "montag", von: "08:00", bis: "12:00" }, { tag: "montag", von: "14:00", bis: "18:00" }]).bloecke);
  assert.deepEqual([oh.enabled, oh.monday.hasOpen, oh.monday.hasPause, oh.monday.pause.start.hour, oh.monday.open.end.hour, oh.tuesday.hasOpen], [true, true, true, 12, 18, false]);
});

function mitKalender() {
  const a = attrappe();
  a.daten.nutzer.u1 = { id: "u1", calendarIds: ["k1"], role: "doctor" };
  a.daten.kalender.k1 = { id: "k1", userId: "u1", name: "Dr. Muster", availabilitySlots: [{ id: "alt" }] };
  a.daten.kalender.k2 = { id: "k2", userId: "u9", name: "Fremd", availabilitySlots: [] };
  a.daten.buchbar = ["vm1", "vm2"];
  return a;
}
const MOFR = [{ tage: ["montag", "freitag"], von: "08:00", bis: "12:00" }];

await t("Sprechzeiten: Vorschau, dann nur im eigenen Kalender schreiben, zuruecknehmen", async () => {
  const { daten, deps } = mitKalender();
  const v = await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: MOFR }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.match(v.sagen, /bisherigen Sprechzeiten ersetze ich/);
  assert.equal(v.card.kind, "sprechzeiten");
  assert.equal(v.card.woche.length, 7);
  assert.deepEqual(v.card.woche[0], { tag: "Montag", bloecke: [{ von: "08:00", bis: "12:00" }], offen: { von: "08:00", bis: "12:00" }, pausen: [], geaendert: true });
  assert.equal(v.card.woche[1].geaendert, false);
  assert.deepEqual(v.card.woche[1].bloecke, []);
  assert.deepEqual(daten.kalender.k1.availabilitySlots, [{ id: "alt" }]);
  const r = await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: MOFR, bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  const p = await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: MOFR, pausen: [{ tag: "samstag", von: "12:00", bis: "13:00" }] }, { deps, mitUndo });
  assert.match(p.sagen, /Samstag liegt die Pause/);
  const slots = daten.kalender.k1.availabilitySlots;
  assert.equal(slots.length, 2);
  assert.deepEqual([slots[0].startDate, slots[0].startTime, slots[0].isRepeating, slots[0].calendarId], ["2026-01-05", { hour: 8, minute: 0 }, true, "k1"]);
  assert.equal(slots[0].color, "#fcdde8");
  assert.equal(r.card.farbe, "#fcdde8");
  assert.deepEqual(slots[0].allowedVisitMotives.map((a) => a.visitMotiveId), ["vm1", "vm2"]);
  assert.equal(daten.kalender.k1.openingHours.enabled, true);
  assert.deepEqual(daten.kalender.k2.availabilitySlots, []);
  assert.match(r.undo.id, /^sprechzeiten:/);
  const z = await einrichtungZurueck("c1", r.undo, deps);
  assert.equal(z.ok, true);
  assert.deepEqual(daten.kalender.k1.availabilitySlots, [{ id: "alt" }]);
  assert.equal(daten.kalender.k1.openingHours.enabled, false);
  assert.equal((await einrichtungZurueck("c1", r.undo, deps)).ok, false);
});

await t("Sprechzeiten: Karte markiert nur geaenderte Tage", async () => {
  const { daten, deps } = mitKalender();
  daten.kalender.k1.availabilitySlots = [{ isRepeating: true, startDate: "2026-01-05", startTime: { hour: 8, minute: 0 }, endTime: { hour: 12, minute: 0 } }];
  const v = await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: MOFR }, { deps, mitUndo });
  assert.deepEqual(v.card.woche.map((x) => x.geaendert), [false, false, false, false, true, false, false]);
});

await t("Sprechzeiten: per Stimme geaenderter Tag kommt nach vorne", async () => {
  const { deps } = mitKalender();
  const erst = await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: MOFR }, { deps, mitUndo });
  assert.equal(erst.card.fokus, undefined);
  const zwei = await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: MOFR, pausen: [{ tag: "freitag", von: "10:00", bis: "10:30" }] }, { deps, mitUndo });
  assert.equal(zwei.card.fokus, 4);
  assert.ok(zwei.card.fokusId);
  const alle = await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: [{ tage: ["montag", "dienstag", "mittwoch", "donnerstag", "freitag"], von: "09:00", bis: "12:00" }] }, { deps, mitUndo });
  assert.equal(alle.card.fokus, undefined);
});

await t("Sprechzeiten: ohne Sprecher, ohne eigenen Kalender, ohne Besuchsgruende abgelehnt", async () => {
  const { daten, deps } = mitKalender();
  assert.equal((await einrichtung("c1", { aktion: "sprechzeiten", zeiten: MOFR, bestaetigt: true }, { deps, mitUndo })).grund, "sprecher_unbekannt");
  daten.nutzer.u3 = { id: "u3", calendarIds: [] };
  assert.equal((await einrichtung("c1", { aktion: "sprechzeiten", userId: "u3", zeiten: MOFR, bestaetigt: true }, { deps, mitUndo })).grund, "kein_eigener_kalender");
  daten.buchbar = [];
  assert.equal((await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1", zeiten: MOFR, bestaetigt: true }, { deps, mitUndo })).grund, "keine_besuchsgruende");
  assert.deepEqual(daten.kalender.k1.availabilitySlots, [{ id: "alt" }]);
});

await t("Aufrufer: Sprechzeiten darf jeder fuer sich, aber nur mit bekanntem Sprecher", () => {
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u1" }, aktion: "sprechzeiten" }).ok, true);
  const op = { userId: "u2", name: "Dr. C" };
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "sprechzeiten", operator: op, nutzer: { isAdmin: false } }).ok, true);
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "sprechzeiten", operator: { name: "Chef" } }).grund, "sprecher_unbekannt");
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "sprechzeiten", operator: op, nutzer: null }).grund, "sprecher_unbekannt");
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "tunnel", aktion: "sprechzeiten", operator: op, nutzer: {} }).grund, "anmeldung_noetig");
});


await t("zimmerZuordnen: genauer Vergleich ohne Gross/Klein und Leerzeichen, keine Doppelten", () => {
  const da = [{ id: "r1", name: "Zimmer 1" }, { id: "r2", name: "Labor" }];
  const r = zimmerZuordnen([" zimmer  1", "Labor", "LABOR", "Röntgen", ""], da);
  assert.deepEqual(r.treffer.map((z) => z.id), ["r1", "r2"]);
  assert.deepEqual(r.neu, ["Röntgen"]);
});

function mitZimmern(admin = false) {
  const x = attrappe();
  x.daten.nutzer.u1 = { id: "u1", role: "doctor", isAdmin: admin, roomIds: ["r2"] };
  x.daten.zimmer = { r1: { id: "r1", name: "Zimmer 1", cardinality: 1 }, r2: { id: "r2", name: "Zimmer 2", cardinality: 2 } };
  return x;
}

await t("Zimmer: ohne Namen Liste, dann Vorschau, schreiben, zuruecknehmen", async () => {
  const { daten, deps } = mitZimmern();
  const l = await einrichtung("c1", { aktion: "zimmer", userId: "u1" }, { deps, mitUndo });
  assert.equal(l.status, "auswahl");
  assert.match(l.sagen, /Zimmer 1, Zimmer 2\. Dir zugeordnet: Zimmer 2\./);
  const v = await einrichtung("c1", { aktion: "zimmer", userId: "u1", zimmer: ["zimmer 1"] }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.equal(v.card.kind, "auswahl");
  assert.deepEqual(v.card.optionen.map((o) => [o.text, !!o.gewaehlt]), [["Zimmer 1", true], ["Zimmer 2", false]]);
  assert.deepEqual(daten.nutzer.u1.roomIds, ["r2"]);
  const r = await einrichtung("c1", { aktion: "zimmer", userId: "u1", zimmer: ["zimmer 1"], bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  assert.deepEqual(daten.nutzer.u1.roomIds, ["r1"]);
  const z = await zuruecknehmen("c1", r.undo, { einrichtungZurueck: (c, u) => einrichtungZurueck(c, u, deps) });
  assert.equal(z.ok, true);
  assert.deepEqual(daten.nutzer.u1.roomIds, ["r2"]);
});

await t("Zimmer: unbekannter Name nur als Admin neu angelegt, Rueckgaengig loescht es wieder", async () => {
  const kein = mitZimmern(false);
  const n = await einrichtung("c1", { aktion: "zimmer", userId: "u1", zimmer: ["Röntgen"], bestaetigt: true }, { deps: kein.deps, mitUndo });
  assert.equal(n.status, "rueckfrage");
  assert.match(n.sagen, /Röntgen gibt es in der Praxis nicht\. Vorhanden sind: Zimmer 1, Zimmer 2/);
  assert.equal(Object.keys(kein.daten.zimmer).length, 2);
  const { daten, deps } = mitZimmern(true);
  const r = await einrichtung("c1", { aktion: "zimmer", userId: "u1", zimmer: ["Zimmer 2", "Röntgen"], bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  const neu = Object.values(daten.zimmer).find((z) => z.name === "Röntgen");
  assert.equal(neu.cardinality, 3);
  assert.deepEqual(daten.nutzer.u1.roomIds, ["r2", neu.id]);
  await zuruecknehmen("c1", r.undo, { einrichtungZurueck: (c, u) => einrichtungZurueck(c, u, deps) });
  assert.equal(daten.zimmer[neu.id], undefined);
  assert.deepEqual(daten.nutzer.u1.roomIds, ["r2"]);
});

await t("Zimmer: ohne Sprecher abgelehnt, Aufrufer ohne Admin erlaubt", async () => {
  const { deps } = mitZimmern();
  assert.equal((await einrichtung("c1", { aktion: "zimmer", zimmer: ["Zimmer 1"] }, { deps, mitUndo })).grund, "sprecher_unbekannt");
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "zimmer", operator: { userId: "u1" }, nutzer: { isAdmin: false } }).ok, true);
});


await t("Foto/Unterschrift: Clara oeffnet das Popup, offene Punkte fuer Behandler", async () => {
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = { id: "u1", role: "doctor", calendarIds: [] };
  const f = await einrichtung("c1", { aktion: "foto", userId: "u1" }, { deps, mitUndo });
  assert.equal(f.status, "ok");
  assert.equal(f.card.kind, "profil_foto");
  assert.equal(f.card.offen, true);
  const u = await einrichtung("c1", { aktion: "unterschrift", userId: "u1" }, { deps, mitUndo });
  assert.equal(u.card.kind, "unterschrift");
  assert.equal((await einrichtung("c1", { aktion: "foto" }, { deps, mitUndo })).grund, "sprecher_unbekannt");
  const offen = offenePunkte({ standort: { name: "X" }, mitarbeiter: [daten.nutzer.u1], kalender: [], besuchsgruende: 1, ich: daten.nutzer.u1 });
  assert.deepEqual(offen.filter((o) => o.ebene === "persoenlich").map((o) => o.punkt), ["kalender", "foto", "unterschrift"]);
});

await t("profilSpeichern: nur gueltige Bilder, nur beim gekoppelten Nutzer, Foto auch an den Kalender", async () => {
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = { id: "u1", role: "doctor" };
  daten.kalender.k1 = { id: "k1", userId: "u1" };
  daten.kalender.k2 = { id: "k2", userId: "u2" };
  assert.equal((await profilSpeichern("c1", "", { art: "foto", bild: "data:image/jpeg;base64,AAAA" }, deps)).error, "kein_nutzer");
  assert.equal((await profilSpeichern("c1", "u9", { art: "foto", bild: "data:image/jpeg;base64,AAAA" }, deps)).error, "kein_nutzer");
  assert.equal((await profilSpeichern("c1", "u1", { art: "foto", bild: "data:image/png;base64,AAAA" }, deps)).error, "bild_ungueltig");
  assert.equal((await profilSpeichern("c1", "u1", { art: "passwort", bild: "x" }, deps)).error, "art_unbekannt");
  const f = await profilSpeichern("c1", "u1", { art: "foto", bild: "data:image/jpeg;base64,AAAA" }, deps);
  assert.equal(f.ok, true);
  assert.equal(daten.nutzer.u1.avatarUrl, "https://bild/u1");
  assert.equal(daten.kalender.k1.avatarUrl, "https://bild/u1");
  assert.equal(daten.kalender.k2.avatarUrl, undefined);
  assert.equal(f.card.offen, false);
  assert.equal((await profilSpeichern("c1", "u1", { art: "unterschrift", bild: "data:image/png;base64,AAAA" }, deps)).error, "zu_kurz");
  const lang = "data:image/png;base64," + "A".repeat(9000);
  assert.equal((await profilSpeichern("c1", "u1", { art: "unterschrift", bild: lang }, deps)).ok, true);
  assert.equal(daten.nutzer.u1.signature, lang);
});


await t("Cockpit: Gruppen wie im Menue, Fortschritt, naechster Punkt, Satz zum Antippen", async () => {
  const ich = { id: "u1", role: "doctor", calendarIds: ["k1"], roomIds: ["r1"], avatarUrl: "x" };
  const k = einrichtungsKarte({
    standort: { name: "Praxis Test", street: "Weg 1", postalCode: "40210", city: "D", phoneNumber: "1" },
    mitarbeiter: [ich, { id: "u2" }], besuchsgruende: 5, buchbar: 3, fachgruppe: "zahnmedizin",
    zimmer: [{ id: "r1", name: "Zimmer 1" }],
    kalender: [{ id: "k1", name: "Dr. A", availabilitySlots: [{ startTime: { hour: 8, minute: 0 }, endTime: { hour: 12, minute: 30 } }] }],
    ich,
  });
  assert.equal(k.kind, "einrichtung");
  assert.deepEqual(k.gruppen.map((g) => g.titel), ["Grundlagen", "Clara & CalendR", "Für dich"]);
  assert.deepEqual(k.gruppen.map((g) => g.phase), [1, 2, 2]);
  assert.equal(k.gesamt, 11);
  assert.equal(k.erledigt, 9);
  assert.equal(k.naechster, "benachrichtigungen");
  assert.equal(k.gruppen[2].punkte[1].wert, "4,5 h pro Woche");
  assert.equal(k.gruppen[0].punkte[3].wert, "Zahnmedizin");
  assert.equal(k.gruppen[0].punkte[1].titel, "Team & Zugänge");
  assert.ok(k.gruppen.every((g) => g.punkte.every((p) => p.sagen)));
  const { deps } = attrappe();
  const r = await einrichtung("c1", { aktion: "stand" }, { deps, mitUndo });
  assert.equal(r.card.kind, "einrichtung");
  assert.equal(r.card.gruppen.length, 2);
});


await t("Praxisdaten-Karte: ohne Felder Stand mit Luecken, Vorschau markiert Neues mit altem Wert", async () => {
  const { daten, deps } = attrappe({ standort: { id: "L1", name: "Praxis Test", street: "Weg 1", postalCode: "40210", city: "Düsseldorf" } });
  const a = await einrichtung("c1", { aktion: "praxis" }, { deps, mitUndo });
  assert.equal(a.status, "auswahl");
  assert.match(a.sagen, /fehlt noch: Telefon, E-Mail/);
  assert.equal(a.card.kind, "formular");
  assert.deepEqual(a.card.felder.map((f) => f.status), ["ok", "ok", "ok", "ok", "fehlt", "fehlt"]);
  const v = await einrichtung("c1", { aktion: "praxis", felder: { phoneNumber: "0211 5", city: "Köln" } }, { deps, mitUndo });
  const stadt = v.card.felder.find((f) => f.key === "city");
  assert.deepEqual([stadt.status, stadt.wert, stadt.vorher], ["neu", "Köln", "Düsseldorf"]);
  assert.equal(v.card.felder.find((f) => f.key === "phoneNumber").vorher, undefined);
  assert.equal(daten.standort.city, "Düsseldorf");
  assert.equal(praxisKarte({ name: "X" }).satz, "Praxisdaten: {label} ist {wert}.");
});


await t("Fachgruppe: Auswahl zum Antippen, Vorschau zeigt das Paket", async () => {
  const { deps } = attrappe();
  const u = await einrichtung("c1", { aktion: "fachgruppe" }, { deps, mitUndo });
  assert.equal(u.card.kind, "auswahl");
  assert.equal(u.card.optionen.length, 25);
  assert.equal(u.card.optionen[0].text, "Allgemein- und Viszeralchirurgie");
  assert.equal(u.card.satz, "Unsere Fachgruppe ist {wahl}.");
  const v = await einrichtung("c1", { aktion: "fachgruppe", fachgruppe: "zahnmedizin" }, { deps, mitUndo });
  assert.equal(v.card.kind, "fachgruppe");
});


await t("Team-Karte: ohne Person das Team, Rueckfrage zeigt Fehlendes, Vorschau die neue Person", async () => {
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = { id: "u1", title: "Dr.", firstName: "Anna", lastName: "Meier", role: "doctor", calendarIds: ["k1"], isAdmin: true };
  const a = await einrichtung("c1", { aktion: "mitarbeiter" }, { deps, mitUndo });
  assert.equal(a.status, "auswahl");
  assert.deepEqual(a.card.leute.map((l) => [l.name, l.rolle, l.kalender, l.admin]), [["Dr. Anna Meier", "Behandler", true, true]]);
  const r = await einrichtung("c1", { aktion: "mitarbeiter", person: { vorname: "Ben" } }, { deps, mitUndo });
  assert.equal(r.status, "rueckfrage");
  assert.deepEqual(r.card.neu.fehlt, ["Nachnamen", "Rolle"]);
  const v = await einrichtung("c1", { aktion: "mitarbeiter", person: { vorname: "Ben", nachname: "Kurz", rolle: "assistant" } }, { deps, mitUndo });
  assert.equal(v.card.neu.name, "Ben Kurz");
  assert.equal(v.card.neu.rolle, "Assistenz");
  assert.equal(teamKarte([]).heading, "0 Personen");
});


await t("besuchsgrundAenderungen: genauer Name, Dauer in 5er-Schritten, unbekannt gemeldet", () => {
  const liste = [{ id: "v1", name: "Kontrolle", duration: 15, allowOnlineBooking: true }, { id: "v2", name: "PZR", duration: 60, allowOnlineBooking: false }];
  const r = besuchsgrundAenderungen([{ name: "pzr", online: true }, { name: "Kontrolle", dauer: 20 }, { name: "Bleaching", online: true }, { name: "PZR", dauer: 7 }], liste);
  assert.deepEqual(r.aenderungen, [{ id: "v2", name: "PZR", online: true }, { id: "v1", name: "Kontrolle", dauer: 20 }]);
  assert.deepEqual(r.unbekannt, ["Bleaching"]);
  assert.equal(r.fehler.length, 1);
});

await t("Besuchsgruende: Liste, Vorschau, schreiben, neu online in Claras Sprechzeiten, zuruecknehmen", async () => {
  const { daten, deps } = attrappe();
  daten.gruende = { v1: { id: "v1", name: "Kontrolle", duration: 15, allowOnlineBooking: true, cardinality: 1 }, v2: { id: "v2", name: "PZR", duration: 60, allowOnlineBooking: false, cardinality: 2 } };
  daten.kalender.k1 = { id: "k1", availabilitySlots: [{ id: "clara-1-0-x", allowedVisitMotives: [{ visitMotiveId: "v1", patientTypes: ["all"] }] }, { id: "hand", allowedVisitMotives: [] }] };
  const l = await einrichtung("c1", { aktion: "besuchsgruende" }, { deps, mitUndo });
  assert.equal(l.status, "auswahl");
  assert.equal(l.card.heading, "1 von 2 online buchbar");
  const v = await einrichtung("c1", { aktion: "besuchsgruende", aenderungen: [{ name: "PZR", online: true, dauer: 45 }] }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  const pzr = v.card.gruende.find((g) => g.name === "PZR");
  assert.deepEqual([pzr.online, pzr.onlineNeu, pzr.dauer, pzr.dauerVorher], [true, true, 45, 60]);
  assert.equal(daten.gruende.v2.allowOnlineBooking, false);
  const r = await einrichtung("c1", { aktion: "besuchsgruende", aenderungen: [{ name: "PZR", online: true, dauer: 45 }], bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "ok");
  assert.deepEqual([daten.gruende.v2.allowOnlineBooking, daten.gruende.v2.duration], [true, 45]);
  assert.deepEqual(daten.kalender.k1.availabilitySlots[0].allowedVisitMotives.map((m) => m.visitMotiveId), ["v1", "v2"]);
  assert.deepEqual(daten.kalender.k1.availabilitySlots[1].allowedVisitMotives, []);
  await zuruecknehmen("c1", r.undo, { einrichtungZurueck: (c, u) => einrichtungZurueck(c, u, deps) });
  assert.deepEqual([daten.gruende.v2.allowOnlineBooking, daten.gruende.v2.duration], [false, 60]);
  assert.deepEqual(daten.kalender.k1.availabilitySlots[0].allowedVisitMotives.map((m) => m.visitMotiveId), ["v1"]);
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", aktion: "besuchsgruende", operator: { userId: "u1" }, nutzer: { isAdmin: false } }).grund, "nur_admin");
});


await t("Benachrichtigungen: Vorgaben, Patch nur Geaendertes, 2. Erinnerung naeher am Termin, Absender", () => {
  const st = benachrichtigungenStand(undefined);
  assert.deepEqual([st.firstReminderEnabled, st.firstReminderHoursBefore, st.secondReminderEnabled], [true, 24, false]);
  const a = benachrichtigungenPatch({ erinnerung2: true, erinnerung2Stunden: 2, recall: true, absender: "Muster Zahn" }, st);
  assert.deepEqual(a.patch, { secondReminderEnabled: true, customSenderName: "MusterZahn", useCustomSenderName: true, reminderSmsEnabled: true });
  assert.equal(a.fehler.length, 0);
  assert.equal(benachrichtigungenPatch({ erinnerung2: true, erinnerung2Stunden: 48 }, st).fehler.length, 1);
  assert.equal(benachrichtigungenPatch({ erinnerung1Stunden: 3 }, st).fehler.length, 1);
  assert.equal(benachrichtigungenPatch({ absender: "Zahnärzte Düsseldorf" }, st).fehler.length, 1);
  assert.deepEqual(benachrichtigungenPatch({ erinnerung1: false }, st).patch, { firstReminderEnabled: false, reminderSmsEnabled: false });
});

await t("Benachrichtigungen: Karte als Patientenweg, Vorschau, schreiben, zuruecknehmen", async () => {
  const { daten, deps } = attrappe();
  deps.standortSetzen = async (c, lid, f) => { daten.standort.notificationsSettings = { ...(daten.standort.notificationsSettings || {}), ...(f.notificationsSettings || {}) }; };
  const l = await einrichtung("c1", { aktion: "benachrichtigungen" }, { deps, mitUndo });
  assert.equal(l.status, "auswahl");
  assert.deepEqual(l.card.weg.map((w) => w.key), ["bestaetigung", "erinnerung1", "erinnerung2", "termin", "bewertungEmail", "bewertungSms", "folgetermin", "recall"]);
  const v = await einrichtung("c1", { aktion: "benachrichtigungen", einstellungen: { erinnerung1Stunden: 48 } }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.equal(v.card.weg[1].stundenNeu, true);
  assert.equal(daten.standort.notificationsSettings, undefined);
  const r = await einrichtung("c1", { aktion: "benachrichtigungen", einstellungen: { erinnerung1Stunden: 48 }, bestaetigt: true }, { deps, mitUndo });
  assert.equal(daten.standort.notificationsSettings.firstReminderHoursBefore, 48);
  await zuruecknehmen("c1", r.undo, { einrichtungZurueck: (c, u) => einrichtungZurueck(c, u, deps) });
  assert.equal(daten.standort.notificationsSettings.firstReminderHoursBefore, 24);
  assert.equal(daten.standort.notificationsSettings.reminderSmsEnabled, true);
});

await t("Phasen: SignR bei den Grundlagen, gebuchte Module zuletzt und sie zaehlen; modul liest Stand", async () => {
  const standort = { name: "P", street: "W", postalCode: "1", city: "D", phoneNumber: "1" };
  const mit = einrichtungsKarte({ standort, mitarbeiter: [], kalender: [], besuchsgruende: 0, module: { dokumente: 3, avatare: 0, terminals: null, agenten: 1 } });
  assert.deepEqual(mit.gruppen.map((g) => [g.titel, g.phase]), [["Grundlagen", 1], ["Clara & CalendR", 2], ["Gebuchte Module", 3]]);
  assert.deepEqual(mit.gruppen[0].punkte.at(-1), { punkt: "modul_dokumente", titel: "SignR-Dokumente", erledigt: true, wert: "3 Dokumente", sagen: "Richte SignR ein." });
  assert.deepEqual(mit.gruppen[2].punkte.map((p) => [p.punkt, p.erledigt, p.wert]), [
    ["modul_clonr", false, "noch nicht eingerichtet"], ["modul_telefon", true, "1 Agent aktiv"], ["modul_selfcheckin", false, "Stand unbekannt"],
  ]);
  assert.equal(mit.gesamt, 4 + 1 + 2 + 3);
  assert.equal(mit.naechster, "mitarbeiter"); // Grundlagen zuerst, Module zuletzt
  const { deps } = attrappe({ standort: { id: "L1", ...standort } });
  deps.besuchsgruende = async () => 5;
  deps.module = async () => ({ dokumente: 0, avatare: 2, terminals: 1, agenten: 0 });
  const r = await einrichtung("c1", { aktion: "modul", modul: "telefon" }, { deps, mitUndo });
  assert.equal(r.anzahl, 0);
  assert.match(r.sagen, /Telefon-Agenten ist noch nicht eingerichtet/);
  assert.match((await einrichtung("c1", { aktion: "modul", modul: "signr" }, { deps, mitUndo })).sagen, /SignR-Dokumente ist noch nicht/);
  assert.equal((await einrichtung("c1", { aktion: "modul", modul: "xyz" }, { deps, mitUndo })).status, "rueckfrage");
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u" }, aktion: "modul" }).ok, true);
});

await t("ClonR je Behandler: Stand aus Avatar, Stimme, Videos; Foto vom Handy wird Avatar", async () => {
  const ich = { id: "u1", calendarIds: ["k1"], role: "doctor", lastName: "Muster", firstName: "Anna", title: "Dr." };
  const kalender = [{ id: "k1", userId: "u1" }, { id: "k2", userId: "u2" }];
  const stand = {
    avatare: [{ id: "a2", calendarId: "k2", originalPhotoUrl: "x", status: "completed" }],
    stimmen: [{ id: "v1", userId: "u1", status: "inProgress" }],
    besuchsgruende: [{ id: "g1", online: true, videoGroups: [{ calendarId: "k1", videoGroupId: "vg" }] }, { id: "g2", online: true, videoGroups: [{ calendarId: "k2", videoGroupId: "vg2" }] }, { id: "g3", online: false, videoGroups: [{ calendarId: "k1", videoGroupId: "external" }] }],
  };
  const m = clonrMeinStand({ ich, kalender, stand });
  assert.deepEqual([m.kalender, !!m.avatar, !!m.stimme, m.stimmeFertig, m.videos, m.online], ["k1", false, true, false, 1, 2]);
  const k = clonrKarte(m);
  assert.equal(k.kind, "einrichtung");
  assert.equal(k.naechster, "clonr_foto");
  assert.equal(k.gruppen[0].punkte[2].wert, "1 von 2 Besuchsgründen");

  const { daten, deps } = attrappe();
  daten.nutzer.u1 = ich;
  daten.kalender.k1 = kalender[0];
  deps.clonrStand = async () => stand;
  grundlagenFertig(daten, deps);
  deps.clonrAvatarSpeichern = async (c, x) => { daten.avatar = { ...x, bytes: x.puffer.length }; return { id: "neu", url: "u" }; };
  const r = await einrichtung("c1", { aktion: "clonr", userId: "u1" }, { deps, mitUndo });
  assert.match(r.sagen, /beliebiger Reihenfolge/);
  const st = await einrichtung("c1", { aktion: "clonr_stimme", userId: "u1" }, { deps, mitUndo });
  assert.equal(st.card.kind, "clonr_stimme"); // Stimme geht auch ohne Foto
  assert.match(st.sagen, /runde Feld/);
  assert.match(st.context, /Ich bin damit einverstanden/); // Clara kennt den Vorlesetext
  assert.match(r.context, /ClonR: Videos/);
  const f = await einrichtung("c1", { aktion: "clonr_foto", userId: "u1" }, { deps, mitUndo });
  assert.equal(f.card.kind, "clonr_foto");
  assert.equal(f.card.offen, true);
  const bild = "data:image/jpeg;base64," + Buffer.from("jpegdaten").toString("base64");
  const s = await profilSpeichern("c1", "u1", { art: "clonr_foto", bild }, deps);
  assert.equal(s.ok, true);
  assert.deepEqual([daten.avatar.kalender, daten.avatar.name, daten.avatar.avatarId, daten.avatar.bytes], ["k1", "Dr. Anna Muster", "", 9]);
  assert.equal((await profilSpeichern("c1", "u1", { art: "clonr_foto", bild: "data:image/png;base64,xx" }, deps)).ok, false);
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u1" }, aktion: "clonr_foto" }).ok, true);
  const c = einrichtungsKarte({ standort: {}, mitarbeiter: [ich], kalender, besuchsgruende: 1, ich, clonr: m });
  assert.equal(c.gruppen.find((g) => g.titel === "Gebuchte Module").punkte.find((p) => p.punkt === "clonr").wert, "Foto fehlt · Stimme fehlt · 1 Video");
});

function wav(sek, rate = 24000) {
  const n = Math.round(sek * rate) * 2, b = Buffer.alloc(44 + n);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}

await t("ClonR: Stimme vom Handy (WAV, Mindestlaenge), dann Videos erst nach Ja, ohne doppeltes Starten", async () => {
  assert.equal(Math.round(wavSekunden(wav(12))), 12);
  assert.equal(wavSekunden(Buffer.from("kein wav")), 0);
  const ich = { id: "u1", calendarIds: ["k1"], role: "doctor", lastName: "Muster" };
  const stand = {
    avatare: [{ id: "a1", calendarId: "k1", originalPhotoUrl: "x", status: "completed", sourceType: "photo" }],
    stimmen: [],
    besuchsgruende: [{ id: "g1", name: "Kontrolle", online: true, videoGroups: [] }, { id: "g2", name: "PZR", online: true, videoGroups: [] }, { id: "g3", name: "Schmerz", online: false, videoGroups: [] }],
  };
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = ich;
  daten.kalender.k1 = { id: "k1", userId: "u1" };
  deps.clonrStand = async () => stand;
  grundlagenFertig(daten, deps);
  deps.clonrStimmeSpeichern = async (c, x) => { stand.stimmen.push({ id: "v1", userId: x.uid, status: "completed" }); daten.stimme = x; return { id: "v1" }; };
  deps.clonrSkripte = async () => [{ id: "s1", motiv: "g1", text: "Hallo" }, { id: "s3", motiv: "g3", text: "x" }];
  const gestartet = [];
  deps.clonrVideoStarten = async (x) => { gestartet.push(x); await new Promise((r) => setTimeout(r, 30)); };
  deps.clonrVideosVon = async () => [];
  deps.creditsStand = async () => ({ freiUebrig: 10, euroJeCredit: 0.1, jeVierSek: 5 });
  const uebersetzt = [];
  deps.clonrUebersetzen = async (text, lang) => `[${lang}] ${text}`;
  deps.clonrSkriptSprache = async (c, sid, lang, text) => uebersetzt.push([sid, lang, text]);

  assert.match((await einrichtung("c1", { aktion: "clonr", userId: "u1" }, { deps, mitUndo })).sagen, /[Dd]eine Stimme/);
  assert.equal((await einrichtung("c1", { aktion: "clonr_videos", userId: "u1" }, { deps, mitUndo })).grund, "stimme_fehlt");
  const a = await einrichtung("c1", { aktion: "clonr_stimme", userId: "u1" }, { deps, mitUndo });
  assert.equal(a.card.kind, "clonr_stimme");
  const kurzB = "data:audio/wav;base64," + wav(3).toString("base64");
  assert.equal((await profilSpeichern("c1", "u1", { art: "clonr_stimme", bild: kurzB }, deps)).error, "zu_kurz");
  const gut = await profilSpeichern("c1", "u1", { art: "clonr_stimme", bild: "data:audio/wav;base64," + wav(20).toString("base64") }, deps);
  assert.equal(gut.ok, true);
  assert.equal(daten.stimme.voiceId, "");

  const v = await einrichtung("c1", { aktion: "clonr_videos", userId: "u1" }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.match(v.sagen, /ein Video .*für Kontrolle auf Deutsch\. Das kostet etwa 5 Credits\. Ihr habt noch 10 Credits\..*1 weitere fehlt noch das Sprechskript.*komfortabler/);
  assert.equal(gestartet.length, 0);
  const ja = await einrichtung("c1", { aktion: "clonr_videos", userId: "u1", bestaetigt: true }, { deps, mitUndo });
  assert.equal(ja.gestartet, 1);
  const doppelt = await einrichtung("c1", { aktion: "clonr_videos", userId: "u1", bestaetigt: true }, { deps, mitUndo });
  assert.equal(doppelt.laeuft, true);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(gestartet.map((x) => [x.avatarId, x.voiceId, x.scriptId, x.visitMotiveId, x.calendarId, x.locationId]), [["a1", "v1", "s1", "g1", "k1", "L1"]]);
  assert.equal((await einrichtung("c1", { aktion: "clonr_videos", userId: "u1", gruende: ["Bleaching"] }, { deps, mitUndo })).status, "rueckfrage");
  assert.equal((await einrichtung("c1", { aktion: "clonr_videos", userId: "u1", sprachen: ["tr"] }, { deps, mitUndo })).grund, "sprache");
  // Weitere Sprache: erst uebersetzen, dann Video in dieser Sprache; Deutsch gibt es (laut Videoliste) schon.
  deps.clonrVideosVon = async () => [{ scriptId: "s1", language: "de", status: "finished" }];
  gestartet.length = 0;
  const en = await einrichtung("c1", { aktion: "clonr_videos", userId: "u1", sprachen: ["de", "en"], bestaetigt: true }, { deps, mitUndo });
  assert.equal(en.gestartet, 1);
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(uebersetzt, [["s1", "en", "[en] Hallo"]]);
  assert.deepEqual(gestartet.map((x) => [x.scriptId, x.targetLanguage]), [["s1", "en"]]);
});

await t("Modular: nicht gebuchte Apps fehlen im Cockpit, Clara richtet sie nicht ein; ohne Billing alles an", async () => {
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = { id: "u1", role: "doctor", calendarIds: ["k1"] };
  daten.kalender.k1 = { userId: "u1", name: "Dr. A" };
  deps.module = async () => ({ dokumente: 1, avatare: 0, terminals: 0, agenten: 0 });
  deps.clonrStand = async () => ({ avatare: [], stimmen: [], besuchsgruende: [] });
  const offen = await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo });
  assert.deepEqual(offen.nichtGebucht, []);
  assert.ok(offen.card.gruppen.some((g) => g.titel === "Clara & CalendR"));
  assert.ok(offen.card.gruppen.flatMap((g) => g.punkte).some((p) => p.punkt === "clonr"));
  deps.gebucht = async () => ({ calendr: false, signr: false, clonr: false, callr: true, campaignr: true, selfcheckin: true });
  const r = await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo });
  assert.deepEqual(r.nichtGebucht.sort(), ["calendr", "clonr", "signr"]);
  const titel = r.card.gruppen.map((g) => g.titel);
  assert.ok(!titel.includes("Clara & CalendR"), titel.join());
  const punkte = r.card.gruppen.flatMap((g) => g.punkte).map((p) => p.punkt);
  for (const p of ["clonr", "sprechzeiten", "modul_dokumente", "modul_clonr", "buchung"]) assert.ok(!punkte.includes(p), p);
  assert.ok(punkte.includes("praxis") && punkte.includes("foto") && punkte.includes("modul_telefon"));
  assert.ok(!/Sprechzeiten/.test(r.sagen), r.sagen);
  for (const aktion of ["clonr", "clonr_videos", "sprechzeiten", "besuchsgruende"]) {
    const x = await einrichtung("c1", { aktion, userId: "u1" }, { deps, mitUndo });
    assert.equal(x.status, "nicht_gebucht", aktion);
  }
  assert.match((await einrichtung("c1", { aktion: "clonr" }, { deps, mitUndo })).sagen, /^ClonR ist für eure Praxis noch nicht gebucht\. Es kostet 99 € netto im Monat\. Soll ich dir die Bestellung zum Unterschreiben aufs Handy legen\?/);
  assert.match((await einrichtung("c1", { aktion: "sprechzeiten", userId: "u1" }, { deps, mitUndo })).sagen, /^CalendR ist für eure Praxis nicht gebucht\. .*Pickadoc-Team/);
  assert.equal((await einrichtung("c1", { aktion: "modul", modul: "dokumente" }, { deps, mitUndo })).status, "nicht_gebucht");
  assert.equal((await profilSpeichern("c1", "u1", { art: "clonr_foto", bild: "data:image/jpeg;base64,AAAA" }, deps)).error, "nicht_gebucht");
  assert.notEqual((await einrichtung("c1", { aktion: "praxis", userId: "u1" }, { deps, mitUndo })).status, "nicht_gebucht");
  // Lesefehler beim Billing sperrt niemanden aus.
  deps.gebucht = async () => { throw new Error("weg"); };
  assert.notEqual((await einrichtung("c1", { aktion: "clonr", userId: "u1" }, { deps, mitUndo })).status, "nicht_gebucht");
});

await t("Gebucht wie auf der Plattform: Lizenzen, Pakete, Superuser-Schalter, Testabo", () => {
  const kal = [{ id: "k1", license: "premium" }, { id: "k2", license: "free" }];
  // Ohne Billing (Altbestand): Lizenz am Kalender zaehlt.
  assert.deepEqual(gebuchtAus({ kalender: kal, standort: {} }),
    { calendr: true, signr: true, clonr: true, callr: false, campaignr: false, selfcheckin: false });
  assert.equal(gebuchtAus({ kalender: [{ id: "k1", license: "free" }], standort: {} }).clonr, false);
  const billing = { useEntitlements: true, subscriptions: { core: { enabled: true, licenseCount: 1, assignedCalendarIds: ["k2"] }, crew: { tier: "none" } },
    locationPackages: { L1: { frontdesk: { enabled: true } } }, appOverrides: {}, practiceApps: { selfcheckin: false } };
  const g = gebuchtAus({ billing, kalender: kal, locationId: "L1" });
  assert.deepEqual(g, { calendr: true, signr: true, clonr: true, callr: true, campaignr: true, selfcheckin: false });
  assert.equal(gebuchtAus({ billing: { ...billing, calendarAppOverrides: { k2: { clonr: false } } }, kalender: kal, locationId: "L1" }).clonr, false);
  assert.equal(gebuchtAus({ billing: { ...billing, appOverrides: { clonr: false } }, kalender: kal, locationId: "L1" }).clonr, false);
  assert.equal(gebuchtAus({ billing, kalender: kal, locationId: "L2" }).callr, false);
  // Testabo: alles frei, abgelaufen: normal.
  const jetzt = Date.parse("2026-12-04T12:00:00Z");
  assert.equal(gebuchtAus({ billing, kalender: kal, locationId: "L2", client: { trialEndsAt: "2026-12-10" }, jetzt }).callr, true);
  assert.equal(gebuchtAus({ billing, kalender: kal, locationId: "L2", client: { trialEndsAt: "2026-12-01" }, jetzt }).callr, false);
  // Neue Praxis ohne Kalender: CalendR gehoert dazu.
  assert.equal(gebuchtAus({ billing, kalender: [], locationId: "L1" }).calendr, true);
});

await t("Reihenfolge: erst Grundlagen, dann Module; Wunsch gemerkt; Nachgebuchtes erkannt und vorgeschlagen", async () => {
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = { id: "u1", role: "doctor", calendarIds: ["k1"] };
  daten.kalender.k1 = { id: "k1", userId: "u1" };
  deps.clonrStand = async () => ({ avatare: [], stimmen: [], besuchsgruende: [] });
  deps.module = async () => ({ dokumente: 2, avatare: 0, terminals: 0, agenten: 0 });
  let gebucht = { calendr: true, signr: true, clonr: true, callr: false, campaignr: false, selfcheckin: false };
  deps.gebucht = async () => gebucht;
  // "Richte ClonR ein" bei offenen Grundlagen: erst die Grundlagen, Wunsch gemerkt.
  const w = await einrichtung("c1", { aktion: "modul", modul: "clonr", userId: "u1" }, { deps, mitUndo });
  assert.equal(w.status, "erst_grundlagen");
  assert.match(w.sagen, /^Gern richten wir ClonR ein\. Vorher .* Als Erstes: Fachgruppe\./);
  assert.equal(daten.liste.modulWunsch, "clonr");
  // Erstes Mal: nichts ist "neu", das Gebuchte wird gemerkt.
  const s1 = await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo });
  assert.deepEqual(s1.neuGebucht, []);
  assert.deepEqual(daten.liste.moduleBekannt, ["clonr"]);
  assert.match(s1.sagen, /Danach richten wir deine gebuchten Module ein: ClonR\./);
  // Grundlagen fertig: Clara schlaegt das Modul vor.
  grundlagenFertig(daten, deps);
  const s2 = await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo });
  assert.match(s2.sagen, /Die Grundlagen stehen\. Jetzt kommen deine gebuchten Module: ClonR\. Wollen wir mit ClonR loslegen\?/);
  assert.ok(s2.card.gruppen.find((g) => g.phase === 3).punkte.some((p) => p.punkt === "clonr"));
  // Telefon wird nachgebucht: erkannt, gemerkt, vorgeschlagen - auch beim naechsten Mal noch, bis es steht.
  gebucht = { ...gebucht, callr: true };
  const s3 = await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo });
  assert.deepEqual(s3.neuGebucht, ["callr"]);
  assert.match(s3.sagen, /^Neu freigeschaltet: das Telefon-Modul\./);
  assert.match(s3.sagen, /Wollen wir mit ClonR loslegen?/); // der eigene Wunsch geht vor
  assert.deepEqual((await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo })).neuGebucht, ["callr"]);
  deps.module = async () => ({ dokumente: 2, avatare: 0, terminals: 0, agenten: 1 });
  assert.deepEqual((await einrichtung("c1", { aktion: "stand", userId: "u1" }, { deps, mitUndo })).neuGebucht, []);
  // Grundlagen fertig: "Richte ClonR ein" geht direkt in den ClonR.
  const c = await einrichtung("c1", { aktion: "modul", modul: "clonr", userId: "u1" }, { deps, mitUndo });
  assert.equal(c.card.kind, "einrichtung");
  assert.match(c.sagen, /Foto/);
  assert.equal(daten.liste.modulWunsch, "");
});

await t("Bestellen: Preis wie Homepage; das Ja schaltet nichts frei, es legt das Bestellblatt für Vera aufs Handy", async () => {
  assert.equal(modulPreis("clonr", 1), 99);
  assert.equal(modulPreis("clonr", 3), 148.5);
  assert.equal(modulPreis("selfcheckin", 1), null);
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = { id: "u1", role: "doctor", calendarIds: ["k1"], isAdmin: true, email: "a@p.de", title: "Dr.", lastName: "Muster" };
  daten.nutzer.u2 = { id: "u2", role: "doctor" };
  daten.kalender.k1 = { id: "k1", userId: "u1" };
  grundlagenFertig(daten, deps);
  deps.clonrStand = async () => ({ avatare: [], stimmen: [], besuchsgruende: [] });
  let gebucht = { calendr: true, signr: true, clonr: false, callr: false, campaignr: false, selfcheckin: false };
  deps.gebucht = async () => gebucht;
  // Preis wie auf Bestellblatt und Rechnung: nach den Behandler-Kalendern der Praxis (hier zwei).
  const ohneClonr = { calendarAppOverrides: { k1: { clonr: false }, k2: { clonr: false } } };  // Bestandspraxis ohne ClonR
  daten.billing = structuredClone(ohneClonr);
  deps.billingLesen = async () => daten.billing;
  deps.alleKalender = async () => [{ id: "k1", license: "premium" }, { id: "k2", license: "premium" }];
  deps.bestellungAnlegen = async (c, b) => { daten.bestellung = b; return "b1"; };
  // Den frueheren Weg (Ja am Telefon -> sofort frei) darf es nicht mehr geben.
  deps.modulBestellen = async () => { daten.altBestellt = true; };
  const angebot = await einrichtung("c1", { aktion: "modul", modul: "clonr", userId: "u1" }, { deps, mitUndo });
  assert.equal(angebot.bestellbar, true);
  assert.match(angebot.sagen, /123,75 € netto im Monat bei 2 Behandlern\. Soll ich dir die Bestellung zum Unterschreiben aufs Handy legen\?/);
  const v = await einrichtung("c1", { aktion: "modul_bestellen", modul: "clonr", userId: "u1" }, { deps, mitUndo });
  assert.equal(v.status, "vorschau");
  assert.match(v.sagen, /^ClonR gehört zu Vera\. Vera kostet für eure Praxis 123,75 € netto im Monat bei 2 Behandlern\./);
  assert.equal(v.modul, "clonr");
  assert.equal(v.kollegin, "vera");
  assert.equal(v.preisMonat, 123.75);
  assert.equal(daten.bestellung, undefined);
  const r = await einrichtung("c1", { aktion: "modul_bestellen", modul: "clonr", userId: "u1", bestaetigt: true }, { deps, mitUndo });
  assert.equal(r.status, "unterschrift");
  assert.equal(r.freigeschaltet, false);
  assert.equal(r.erledigt, false);
  assert.equal(r.bestellId, "b1");
  assert.equal(r.card.kind, "bestellung_unterschrift");
  assert.match(r.sagen, /liegt jetzt auf deinem Handy: Vera für 123,75 € netto im Monat/);
  assert.equal(daten.bestellung.art, "kolleginnen");
  assert.equal(daten.bestellung.status, "wartet");
  assert.deepEqual(daten.bestellung.kolleginnen.map((p) => p.id), ["vera"]);
  assert.equal(daten.altBestellt, undefined);
  assert.deepEqual(daten.billing, ohneClonr, "ohne Unterschrift ist nichts freigeschaltet");
  // Ist Vera inzwischen im Team (unterschrieben), geht dieselbe Aktion gleich mit ClonR weiter.
  gebucht = { ...gebucht, clonr: true };
  const w = await einrichtung("c1", { aktion: "modul_bestellen", modul: "clonr", userId: "u1", bestaetigt: true }, { deps, mitUndo });
  assert.equal(w.card.kind, "einrichtung");
  assert.match(w.sagen, /Foto/);
  gebucht = { ...gebucht, clonr: false };
  assert.equal((await einrichtung("c1", { aktion: "modul_bestellen", modul: "selfcheckin", userId: "u1", bestaetigt: true }, { deps, mitUndo })).grund, "nicht_bestellbar");
  // Rechte: nur Admin mit bekanntem Sprecher.
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u2" }, aktion: "modul_bestellen" }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u1", isAdmin: true }, aktion: "modul_bestellen" }).ok, true);
  assert.equal(pruefeAufrufer({ auth: { kind: "service" }, aktion: "modul_bestellen" }).grund, "sprecher_unbekannt");
  assert.equal(pruefeAufrufer({ auth: { kind: "service" }, aktion: "modul_bestellen", operator: { userId: "u2" }, nutzer: { id: "u2" } }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ auth: { kind: "service" }, aktion: "modul_bestellen", operator: { userId: "u1" }, nutzer: { id: "u1", isAdmin: true } }).ok, true);
});

await t("Alte Kopplung ohne Nutzer: Zuordnung ueber den Namen nur bei genau einem Treffer", async () => {
  const { nutzerZuNamen } = await import("../src/clara/devices.js");
  const n = [{ id: "a", title: "Dr.", firstName: "Michael", lastName: "Petsas" }, { id: "b", title: "Dr.", firstName: "Anna", lastName: "Meier" },
    { id: "c", firstName: "Anna", lastName: "Meier" }, { id: "p", firstName: "X", lastName: "Y", role: "patient" }, { id: "d", firstName: "Weg", lastName: "Da", isEnabled: false }];
  assert.equal(nutzerZuNamen(n, "Dr. Michael Petsas"), "a");
  assert.equal(nutzerZuNamen(n, "michael petsas"), "a");
  assert.equal(nutzerZuNamen(n, "Anna Meier"), null); // zwei Treffer
  assert.equal(nutzerZuNamen(n, "X Y"), null); // Patient
  assert.equal(nutzerZuNamen(n, "Weg Da"), null); // deaktiviert
  assert.equal(nutzerZuNamen(n, "Michael"), null);
  assert.equal(nutzerZuNamen(n, ""), null);
});

await t("Wissen: jede Aktion hat ein Wofuer, der Stand bringt alles mit", async () => {
  const { WISSEN, mitWissen, EINRICHTUNG_AKTIONEN } = await import("../src/clara/einrichtung.js");
  for (const a of EINRICHTUNG_AKTIONEN.filter((x) => x !== "stand")) assert.ok(WISSEN[a], `Wissen fehlt: ${a}`);
  const r = mitWissen("stand", { ok: true, sagen: "x", context: "alt" });
  assert.match(r.context, /^alt\n/);
  for (const w of ["Zimmer:", "Unterschrift:", "Profilfoto:", "Stimmklon"]) assert.ok(r.context.includes(w), w);
  assert.equal(mitWissen("gibtsnicht", { ok: true }).context, undefined);
});

await t("Team lesen: Zimmer, Sprechzeiten, Foto und Unterschrift je Person; Name nur abgeglichen", async () => {
  const { personFinden, steckbrief, steckbriefSatz } = await import("../src/clara/einrichtung.js");
  const leute = [
    { id: "u1", title: "Dr.", firstName: "Michael", lastName: "Petsas", role: "doctor", roomIds: ["r1"], avatarUrl: "x" },
    { id: "u2", firstName: "Theodosios", lastName: "Patrikis", role: "doctor", roomIds: ["r2", "r3"], signature: "data:" },
    { id: "u3", firstName: "Anna", lastName: "Patrikis", role: "assistant" },
  ];
  assert.deepEqual(personFinden(leute, "Herr Dr. Petsas").map((u) => u.id), ["u1"]);
  assert.equal(personFinden(leute, "Patrikis").length, 2);
  assert.deepEqual(personFinden(leute, "Theodosios Patrikis").map((u) => u.id), ["u2"]);
  const kalender = [{ id: "k2", userId: "u2", name: "Patrikis", availabilitySlots: [{ isRepeating: true, startDate: "2026-01-05", startTime: { hour: 8, minute: 0 }, endTime: { hour: 12, minute: 30 } }] }];
  const zimmer = [{ id: "r1", name: "Behandlung 1" }, { id: "r2", name: "Behandlung 2" }, { id: "r3", name: "Scan Zimmer" }];
  const p = steckbrief(leute[1], { kalender, zimmer });
  assert.deepEqual([p.rolle, p.zimmer, p.kalender, p.foto, p.unterschrift], ["Ärztin/Arzt", ["Behandlung 2", "Scan Zimmer"], ["Patrikis"], false, true]);
  assert.match(steckbriefSatz(p), /Zimmer: Behandlung 2, Scan Zimmer\. Sprechzeiten: Montag 8 bis 12:30 Uhr\. Unterschrift ist hinterlegt\. Foto fehlt noch\./);

  const { daten, deps } = attrappe();
  daten.nutzer.u2 = leute[1]; daten.nutzer.u3 = leute[2];
  deps.zimmer = async () => zimmer;
  deps.kalender = async () => kalender;
  const r = await einrichtung("c1", { aktion: "team", person: "Theodosios Patrikis" }, { deps, mitUndo });
  assert.match(r.sagen, /^Theodosios Patrikis, Ärztin\/Arzt\. Zimmer: Behandlung 2, Scan Zimmer/);
  const m = await einrichtung("c1", { aktion: "team", person: "Patrikis" }, { deps, mitUndo });
  assert.equal(m.grund, "mehrdeutig");
  const alle = await einrichtung("c1", { aktion: "team" }, { deps, mitUndo });
  assert.match(alle.sagen, /Theodosios Patrikis: Behandlung 2, Scan Zimmer/);
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u3" }, aktion: "team" }).ok, true); // lesen darf jeder
});

await t("Melden ans Team: deaktivierter Zugang erkannt, Sperre gegen Mail-Flut, Text", async () => {
  const { zugangFehlt, sollMelden, meldeText } = await import("../src/clara/einrichtung.js");
  const { daten, deps } = attrappe();
  daten.nutzer.u1 = { id: "u1", role: "doctor", isEnabled: false };
  deps.clonrStand = async () => ({ avatare: [], stimmen: [], besuchsgruende: [] });
  assert.equal((await zugangFehlt("c1", "u1", deps)).grund, "zugang_deaktiviert");
  assert.equal((await zugangFehlt("c1", "u9", deps)).grund, "sprecher_unbekannt");
  const r = await einrichtung("c1", { aktion: "clonr_stimme", userId: "u1" }, { deps, mitUndo });
  assert.equal(r.grund, "zugang_deaktiviert");
  assert.equal(sollMelden("cX", "zugang_deaktiviert", 1000), true);
  assert.equal(sollMelden("cX", "zugang_deaktiviert", 2000), false);
  assert.equal(sollMelden("cX", "zugang_deaktiviert", 1000 + 3600001), true);
  assert.equal(sollMelden("cX", "nur_admin", 1000), false);
  assert.match(meldeText({ cid: "c1", praxis: "P", grund: "zugang_deaktiviert", aktion: "clonr_stimme", sprecher: "Dr. A", wann: "jetzt" }), /deaktiviert[\s\S]*Dr\. A[\s\S]*clonr_stimme/);
});

console.log(`einrichtung: ${ok} Tests gruen`);
