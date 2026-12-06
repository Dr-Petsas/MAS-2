// KI-Kolleginnen ueber Clara bestellen: Bestellblatt, Finger-Unterschrift, dann frei (06.12.2026). Start: node backend/tests/kolleginnen.test.mjs
// Ohne Firestore: alle Zugriffe ueber eine Attrappe.
import assert from "node:assert/strict";
const {
  einrichtung, pruefeAufrufer, gebuchtAus, kolleginPreis, kolleginnenStatus, sperreAktiv, zaehleBehandler,
  kolleginKarte, bestellKarte, bestellPosten, rechnungAnAus, kolleginnenBestellMailTexte, bestellungUnterschreiben, BESTELLUNG_GILT_MS,
  abrechnungSatz, bestellStandAus, KOLLEGINNEN,
} = await import("../src/clara/einrichtung.js");

let ok = 0;
async function t(name, fn) { await fn(); ok += 1; console.log("  ok -", name); }

function attrappe(billing = {}, kalender = [{ id: "k1", license: "premium" }], nutzer = null) {
  const daten = { billing: { ...billing }, kalender, bestellungen: {}, mails: [] };
  const deps = {
    billingLesen: async () => daten.billing,
    alleKalender: async () => daten.kalender,
    standorte: async () => [{ id: "L1", name: "Zahnarztpraxis Dr. Muster", street: "Hauptstr. 1", postalCode: "12345", city: "Musterstadt" }],
    mitarbeiter: async () => nutzer || [
      { id: "u1", firstName: "Eva", lastName: "Muster", title: "Dr.", email: "eva@example.org", role: "doctor", isAdmin: true },
      { id: "u2", firstName: "Tom", lastName: "Helfer", role: "assistant", isAdmin: false },
      { id: "u3", firstName: "Ina", lastName: "Zweit", title: "Dr.", role: "doctor", isAdmin: true },
    ],
    bestellungAnlegen: async (cid, b) => {
      const id = `b${Object.keys(daten.bestellungen).length + 1}`;
      daten.bestellungen[id] = { ...b, amMs: b.amMs || Date.now() };
      return id;
    },
    bestellungLesen: async (cid, id) => (daten.bestellungen[id] ? { id, ...daten.bestellungen[id] } : null),
    bestellungenWartend: async () => Object.entries(daten.bestellungen).filter(([, b]) => b.status === "wartet").map(([id, b]) => ({ id, ...b })),
    bestellungAbschliessen: async (cid, id, x) => {
      const b = daten.bestellungen[id];
      if (daten.billing.gesperrt === true) throw new Error("praxis_gesperrt");
      const neu = b.kolleginnen.filter((p) => !daten.billing.kolleginnen?.[p.id]?.aktiv);
      daten.billing.kolleginnen = { ...(daten.billing.kolleginnen || {}), ...Object.fromEntries(neu.map((p) => [p.id, { aktiv: true, seit: x.tag, quelle: "clara", gebuchtVon: b.userId }])) };
      Object.assign(b, { status: "unterschrieben", unterschrift: x.bild, unterschriebenAmMs: x.amMs });
      return { freigeschaltet: neu.map((p) => p.id) };
    },
  };
  return { daten, deps };
}
const STRICH = `data:image/png;base64,${"A".repeat(9000)}`;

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

await t("Freischalten: ohne Ja nur Preis fuer die Behandlerzahl, Abrechnung, Frage und Karte; nichts angelegt", async () => {
  const { deps, daten } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } }, [{ id: "k1" }, { id: "k2" }]);
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", userId: "u1" }, { deps });
  assert.equal(r.status, "vorschau");
  assert.equal(r.erledigt, false);
  assert.equal(r.preisMonat, 123.75);
  assert.match(r.sagen, /^Julia kostet für eure Praxis 123,75 € netto im Monat bei 2 Behandlern\. .* Soll ich dir die Bestellung für Julia zum Unterschreiben aufs Handy legen\?$/);
  assert.equal(r.card.kind, "kollegin");
  assert.equal(r.card.title, "Julia · QM");
  assert.equal(r.card.items[0].text, "123,75 € netto im Monat für 2 Behandler");
  assert.equal(Object.keys(daten.bestellungen).length, 0);
});

await t("Mehrere Kolleginnen: Preise je Kollegin und die Summe (Michael: Behandler zaehlen, Preise aufaddieren)", async () => {
  const { deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true }, marie: { aktiv: true } } }, [{ id: "k1" }, { id: "k2" }]);
  const { posten, summe } = bestellPosten(["julia", "sophie"], 2);
  assert.deepEqual(posten.map((p) => p.preis), [123.75, 373.75]);
  assert.equal(summe, 497.5);
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", weitere: ["sophie", "marie", "julia"], userId: "u1" }, { deps });
  assert.equal(r.status, "vorschau");
  assert.deepEqual(r.kolleginnen, ["julia", "sophie"]);
  assert.equal(r.preisMonat, 497.5);
  assert.match(r.sagen, /^Marie ist schon in eurem Team\. Julia kostet 123,75 €, Sophie kostet 373,75 €, jeweils netto im Monat bei 2 Behandlern\. Zusammen sind das 497,50 € netto im Monat\. .* Soll ich dir die Bestellung für Julia und Sophie zum Unterschreiben aufs Handy legen\?$/);
  assert.equal(r.card.title, "Julia und Sophie");
  assert.equal(r.card.items[2].text, "Zusammen 497,50 € netto im Monat für 2 Behandler");
});

await t("Ja bei Clara schaltet NICHT frei: das Bestellblatt kommt zum Unterschreiben aufs Handy", async () => {
  const { deps, daten } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } }, invoiceRecipient: { recipientName: "Dr. Eva Muster" } });
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true, userId: "u1" }, { deps });
  assert.equal(r.status, "unterschrift");
  assert.equal(r.erledigt, false);
  assert.equal(r.freigeschaltet, false);
  assert.equal(daten.billing.kolleginnen.julia, undefined);
  assert.match(r.sagen, /^Die Bestellung liegt jetzt auf deinem Handy: Julia für 99 € netto im Monat, Rechnung an Dr\. Eva Muster\. Bitte lies sie durch und unterschreib mit dem Finger\. Erst mit deiner Unterschrift ist Julia freigeschaltet\.$/);
  const b = daten.bestellungen[r.bestellId];
  assert.equal(b.status, "wartet");
  assert.equal(b.von, "Dr. Eva Muster");
  assert.equal(b.userId, "u1");
  assert.deepEqual(b.rechnungAn, { name: "Dr. Eva Muster", street: "Hauptstr. 1", zipCity: "12345 Musterstadt" });
  assert.equal(r.card.kind, "bestellung_unterschrift");
  assert.equal(r.card.offen, true);
  assert.equal(r.card.bestellId, r.bestellId);
  assert.equal(r.card.blatt.posten[0].preis, "99 €");
  assert.equal(r.card.blatt.von, "Dr. Eva Muster");
  assert.match(r.card.blatt.datum, /^\d\d\.\d\d\.\d{4}$/);
  assert.ok(r.card.items.some((i) => i.text === "Rechnung an Dr. Eva Muster, Hauptstr. 1, 12345 Musterstadt"));
  assert.ok(r.card.items.some((i) => i.text === "Bestellt von Dr. Eva Muster"));
});

await t("Finger-Unterschrift schaltet frei wie der Knopf in der App; Unterschrift liegt bei der Bestellung", async () => {
  const { deps, daten } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } }, [{ id: "k1" }, { id: "k2" }]);
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", weitere: ["marie"], bestaetigt: true, userId: "u1" }, { deps });
  const u = await bestellungUnterschreiben("c1", "u1", { bestellId: r.bestellId, bild: STRICH }, deps);
  assert.equal(u.ok, true);
  assert.deepEqual(u.freigeschaltet, ["julia", "marie"]);
  assert.equal(daten.billing.kolleginnen.julia.quelle, "clara");
  assert.equal(daten.billing.kolleginnen.marie.gebuchtVon, "u1");
  assert.deepEqual(Object.keys(daten.billing.kolleginnen.julia).sort(), ["aktiv", "gebuchtVon", "quelle", "seit"]);
  assert.equal(daten.bestellungen[r.bestellId].status, "unterschrieben");
  assert.equal(daten.bestellungen[r.bestellId].unterschrift, STRICH);
  assert.equal(u.card.kind, "bestellung_unterschrift");
  assert.equal(u.card.offen, false);
  assert.equal(u.card.tag, "Neu im Team");
  assert.equal(u.card.items[0].text, "Julia und Marie sind ab sofort in eurem Team");
  assert.match(u.card.items[1].text, /^Unterschrieben am \d\d\.\d\d\.\d{4} um \d\d:\d\d Uhr von Dr\. Eva Muster$/);
  assert.ok(u.card.items.some((i) => i.text === "Zusammen 247,50 € netto im Monat für 2 Behandler"));
  const nochmal = await bestellungUnterschreiben("c1", "u1", { bestellId: r.bestellId, bild: STRICH }, deps);
  assert.equal(nochmal.schon, true);
  assert.deepEqual(nochmal.freigeschaltet, []);
  const stand = await einrichtung("c1", { aktion: "kolleginnen" }, { deps });
  assert.equal(stand.team.julia, true);
});

await t("Unterschrift: nur der Besteller, nur als Admin, nur 30 Minuten, nur mit echtem Strich", async () => {
  const { deps, daten } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } });
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true, userId: "u1" }, { deps });
  const id = r.bestellId;
  assert.equal((await bestellungUnterschreiben("c1", "", { bestellId: id, bild: STRICH }, deps)).error, "kein_nutzer");
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: "", bild: STRICH }, deps)).error, "bestellung_fehlt");
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: "gibtsnicht", bild: STRICH }, deps)).error, "bestellung_fehlt");
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: id, bild: "data:image/png;base64,AAAA" }, deps)).error, "zu_kurz");
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: id, bild: "kein bild" }, deps)).error, "bild_ungueltig");
  assert.equal((await bestellungUnterschreiben("c1", "u3", { bestellId: id, bild: STRICH }, deps)).error, "nicht_besteller");
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: id, bild: STRICH }, deps, Date.now() + BESTELLUNG_GILT_MS + 60000)).error, "abgelaufen");
  assert.equal(daten.billing.kolleginnen.julia, undefined);
  // Besteller ist inzwischen kein Admin mehr
  const o = attrappe({ tarif: "kolleginnen" }, undefined, [{ id: "u1", firstName: "Eva", lastName: "Muster", isAdmin: false }]);
  const ro = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true, userId: "u1" }, { deps: o.deps });
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: ro.bestellId, bild: STRICH }, o.deps)).error, "nur_admin");
  // Praxis inzwischen gesperrt
  daten.billing.gesperrt = true;
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: id, bild: STRICH }, deps)).error, "praxis_gesperrt");
  assert.equal(daten.bestellungen[id].status, "wartet");
});

await t("Freischalten: unbekannte Kollegin, gesperrte Praxis, schon gebucht", async () => {
  const { deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { julia: { aktiv: true } } });
  assert.equal((await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "petra" }, { deps })).grund, "kollegin_unbekannt");
  assert.equal((await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", weitere: ["petra"] }, { deps })).grund, "kollegin_unbekannt");
  assert.equal((await einrichtung("c1", { aktion: "kollegin_freischalten" }, { deps })).grund, "kollegin_unbekannt");
  const da = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia" }, { deps });
  assert.equal(da.schonDa, true);
  assert.equal(da.sagen, "Julia ist schon in eurem Team.");
  const g = attrappe({ gesperrt: true });
  assert.equal((await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true }, { deps: g.deps })).grund, "praxis_gesperrt");
  assert.equal(Object.keys(g.daten.bestellungen).length, 0);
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
  const k = kolleginKarte(["sophie"], { behandler: 1, tag: "2026-12-06" });
  assert.equal(k.items[0].text, "299 € netto im Monat für 1 Behandler");
  assert.equal(k.items[3].href, KOLLEGINNEN.sophie.seite);
  assert.match(k.footer, /zum Unterschreiben/);
  assert.match(kolleginKarte(["sophie"], { behandler: 1, tag: "2026-12-06", admin: false }).footer, /nur ein Admin/);
  assert.match(abrechnungSatz("2026-12-21"), /Rest dieses Monats ist frei/);
  assert.match(abrechnungSatz("2026-12-20"), /anteilig ab heute/);
  assert.deepEqual(rechnungAnAus({}, { name: "Praxis A", street: "Weg 2", postalCode: "11111", city: "Ort" }), { name: "Praxis A", street: "Weg 2", zipCity: "11111 Ort" });
  assert.equal(rechnungAnAus({ invoiceRecipient: { recipientName: "MVZ GmbH", zipCity: "22222 Stadt" } }, { name: "Praxis A", street: "Weg 2" }).name, "MVZ GmbH");
  const b = { id: "b1", kolleginnen: bestellPosten(["julia", "marie"], 1).posten, summe: 198, behandler: 1, tag: "2026-12-06", von: "Dr. Eva Muster", email: "eva@example.org", praxis: "Praxis Test", rechnungAn: { name: "Dr. Eva Muster", street: "Hauptstr. 1", zipCity: "12345 Musterstadt" } };
  const offen = bestellKarte(b);
  assert.equal(offen.subtitle, "vom 06.12.2026");
  assert.equal(offen.blatt.summeText, "198 € netto im Monat");
  const m = kolleginnenBestellMailTexte(b, { cid: "c1", unterschriebenAmMs: new Date("2026-12-06T19:14:00Z").getTime() });
  assert.match(m.intern, /^Praxis Test hat per Clara bestellt und auf dem Handy unterschrieben\.\n\n- Julia \(QM\): 99,00 € netto im Monat\n- Marie \(Personal\): 99,00 € netto im Monat\nSumme: 198,00 € netto im Monat für 1 Behandler\n/);
  assert.match(m.intern, /Rechnung an: Dr\. Eva Muster, Hauptstr\. 1, 12345 Musterstadt/);
  assert.match(m.intern, /Bestellt und unterschrieben von Dr\. Eva Muster <eva@example\.org> am 06\.12\.2026 um 20:14 Uhr\./);
  assert.match(m.kunde, /^Hallo Dr\. Eva Muster,/);
  assert.equal(m.betreff, "Julia und Marie");
});

await t("Nur Admin bestellt und schaltet frei; Kontogewalt zaehlt nur fuer den Bestell-Stand", async () => {
  const lokal = { auth: { kind: "anon" }, herkunft: "lokal", operator: { userId: "u9" }, nutzer: { isAdmin: false } };
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "kollegin_freischalten" }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "kollegin_freischalten", kontogewalt: true }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "modul_bestellen", kontogewalt: true }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "bestellung_stand" }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "bestellung_stand", kontogewalt: true }).ok, true);
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", operator: null, nutzer: null, aktion: "bestellung_stand", kontogewalt: true }).grund, "sprecher_unbekannt");
  assert.equal(pruefeAufrufer({ ...lokal, aktion: "praxis", kontogewalt: true }).grund, "nur_admin");
});

await t("Bestell-Stand: Bestellung wartet auf Unterschrift, danach neu im Team", async () => {
  const { deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } });
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true, userId: "u1" }, { deps: { ...deps, rechnungenLesen: async () => [] } });
  const d = { ...deps, rechnungenLesen: async () => [] };
  const vor = await einrichtung("c1", { aktion: "bestellung_stand" }, { deps: d });
  assert.equal(vor.wartetAufUnterschrift, 1);
  assert.equal(vor.sagen, "Die Bestellung für Julia wartet noch auf deine Unterschrift auf dem Handy. Erst damit ist freigeschaltet.");
  assert.equal(vor.card.tag, "Wartet auf Unterschrift");
  assert.deepEqual(vor.neuImTeam, []);
  await bestellungUnterschreiben("c1", "u1", { bestellId: r.bestellId, bild: STRICH }, d);
  const nach = await einrichtung("c1", { aktion: "bestellung_stand" }, { deps: d });
  assert.equal(nach.wartetAufUnterschrift, 0);
  assert.deepEqual(nach.neuImTeam, ["julia"]);
  assert.match(nach.sagen, /^Julia ist seit dem \d\d\.\d\d\. im Team und kommt auf die nächste Monatsrechnung\.$/);
});

await t("Bestell-Stand: offene Rechnung, Kontopruefung, Zahlung erkannt, neu im Team; nie ein Kontostand", async () => {
  const jetzt = new Date("2026-12-06T19:00:00Z").getTime();
  const tag = 86400000;
  const offen = bestellStandAus({
    jetzt,
    rechnungen: [{ invoiceNumber: "RE-2026-0101", amountGross: 117.81, status: "open", source: "creditKauf", createdAtMs: jetzt - 3600000, emailSentAtMs: jetzt - 3500000 }],
    bank: { an: true, status: "ok", letzterAbrufMs: jetzt - 120000 },
    billing: { kolleginnen: { julia: { aktiv: true, seit: "2026-12-06", quelle: "clara" }, lisa: { aktiv: true, seit: "2026-01-01", quelle: "umstellung" } } },
  });
  assert.match(offen.sagen, /^Für Video-Credits ist die Rechnung RE-2026-0101 über 117,81 € vom 06\.12\. offen\. Der Zahlungseingang ist noch nicht da\. Das Konto wurde zuletzt am 06\.12\. um 19:58 Uhr geprüft\./);
  assert.match(offen.sagen, /Julia ist seit dem 06\.12\. im Team und kommt auf die nächste Monatsrechnung\.$/);
  assert.doesNotMatch(offen.sagen, /Lisa|Kontostand|Saldo/);
  assert.equal(offen.card.tag, "Wartet auf Zahlung");
  assert.equal(offen.card.items.filter((i) => i.level === "warn").length, 1);
  const knapp = bestellStandAus({ jetzt, rechnungen: [{ invoiceNumber: "RE-1", amountGross: 500, status: "open", source: "bestellung", zuNiedrig: true, eingegangen: 400 }], bank: { an: false, status: "tan_noetig" } });
  assert.match(knapp.sagen, /Eingegangen ist bisher nur 400 €, der Rest fehlt noch\. Die automatische Kontoprüfung läuft gerade nicht/);
  const fertig = bestellStandAus({ jetzt, rechnungen: [{ invoiceNumber: "RE-2", amountGross: 99, status: "paid", source: "creditKauf", paidAtMs: jetzt - tag }, { invoiceNumber: "RE-0", amountGross: 99, status: "paid", paidAtMs: jetzt - 90 * tag }] });
  assert.equal(fertig.sagen, "Die Rechnung RE-2 über 99 € ist am 05.12. als bezahlt erkannt.");
  assert.equal(fertig.card.tag, "Alles erledigt");
  assert.equal(bestellStandAus({ jetzt }).sagen, "Es ist keine Bestellung offen und keine Rechnung unbezahlt.");
  const d = { rechnungenLesen: async () => [], billingLesen: async () => null };
  assert.equal((await einrichtung("c1", { aktion: "bestellung_stand" }, { deps: d })).status, "ok");
});

console.log(`kolleginnen: ${ok} ok`);
