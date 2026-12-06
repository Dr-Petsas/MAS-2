// KI-Kolleginnen ueber Clara freischalten (06.12.2026). Start: node backend/tests/kolleginnen.test.mjs
// Ohne Firestore: alle Zugriffe ueber eine Attrappe.
import assert from "node:assert/strict";
const {
  einrichtung, pruefeAufrufer, gebuchtAus, kolleginPreis, kolleginnenStatus, sperreAktiv, zaehleBehandler,
  kolleginKarte, freischaltMailTexte, abrechnungSatz, KOLLEGINNEN,
} = await import("../src/clara/einrichtung.js");

let ok = 0;
async function t(name, fn) { await fn(); ok += 1; console.log("  ok -", name); }

function attrappe(billing = {}, kalender = [{ id: "k1", license: "premium" }]) {
  const daten = { billing: { ...billing }, kalender, gebucht: [] };
  const deps = {
    billingLesen: async () => daten.billing,
    alleKalender: async () => daten.kalender,
    mitarbeiter: async () => [{ id: "u1", firstName: "Eva", lastName: "Muster", title: "Dr.", email: "eva@example.org", role: "doctor", isAdmin: true }],
    kolleginFreischalten: async (cid, b) => {
      if (daten.billing.kolleginnen?.[b.id]?.aktiv) return { schonDa: true };
      daten.billing.kolleginnen = { ...(daten.billing.kolleginnen || {}), [b.id]: { aktiv: true, seit: b.tag, quelle: "clara", gebuchtVon: b.userId } };
      daten.gebucht.push(b);
      return { schonDa: false };
    },
  };
  return { daten, deps };
}

await t("Preise wie pickadoc.ai: Grundpreis, +25 % je weiterem Behandler, Clara +129 €", async () => {
  assert.equal(kolleginPreis("julia", 1), 99);
  assert.equal(kolleginPreis("julia", 3), 148.5);
  assert.equal(kolleginPreis("sophie", 2), 373.75);
  assert.equal(kolleginPreis("clara", 3), 457);
  assert.equal(zaehleBehandler([{ id: "a" }, { id: "b", internal: true }, { id: "c", isDeleted: true }, { id: "d", license: "disabled" }, { id: "e" }], ["e"]), 1);
});

await t("Status: Kolleginnen-Tarif zaehlt nur Buchungen, Bestand auch alte Felder", async () => {
  const kal = [{ id: "k1", license: "premium" }];
  const neu = kolleginnenStatus({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true, seit: "2026-01-01" } } }, kal);
  assert.equal(neu.clara.gebucht, true);
  assert.equal(neu.julia.gebucht, false);
  assert.equal(neu.vera.gebucht, false);
  const alt = kolleginnenStatus({ locationPackages: { L1: { mas: { enabled: true } } }, masModules: { qm: false } }, kal);
  assert.equal(alt.clara.gebucht, true);
  assert.equal(alt.vera.gebucht, true);
  assert.equal(alt.julia.gebucht, false);
  assert.equal(alt.marie.gebucht, true);
  assert.equal(alt.marie.quelle, "bestand");
  const spaeter = kolleginnenStatus({ tarif: "kolleginnen", kolleginnen: { julia: { aktiv: true, seit: "2099-01-01" } } }, kal);
  assert.equal(spaeter.julia.gebucht, false);
});

await t("Sperre nur im Kolleginnen-Tarif oder fuer eine Testpraxis; Not-Aus", async () => {
  assert.equal(sperreAktiv("c1", {}, {}), false);
  assert.equal(sperreAktiv("c1", { tarif: "kolleginnen" }, {}), true);
  assert.equal(sperreAktiv("c1", {}, { MAS_KOLLEGINNEN_SPERRE: "c0, c1" }), true);
  assert.equal(sperreAktiv("c1", { tarif: "kolleginnen" }, { MAS_KOLLEGINNEN_SPERRE: "aus" }), false);
});

await t("Stand: wer dabei ist, wer fehlt, mit Preis", async () => {
  const { deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true }, vera: { aktiv: true } } });
  const r = await einrichtung("c1", { aktion: "kolleginnen" }, { deps });
  assert.equal(r.status, "ok");
  assert.equal(r.team.clara, true);
  assert.equal(r.team.julia, false);
  assert.equal(r.sperre, true);
  assert.equal(r.kolleginnen.find((k) => k.id === "julia").preis, 99);
  assert.match(r.sagen, /^Im Team sind Clara, Vera\. Noch nicht dabei: Bianca \(Telefon\)/);
});

await t("Freischalten: ohne Ja nur Preis, Abrechnung, Frage und Karte; nichts geschrieben", async () => {
  const { deps, daten } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } }, [{ id: "k1" }, { id: "k2" }]);
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", userId: "u1" }, { deps });
  assert.equal(r.status, "vorschau");
  assert.equal(r.erledigt, false);
  assert.equal(r.preisMonat, 123.75);
  assert.match(r.sagen, /^Julia kostet für eure Praxis 123,75 € netto im Monat bei 2 Behandler\. Sie ist sofort im Team\. .* Soll ich Julia verbindlich freischalten\?$/);
  assert.equal(r.card.kind, "kollegin");
  assert.equal(r.card.title, "Julia · QM");
  assert.equal(daten.gebucht.length, 0);
});

await t("Freischalten mit Ja: gebucht wie in der App (quelle clara), Karte 'Neu im Team'", async () => {
  const { deps, daten } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } });
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true, userId: "u1" }, { deps });
  assert.equal(r.status, "ok");
  assert.equal(r.erledigt, true);
  assert.match(r.sagen, /^Erledigt: Julia ist ab sofort in eurem Team\./);
  assert.equal(daten.billing.kolleginnen.julia.quelle, "clara");
  assert.equal(daten.billing.kolleginnen.julia.gebuchtVon, "u1");
  assert.equal(daten.gebucht[0].von, "Dr. Eva Muster");
  assert.equal(daten.gebucht[0].email, "eva@example.org");
  assert.equal(r.card.tag, "Neu im Team");
  const nochmal = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true, userId: "u1" }, { deps });
  assert.equal(nochmal.schonDa, true);
  assert.equal(daten.gebucht.length, 1);
});

await t("Freischalten: unbekannte Kollegin, gesperrte Praxis, schon gebucht", async () => {
  const { deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { julia: { aktiv: true } } });
  assert.equal((await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "petra" }, { deps })).grund, "kollegin_unbekannt");
  assert.equal((await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia" }, { deps })).schonDa, true);
  const g = attrappe({ gesperrt: true });
  assert.equal((await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true }, { deps: g.deps })).grund, "praxis_gesperrt");
  assert.equal(g.daten.gebucht.length, 0);
});

await t("Recht: Freischalten nur Admin mit bekanntem Sprecher, Stand darf jeder", async () => {
  const lokal = { auth: { kind: "anon" }, herkunft: "lokal" };
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "kollegin_freischalten", operator: { userId: "u1" }, nutzer: { isAdmin: false } }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "kollegin_freischalten", operator: null, nutzer: null }).grund, "sprecher_unbekannt");
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "kollegin_freischalten", operator: { userId: "u1" }, nutzer: { isAdmin: true } }).ok, true);
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "kollegin_freischalten", herkunft: "netz", auth: { kind: "anon" }, operator: { userId: "u1" }, nutzer: { isAdmin: true } }).ok, false);
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u2", isAdmin: false }, herkunft: "netz", aktion: "kolleginnen" }).ok, true);
  assert.equal(pruefeAufrufer({ auth: { kind: "user", userId: "u2", isAdmin: false }, herkunft: "netz", aktion: "kollegin_freischalten" }).grund, "nur_admin");
});

await t("Gebuchte Kollegin oeffnet ihre Apps (Vera -> ClonR), Superuser-Schalter hat Vorrang", async () => {
  const kal = [{ id: "k1", license: "free" }];
  assert.equal(gebuchtAus({ billing: { useEntitlements: true }, kalender: kal, locationId: "L1" }).clonr, false);
  assert.equal(gebuchtAus({ billing: { useEntitlements: true, kolleginnen: { vera: { aktiv: true } } }, kalender: kal, locationId: "L1" }).clonr, true);
  assert.equal(gebuchtAus({ billing: { useEntitlements: true, kolleginnen: { vera: { aktiv: true } }, appOverrides: { clonr: false } }, kalender: kal, locationId: "L1" }).clonr, false);
  assert.equal(gebuchtAus({ billing: { useEntitlements: true, kolleginnen: { lisa: { aktiv: true } } }, kalender: kal, locationId: "L1" }).campaignr, true);
});

await t("Karten und Mailtexte", async () => {
  const k = kolleginKarte("sophie", { preis: 299, behandler: 1, tag: "2026-12-06" });
  assert.equal(k.items[0].text, "299 € netto im Monat für 1 Behandler");
  assert.equal(k.items[3].href, KOLLEGINNEN.sophie.seite);
  assert.match(kolleginKarte("sophie", { preis: 299, behandler: 1, tag: "2026-12-06", admin: false }).footer, /nur ein Admin/);
  assert.match(abrechnungSatz("2026-12-21"), /Rest dieses Monats ist frei/);
  assert.match(abrechnungSatz("2026-12-20"), /anteilig ab heute/);
  const m = freischaltMailTexte({ praxis: "Praxis Test", cid: "c1", name: "Julia", aufgabe: "QM", tag: "2026-12-06", preis: 99, behandler: 1, von: "Dr. Eva Muster", email: "eva@example.org" });
  assert.match(m.intern, /^Praxis Test hat Julia \(QM\) am 2026-12-06 per Clara freigeschaltet\. 99,00 € netto im Monat für 1 Behandler, anteilig ab heute\./);
  assert.match(m.kunde, /^Hallo Dr\. Eva Muster,/);
});

console.log(`kolleginnen: ${ok} ok`);
