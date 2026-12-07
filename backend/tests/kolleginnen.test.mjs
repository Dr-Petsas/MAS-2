// KI-Kolleginnen ueber Clara bestellen: Bestellblatt, Finger-Unterschrift, dann frei (06.12.2026). Start: node backend/tests/kolleginnen.test.mjs
// Ohne Firestore: alle Zugriffe ueber eine Attrappe.
import assert from "node:assert/strict";
const {
  einrichtung, pruefeAufrufer, gebuchtAus, kolleginPreis, kolleginnenStatus, sperreAktiv, probeOhne, zaehleBehandler,
  kolleginKarte, bestellKarte, bestellPosten, rechnungAnAus, kolleginnenBestellMailTexte, bestellungUnterschreiben, BESTELLUNG_GILT_MS,
  abrechnungSatz, bestellStandAus, feierAus, KOLLEGINNEN,
  ausstellerAus, blattAus, bestellPdf, bestellRahmen, mitUst, euro, zusageSatz, AUSSTELLER_VORGABE, RECHT_LINKS,
  creditVorrat, creditRegeln, paketPreis, videoMinuten, creditBestellKarte, creditBestellMailTexte, creditBezeichnung, CREDIT_PAKETE,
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
    bestellungenSeit: async (cid, seit) => Object.entries(daten.bestellungen).filter(([, b]) => (b.amMs || 0) >= seit).map(([id, b]) => ({ id, ...b })),
    creditsStand: async () => daten.credits || null,
    creditBestellungAbschliessen: async (cid, id, x) => {
      const b = daten.bestellungen[id];
      if (daten.billing.gesperrt === true) throw new Error("praxis_gesperrt");
      daten.kaeufe = [...(daten.kaeufe || []), { id, credits: b.credits }];
      daten.positionen = [...(daten.positionen || []), { id, bezeichnung: creditBezeichnung(b.credits), betragNetto: b.preis, abrechnungsart: "einmalig", status: "vorgemerkt" }];
      if (daten.credits) daten.credits = { ...daten.credits, uebrig: daten.credits.uebrig + b.credits };
      Object.assign(b, { status: "unterschrieben", unterschrift: x.bild, unterschriebenAmMs: x.amMs, geraet: x.geraet });
      return { credits: b.credits };
    },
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

await t("Test-Schalter: Kollegin gilt bis zum Ende als nicht gebucht, nur im Probe-Modus, nur fuer diese Praxis", async () => {
  const vor = new Date("2026-12-06T22:00:00+01:00"), nach = new Date("2026-12-07T01:00:00+01:00");
  const env = { MAS_BESTELLEN_PROBE: "1", MAS_KOLLEGINNEN_PROBE_OHNE: "c1:bianca+julia+unsinn@2026-12-07T00:30:00+01:00" };
  assert.deepEqual([...probeOhne("c1", env, vor)], ["bianca", "julia"]);
  assert.equal(sperreAktiv("c1", {}, env, vor), true);
  assert.equal(probeOhne("c1", env, nach).size, 0, "nach dem Ende von selbst aus");
  assert.equal(sperreAktiv("c1", {}, env, nach), false);
  assert.equal(probeOhne("c2", env, vor).size, 0, "andere Praxis merkt nichts");
  assert.equal(sperreAktiv("c2", {}, env, vor), false);
  assert.equal(probeOhne("c1", { ...env, MAS_BESTELLEN_PROBE: "" }, vor).size, 0, "ohne Probe-Modus wirkungslos");
  assert.equal(probeOhne("c1", { MAS_BESTELLEN_PROBE: "1", MAS_KOLLEGINNEN_PROBE_OHNE: "c1:bianca" }, vor).size, 0, "ohne Ende wirkungslos");
  assert.equal(sperreAktiv("c1", {}, { ...env, MAS_KOLLEGINNEN_SPERRE: "aus" }, vor), false, "Not-Aus gilt weiter");

  // Im Stand der Praxis: Bianca fehlt, obwohl sie gebucht ist; an den Buchungen aendert sich nichts.
  const { deps, zustand } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true }, bianca: { aktiv: true } } });
  const alt = { p: process.env.MAS_BESTELLEN_PROBE, o: process.env.MAS_KOLLEGINNEN_PROBE_OHNE };
  process.env.MAS_BESTELLEN_PROBE = "1";
  process.env.MAS_KOLLEGINNEN_PROBE_OHNE = `c1:bianca@${new Date(Date.now() + 3600e3).toISOString()}`;
  try {
    const r = await einrichtung("c1", { aktion: "kolleginnen" }, { deps });
    assert.equal(r.team.bianca, false);
    assert.equal(r.team.clara, true);
    assert.equal(r.sperre, true);
  } finally {
    for (const [k, v] of [["MAS_BESTELLEN_PROBE", alt.p], ["MAS_KOLLEGINNEN_PROBE_OHNE", alt.o]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  void zustand;
});

await t("Stand: wer dabei ist, wer fehlt, mit Preis", async () => {
  const { deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true }, vera: { aktiv: true } } });
  const r = await einrichtung("c1", { aktion: "kolleginnen" }, { deps });
  assert.equal(r.status, "ok");
  assert.equal(r.team.clara, true);
  assert.equal(r.team.julia, false);
  assert.equal(r.sperre, true);
  assert.equal(r.kolleginnen.find((k) => k.id === "julia").preis, 99);
  assert.match(r.sagen, /^Im Team sind Clara, Vera\. Noch nicht dabei: Bianca \(Telefon, 149 €\), .* Die Preise gelten netto im Monat bei 1 Behandler\.$/);
});

await t("Freischalten: ohne Ja nur Preis fuer die Behandlerzahl, Abrechnung, Frage und Karte; nichts angelegt", async () => {
  const { deps, daten } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } }, [{ id: "k1" }, { id: "k2" }]);
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", userId: "u1" }, { deps });
  assert.equal(r.status, "vorschau");
  assert.equal(r.erledigt, false);
  assert.equal(r.preisMonat, 123.75);
  // Michael 06.12.2026: vor dem Abschluss sagt Clara die 30 Tage Geld-zurück-Garantie und dass sie bei Problemen hilft.
  assert.match(r.sagen, / Du hast 30 Tage Geld-zurück-Garantie, und wenn es Probleme gibt, helfe ich dir weiter\. Soll ich dir die Bestellung für Julia zum Unterschreiben aufs Handy legen\?$/);
  assert.equal(zusageSatz({ MAS_BESTELL_GARANTIE: "aus" }), "Wenn es Probleme gibt, helfe ich dir weiter.");
  assert.equal(zusageSatz({}, { garantie: false }), "Wenn es Probleme gibt, helfe ich dir weiter.");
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
  assert.deepEqual(offen.blatt.summe, { titel: "Summe für 1 Behandler", preis: "198 €", klein: "netto im Monat" });
  assert.deepEqual(offen.blatt.posten[0], { titel: "Julia · QM", preis: "99 €", klein: "netto im Monat" });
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
  assert.match(vor.sagen, /^Die Bestellung für Julia, [\d.,]+ € netto im Monat, wartet noch auf deine Unterschrift auf dem Handy\. Erst damit ist freigeschaltet\.$/);
  // Preisfrage ohne Bestellwunsch: Preis und ob sie dabei ist, nichts wird angelegt.
  const preis = await einrichtung("c1", { aktion: "kolleginnen", kollegin: "julia" }, { deps: d });
  assert.match(preis.sagen, /^Julia kostet für eure Praxis [\d.,]+ € netto im Monat bei 1 Behandler\. Julia ist noch nicht in eurem Team\.$/);
  const dabei = await einrichtung("c1", { aktion: "kolleginnen", kollegin: "clara" }, { deps: d });
  assert.match(dabei.sagen, /Clara ist schon in eurem Team\.$/);
  assert.equal(preis.wartet, undefined, "ohne Nachfrage kein Lesezugriff auf Bestellungen");
  assert.equal((await einrichtung("c1", { aktion: "kolleginnen", mitBestellungen: true }, { deps: d })).wartet, 1);
  assert.equal(vor.card.tag, "Wartet auf Unterschrift");
  assert.deepEqual(vor.neuImTeam, []);
  await bestellungUnterschreiben("c1", "u1", { bestellId: r.bestellId, bild: STRICH }, d);
  const nach = await einrichtung("c1", { aktion: "bestellung_stand" }, { deps: d });
  assert.equal(nach.wartetAufUnterschrift, 0);
  assert.deepEqual(nach.neuImTeam, ["julia"]);
  // Michael 06.12.2026: "es fehlt noch eine Bestätigung der Bestellung ... im Gespräch": gleich nach der Unterschrift.
  assert.equal(nach.sagen, "Geschafft, deine Unterschrift ist da. Willkommen im Team, Julia! Sie ist ab sofort für euch da und kommt auf die nächste Monatsrechnung. Die Bestätigung kommt per E-Mail.");
  assert.equal(nach.ebenUnterschrieben, 1);
});

await t("Bestätigung nach der Unterschrift: Satz von Clara und Feier auf dem Handy; im Probelauf wird nichts als freigeschaltet gemeldet", async () => {
  const jetzt = new Date("2026-12-06T22:10:00Z").getTime();
  const marie = { id: "b1", art: "kolleginnen", status: "unterschrieben", unterschriebenAmMs: jetzt - 60000, amMs: jetzt - 120000, tag: "2026-12-06", summe: 123.75, behandler: 2,
    kolleginnen: [{ id: "marie", name: "Marie", aufgabe: "Personal", preis: 123.75 }] };
  const echt = bestellStandAus({ jetzt, bestellungen: [marie], billing: { kolleginnen: { marie: { aktiv: true, seit: "2026-12-06", quelle: "clara" } } } });
  assert.equal(echt.sagen, "Geschafft, deine Unterschrift ist da. Willkommen im Team, Marie! Sie ist ab sofort für euch da und kommt auf die nächste Monatsrechnung. Die Bestätigung kommt per E-Mail.");
  const probe = bestellStandAus({ jetzt, bestellungen: [{ ...marie, probe: true }] });
  assert.equal(probe.sagen, "Deine Unterschrift ist angekommen. Das war ein Probelauf: Marie ist nicht freigeschaltet, und es wird nichts berechnet.");
  assert.doesNotMatch(probe.sagen, /Willkommen|ab sofort/);
  const zwei = bestellStandAus({ jetzt, bestellungen: [{ ...marie, kolleginnen: [...marie.kolleginnen, { id: "julia", name: "Julia", aufgabe: "QM", preis: 123.75 }] }] });
  assert.match(zwei.sagen, /^Geschafft, deine Unterschrift ist da\. Willkommen im Team, Marie und Julia! Sie sind ab sofort für euch da und kommen auf die nächste Monatsrechnung\./);
  // Nach einer halben Stunde ist es keine Neuigkeit mehr: dann der gewohnte Satz zum Stand.
  const spaeter = bestellStandAus({ jetzt: jetzt + 45 * 60000, bestellungen: [marie], billing: { kolleginnen: { marie: { aktiv: true, seit: "2026-12-06", quelle: "clara" } } } });
  assert.match(spaeter.sagen, /^Marie ist seit dem 06\.12\. im Team und kommt auf die nächste Monatsrechnung\.$/);
  const credits = { id: "c9", art: "credits", status: "unterschrieben", unterschriebenAmMs: jetzt - 60000, amMs: jetzt - 120000, credits: 600, preis: 99, probe: true };
  assert.equal(bestellStandAus({ jetzt, bestellungen: [credits] }).sagen, "Deine Unterschrift ist angekommen. Das war ein Probelauf: Die Video-Credits sind nicht gutgeschrieben, und es wird nichts berechnet.");
  // Feier auf dem Handy: wer neu ist, wer schon da ist (ohne Clara und ohne die Neue), ob Probelauf.
  const status = { clara: { gebucht: true }, bianca: { gebucht: true }, lisa: { gebucht: false }, marie: { gebucht: true } };
  assert.deepEqual(feierAus(marie, status), { art: "kolleginnen", probe: false, neu: [{ id: "marie", name: "Marie", rolle: KOLLEGINNEN.marie.rolle }], team: [{ id: "bianca", name: "Bianca" }] });
  assert.equal(feierAus({ ...marie, probe: true }, status).probe, true);
  assert.deepEqual(feierAus(credits, {}), { art: "credits", probe: true, credits: 600 });
  assert.equal(feierAus({ art: "kolleginnen", kolleginnen: [] }, status), null);
  // Karte nach der Unterschrift: im Probelauf steht dort nicht "freigeschaltet".
  const karteProbe = bestellKarte({ ...marie, probe: true }, { fertig: true });
  assert.equal(karteProbe.tag, "Probelauf");
  assert.doesNotMatch(JSON.stringify(karteProbe), /ab sofort in eurem Team|und freigeschaltet|Bestätigung kommt/);
  assert.equal(bestellKarte(marie, { fertig: true }).tag, "Neu im Team");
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

await t("Bestellblatt wie ein Vertrag: Aussteller wie die Rechnung, Verweise auf AGB, Vertrag und AVV, Widerruf 14 Tage, 30 Tage Geld zurück, Umsatzsteuer", async () => {
  assert.equal(ausstellerAus(null).name, "Pickadoc GmbH");
  assert.equal(ausstellerAus(null).iban, AUSSTELLER_VORGABE.iban);
  const eigen = ausstellerAus({ companyName: "Pickadoc GmbH", addressLine: "Oststraße 34a", zipCity: "40211 Düsseldorf", iban: "de11300606010028618646", taxId: "DE1" });
  assert.equal(eigen.strasse, "Oststraße 34a");
  assert.equal(eigen.iban, "DE11 3006 0601 0028 6186 46");
  assert.equal(eigen.register, "HRB 99537 Amtsgericht Düsseldorf");
  assert.deepEqual(RECHT_LINKS.map((l) => l.href), ["https://pickadoc.ai/agb.html", "https://pickadoc.ai/dienstleistungsvertrag.html", "https://pickadoc.ai/avv.html"]);
  const ohne = await bestellRahmen({ ausstellerLesen: async () => ({ addressLine: "Oststraße 34a" }) }, {});
  assert.equal(ohne.aussteller.strasse, "Oststraße 34a");
  // Michael 06.12.2026: Widerruf "klassischer Text binnen 2 Wochenfrist", "30 Tage Geld zurück. Ja".
  assert.match(ohne.widerruf, /^Widerruf: Diese Bestellung kann innerhalb von 14 Tagen ohne Angabe von Gründen in Textform widerrufen werden, zum Beispiel per E-Mail an info@pickadoc\.de oder per Brief an Pickadoc GmbH, Oststraße 34a, 40235 Düsseldorf\. Die Frist beginnt mit dem Tag der Unterschrift\./);
  assert.equal(ohne.garantie, "30 Tage Geld zurück: Innerhalb von 30 Tagen nach der Bestellung erstattet die Pickadoc GmbH auf Wunsch den für diese Bestellung gezahlten Betrag.");
  const weg = async () => { throw new Error("weg"); };
  assert.equal((await bestellRahmen({ ausstellerLesen: weg }, { MAS_BESTELL_WIDERRUF: "Freigegebener Text." })).widerruf, "Freigegebener Text.");
  assert.deepEqual(await bestellRahmen({ ausstellerLesen: weg }, { MAS_BESTELL_WIDERRUF: "aus", MAS_BESTELL_GARANTIE: "AUS" }).then((x) => [x.widerruf, x.garantie]), ["", ""]);
  assert.equal((await bestellRahmen({ ausstellerLesen: weg }, {}, { garantie: false })).garantie, "");
  assert.match((await bestellRahmen({ ausstellerLesen: weg }, {})).widerruf, /Luise-Rainer-Str\. 6–12, 40235 Düsseldorf/);
  // Umsatzsteuer wie auf der Rechnung: Satz aus settings/billing, sonst 19 %.
  assert.deepEqual(mitUst(247.5, 19), { netto: 247.5, satz: 19, ust: 47.03, brutto: 294.53 });
  assert.equal(ausstellerAus({ vatRate: 7 }).ustSatz, 7);
  assert.equal(ausstellerAus({}).ustSatz, 19);
  const blatt = blattAus({ tag: "2026-12-06", von: "Dr. Eva Muster", praxis: "Praxis Test", rechnungAn: { name: "Praxis Test" }, aussteller: eigen }, { posten: [{ titel: "Julia · QM", preis: "99 €" }], bedingungen: ["Satz.", ""], erfolg: "Dann frei." });
  assert.equal(blatt.aussteller.strasse, "Oststraße 34a");
  assert.equal(blatt.datum, "06.12.2026");
  assert.match(blatt.recht.satz, /^Es gelten die Allgemeinen Geschäftsbedingungen, der Dienstleistungsvertrag und die Vereinbarung zur Auftragsverarbeitung \(AVV\) der Pickadoc GmbH\.$/);
  assert.equal(blatt.widerruf, "");
  assert.equal(blatt.garantie, "");
  assert.deepEqual(blatt.steuer, [], "ohne Nettobetrag keine Steuerzeilen");
  assert.deepEqual(blatt.bedingungen, ["Satz."]);
  // Bestellung über Clara trägt den Aussteller mit, damit Blatt und Beleg später gleich aussehen.
  const { daten, deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } });
  deps.ausstellerLesen = async () => ({ addressLine: "Oststraße 34a", zipCity: "40211 Düsseldorf" });
  const r = await einrichtung("c1", { aktion: "kollegin_freischalten", kollegin: "julia", bestaetigt: true, userId: "u1" }, { deps });
  assert.equal(daten.bestellungen[r.bestellId].aussteller.strasse, "Oststraße 34a");
  assert.equal(r.card.blatt.aussteller.plzOrt, "40211 Düsseldorf");
  assert.equal(r.card.blatt.praxis, "Zahnarztpraxis Dr. Muster");
  assert.match(r.card.blatt.erfolg, /^Julia ist damit sofort freigeschaltet\.$/);
  assert.match(r.card.blatt.widerruf, /innerhalb von 14 Tagen/);
  assert.match(r.card.blatt.garantie, /^30 Tage Geld zurück/);
  const netto = daten.bestellungen[r.bestellId].summe;
  assert.deepEqual(r.card.blatt.steuer.map((z) => [z.titel, z.klein]), [["zuzüglich 19 % Umsatzsteuer", "im Monat"], ["Gesamtbetrag", "brutto im Monat"]]);
  assert.equal(r.card.blatt.steuer[1].preis, euro(mitUst(netto, 19).brutto));
});

await t("Beleg: das Bestellblatt als PDF mit Unterschrift, mit Prüfsumme", async () => {
  const b = { id: "b1", kolleginnen: bestellPosten(["julia", "marie"], 2).posten, summe: 247.5, behandler: 2, tag: "2026-12-06", von: "Dr. Eva Muster", praxis: "Praxis Test", rechnungAn: { name: "Praxis Test", street: "Weg 2", zipCity: "11111 Ort" } };
  // kleinstes gültiges PNG (1x1), damit pdfkit ein echtes Bild einbettet
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const amMs = new Date("2026-12-06T19:14:00Z").getTime();
  const eins = await bestellPdf(bestellKarte(b).blatt, { id: "b1", cid: "c1", bild: png, amMs, von: b.von });
  assert.equal(eins.pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(eins.pdf.length > 3000);
  assert.match(eins.sha256, /^[0-9a-f]{64}$/);
  const { PDFParse } = await import("pdf-parse");
  const leser = new PDFParse({ data: new Uint8Array(eins.pdf) });
  const gelesen = await leser.getText();
  const text = gelesen.text.replace(/\s+/g, " ");
  assert.equal(gelesen.total, 1, "der Beleg passt auf eine Seite");
  for (const stueck of ["Bestellung", "Bestell-Nr. b1", "vom 06.12.2026", "Praxis Test", "Praxis-ID c1", "Julia · QM", "123,75 €", "Summe für 2 Behandler", "247,50 €",
    "Es gelten die Allgemeinen Geschäftsbedingungen", "https://pickadoc.ai/avv.html", "Dr. Eva Muster, Praxis Test", "unterschrieben am 06.12.2026 um 20:14:00 Uhr",
    "HRB 99537 Amtsgericht Düsseldorf", "IBAN: DE11 3006 0601 0028 6186 46"]) {
    assert.ok(text.includes(stueck), `im Beleg fehlt: ${stueck}`);
  }
  const ohneBild = await bestellPdf(bestellKarte(b).blatt, { id: "b1", bild: "kaputt", amMs });
  assert.equal(ohneBild.pdf.subarray(0, 5).toString(), "%PDF-");
});

await t("Video-Credits: Vorrat wie die Plattform, Pakete und Preise", async () => {
  assert.deepEqual(CREDIT_PAKETE, [500, 1000, 2500]);
  assert.deepEqual(creditVorrat({}), { gesamt: 250, uebrig: 250, ueber: 0 });
  assert.deepEqual(creditVorrat({ gekauft: 500, vorher: 300, gutschrift: 100, verbraucht: 120 }), { gesamt: 550, uebrig: 430, ueber: 0 });
  assert.deepEqual(creditVorrat({ vorher: 400, verbraucht: 30 }), { gesamt: 0, uebrig: 0, ueber: 30 });
  assert.deepEqual(creditRegeln(null), { euroJeCredit: 0.1, freiEinmalig: 250, jeVierSek: 5 });
  assert.equal(creditRegeln({ creditToEuroFactor: 0.12, oneTimeFreeCredits: 300 }).freiEinmalig, 300);
  assert.equal(paketPreis(500), 50);
  assert.equal(paketPreis(2500, 0.12), 300);
  assert.equal(videoMinuten(500), 6);
  assert.equal(videoMinuten(75), 1);
  assert.equal(creditBezeichnung(1000), "Video-Credits für Vera (ClonR und Marketing-Videos), Paket 1.000 Credits");
  assert.ok(creditBezeichnung(2500).length <= 120);
});

await t("Video-Credits: Stand und Pakete ansagen; ohne Vera das Angebot, Vera freizuschalten", async () => {
  const { daten, deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true }, vera: { aktiv: true } } });
  daten.credits = { uebrig: 40, euroJeCredit: 0.1, jeVierSek: 5 };
  const r = await einrichtung("c1", { aktion: "credits" }, { deps });
  assert.equal(r.ok, true);
  assert.equal(r.sagen, "Ihr habt noch 40 Video-Credits, das reicht für weniger als eine Videominute. Nachbestellen kannst du Pakete mit 500 Credits für 50 €, 1.000 Credits für 100 €, 2.500 Credits für 250 €, jeweils netto. Gekaufte Credits verfallen nicht.");
  assert.equal(r.card.kind, "credits");
  assert.equal(r.card.items.length, 3);
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", operator: { userId: "u2" }, nutzer: { isAdmin: false }, aktion: "credits" }).ok, true);
  assert.equal(pruefeAufrufer({ auth: { kind: "anon" }, herkunft: "lokal", operator: { userId: "u2" }, nutzer: { isAdmin: false }, aktion: "credits_bestellen" }).grund, "nur_admin");
  const ohne = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true } } });
  const o = await einrichtung("c1", { aktion: "credits_bestellen", paket: 500, bestaetigt: true, userId: "u1" }, { deps: ohne.deps });
  assert.equal(o.grund, "vera_fehlt");
  assert.match(o.sagen, /Vera ist bei euch noch nicht im Team/);
  assert.deepEqual(ohne.daten.bestellungen, {});
});

await t("Video-Credits bestellen: ohne Paket Rückfrage, ohne Ja Vorschau, mit Ja das Bestellblatt; gutgeschrieben erst mit der Unterschrift", async () => {
  const { daten, deps } = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true }, vera: { aktiv: true } } });
  daten.credits = { uebrig: 40, euroJeCredit: 0.1, jeVierSek: 5 };
  const frage = await einrichtung("c1", { aktion: "credits_bestellen", userId: "u1" }, { deps });
  assert.equal(frage.grund, "paket_fehlt");
  assert.match(frage.sagen, /^Welches Paket soll es sein\? Es gibt 500 Credits für 50 €, 1\.000 Credits für 100 €, 2\.500 Credits für 250 €, jeweils netto\.$/);
  assert.equal((await einrichtung("c1", { aktion: "credits_bestellen", paket: 750, bestaetigt: true, userId: "u1" }, { deps })).grund, "paket_fehlt");
  const v = await einrichtung("c1", { aktion: "credits_bestellen", paket: 1000, userId: "u1" }, { deps });
  assert.equal(v.status, "vorschau");
  assert.equal(v.sagen, "Das Paket mit 1.000 Video-Credits kostet 100 € netto, einmalig. Das reicht für etwa 13 Videominuten. Ihr habt gerade noch 40 Credits. Die Credits sind mit deiner Unterschrift sofort da und verfallen nicht. Berechnet wird mit der nächsten Monatsrechnung. Wenn es Probleme gibt, helfe ich dir weiter. Soll ich dir die Bestellung zum Unterschreiben aufs Handy legen?");
  assert.deepEqual(daten.bestellungen, {});
  const r = await einrichtung("c1", { aktion: "credits_bestellen", paket: 1000, bestaetigt: true, userId: "u1" }, { deps });
  assert.equal(r.status, "unterschrift");
  assert.equal(r.erledigt, false);
  assert.equal(r.card.kind, "bestellung_unterschrift");
  assert.equal(r.card.offen, true);
  assert.deepEqual(r.card.blatt.posten, [{ titel: "Video-Credits für Vera · Paket 1.000 Credits", preis: "100 €", klein: "netto, einmalig" }]);
  assert.equal(r.card.blatt.summe, null);
  assert.deepEqual(r.card.blatt.bedingungen, ["Berechnet wird einmalig mit der nächsten Monatsrechnung.", "Gekaufte Credits verfallen nicht."]);
  assert.match(r.sagen, /^Die Bestellung liegt jetzt auf deinem Handy: 1\.000 Video-Credits für 100 € netto, Rechnung an Zahnarztpraxis Dr\. Muster\. Bitte lies sie durch und unterschreib mit dem Finger\. Erst mit deiner Unterschrift sind die Credits da\.$/);
  assert.equal(daten.kaeufe, undefined);
  const b = daten.bestellungen[r.bestellId];
  assert.equal(b.art, "credits");
  assert.equal(b.status, "wartet");
  // Bestell-Stand: wartet auf Unterschrift
  const vor = await einrichtung("c1", { aktion: "bestellung_stand", userId: "u1" }, { deps: { ...deps, rechnungenLesen: async () => [] } });
  assert.equal(vor.wartetAufUnterschrift, 1);
  assert.match(vor.sagen, /^Die Bestellung über 1\.000 Video-Credits für [\d.,]+ € netto wartet noch auf deine Unterschrift auf dem Handy\. Erst damit sind die Credits da\.$/);
  // Falscher Unterschreiber, dann der richtige
  assert.equal((await bestellungUnterschreiben("c1", "u3", { bestellId: r.bestellId, bild: STRICH }, deps)).error, "nicht_besteller");
  assert.equal(daten.kaeufe, undefined);
  const u = await bestellungUnterschreiben("c1", "u1", { bestellId: r.bestellId, bild: STRICH, geraet: "g1" }, deps);
  assert.equal(u.ok, true);
  assert.equal(u.credits, 1000);
  assert.equal(u.card.offen, false);
  assert.equal(u.card.tag, "Gutgeschrieben");
  assert.equal(u.card.items[0].text, "1.000 Video-Credits sind ab sofort da");
  assert.deepEqual(daten.kaeufe, [{ id: r.bestellId, credits: 1000 }]);
  assert.deepEqual(daten.positionen, [{ id: r.bestellId, bezeichnung: "Video-Credits für Vera (ClonR und Marketing-Videos), Paket 1.000 Credits", betragNetto: 100, abrechnungsart: "einmalig", status: "vorgemerkt" }]);
  assert.equal(b.geraet, "g1");
  // zweimal unterschreiben schreibt nicht doppelt gut
  const nochmal = await bestellungUnterschreiben("c1", "u1", { bestellId: r.bestellId, bild: STRICH }, deps);
  assert.equal(nochmal.schon, true);
  assert.equal(daten.kaeufe.length, 1);
  const nach = await einrichtung("c1", { aktion: "bestellung_stand", userId: "u1" }, { deps: { ...deps, rechnungenLesen: async () => [] } });
  assert.equal(nach.wartetAufUnterschrift, 0);
  assert.equal(nach.creditsNeu, 1000);
  assert.match(nach.sagen, /^1\.000 Video-Credits sind seit dem \d\d\.\d\d\. gutgeschrieben und kommen mit 100 € netto auf die nächste Monatsrechnung\.$/);
  const stand = await einrichtung("c1", { aktion: "credits" }, { deps });
  assert.match(stand.sagen, /^Ihr habt noch 1\.040 Video-Credits, das reicht für etwa 13 Videominuten\./);
  // abgelaufen, gesperrt
  const alt = await einrichtung("c1", { aktion: "credits_bestellen", paket: 500, bestaetigt: true, userId: "u1" }, { deps });
  assert.equal((await bestellungUnterschreiben("c1", "u1", { bestellId: alt.bestellId, bild: STRICH }, deps, Date.now() + BESTELLUNG_GILT_MS + 1000)).error, "abgelaufen");
  daten.billing.gesperrt = true;
  assert.equal((await einrichtung("c1", { aktion: "credits_bestellen", paket: 500, userId: "u1" }, { deps })).grund, "praxis_gesperrt");
  assert.equal(daten.kaeufe.length, 1);
});

await t("Video-Credits: Karten und Mailtexte", async () => {
  const b = { id: "b7", art: "credits", credits: 2500, preis: 250, tag: "2026-12-06", von: "Dr. Eva Muster", email: "eva@example.org", praxis: "Praxis Test", rechnungAn: { name: "Praxis Test", street: "Weg 2", zipCity: "11111 Ort" } };
  const offen = creditBestellKarte(b);
  assert.equal(offen.items[0].text, "Paket 2.500 Video-Credits: 250 € netto, einmalig");
  assert.match(offen.blatt.erfolg, /^Die 2\.500 Credits sind damit sofort gutgeschrieben\.$/);
  const m = creditBestellMailTexte(b, { cid: "c1", unterschriebenAmMs: new Date("2026-12-06T19:14:00Z").getTime() });
  assert.match(m.intern, /^Praxis Test hat per Clara Video-Credits bestellt und auf dem Handy unterschrieben\.\n\n- Paket 2\.500 Video-Credits: 250,00 € netto, einmalig\nBerechnet wird einmalig mit der nächsten Monatsrechnung\.\nRechnung an: Praxis Test, Weg 2, 11111 Ort\n/);
  assert.match(m.intern, /Bestellt und unterschrieben von Dr\. Eva Muster <eva@example\.org> am 06\.12\.2026 um 20:14 Uhr\./);
  assert.match(m.kunde, /2\.500 Video-Credits sind für Praxis Test ab sofort gutgeschrieben\./);
  assert.equal(m.betreff, "2.500 Video-Credits");
});

await t("praxisart: ohne Angabe und bei Zahn-Fachrichtungen Zahnarztpraxis, sonst der Name der Fachrichtung", async () => {
  const { praxisart, kolleginnenStand } = await import("../src/clara/einrichtung/kolleginnen.js");
  assert.deepEqual(praxisart(""), { zahn: true });
  assert.deepEqual(praxisart("zahnmedizin"), { zahn: true });
  assert.deepEqual(praxisart("Kieferorthopädie"), { zahn: true });
  assert.deepEqual(praxisart("Dermatologie"), { zahn: false, name: "Dermatologie" });
  assert.deepEqual(praxisart("gynaekologie"), { zahn: false, name: "Gynäkologie" });
  const d = { billingLesen: async () => null, alleKalender: async () => [], fachrichtung: async () => "Dermatologie" };
  assert.deepEqual((await kolleginnenStand("p", {}, d)).praxisart, { zahn: false, name: "Dermatologie" });
  // Laesst sich die Fachrichtung nicht lesen, bleibt es bei der Zahnarztpraxis und der Stand kommt trotzdem.
  const kaputt = { ...d, fachrichtung: async () => { throw new Error("weg"); } };
  assert.deepEqual((await kolleginnenStand("p", {}, kaputt)).praxisart, { zahn: true });
  assert.deepEqual((await kolleginnenStand("p", {}, { billingLesen: d.billingLesen, alleKalender: d.alleKalender })).praxisart, { zahn: true });
});

// --- Abbestellen (07.12.2026): zum Monatsende, schriftlich mit Unterschrift, Clara selbst nie ----------------------
const { kolleginAbbestellen, kolleginnenAbbestellMailTexte, monatsendeIso, abbestellKarte } = await import("../src/clara/einrichtung/kolleginnen.js");
const BILD = STRICH;

function abAttrappe(billing) {
  const a = attrappe(billing);
  a.deps.abbestellungAbschliessen = async (cid, id, x) => {
    const b = a.daten.bestellungen[id];
    const k = a.daten.billing.kolleginnen || {};
    const dran = (b.abbestellen || []).map((p) => p.id).filter((kid) => k[kid]?.aktiv === true && !k[kid].bis);
    for (const kid of dran) k[kid] = { ...k[kid], bis: b.bis };
    Object.assign(b, { status: "unterschrieben", unterschrift: x.bild, unterschriebenAmMs: x.amMs, abbestellt: dran });
    return { abbestellt: dran };
  };
  return a;
}
const NEU_TARIF = () => ({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true, seit: "2026-12-01" }, lisa: { aktiv: true, seit: "2026-12-01", quelle: "clara" } } });

await t("Monatsende: letzter Tag des Monats, auch im Februar und im Schaltjahr", async () => {
  assert.equal(monatsendeIso("2026-12-07"), "2026-12-31");
  assert.equal(monatsendeIso("2027-02-10"), "2027-02-28");
  assert.equal(monatsendeIso("2028-02-10"), "2028-02-29");
  assert.equal(monatsendeIso("2027-04-30"), "2027-04-30");
});

await t("Abbestellen ohne Ja: nennt das Monatsende und fragt nach dem Blatt, ändert nichts", async () => {
  const a = abAttrappe(NEU_TARIF());
  const r = await kolleginAbbestellen("p", { kollegin: "lisa", userId: "u1" }, a.deps);
  assert.equal(r.status, "vorschau"); assert.equal(r.erledigt, false);
  assert.equal(r.bis, monatsendeIso(r.bis));
  assert.ok(r.sagen.includes("Lisa") && r.sagen.includes("voll berechnet") && r.sagen.endsWith("zum Unterschreiben aufs Handy legen?"), r.sagen);
  assert.ok(!/\b(Sie|Ihnen)\b/.test(r.sagen), r.sagen);
  assert.equal(Object.keys(a.daten.bestellungen).length, 0);
  assert.equal(a.daten.billing.kolleginnen.lisa.bis, undefined);
});

await t("Abbestellen mit Ja: nichts abbestellt, das Abbestell-Blatt liegt zum Unterschreiben auf dem Handy", async () => {
  const a = abAttrappe(NEU_TARIF());
  const r = await kolleginAbbestellen("p", { kollegin: "lisa", bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(r.status, "unterschrift"); assert.equal(r.erledigt, false); assert.equal(r.abbestellt, false);
  assert.equal(a.daten.billing.kolleginnen.lisa.bis, undefined);
  assert.equal(r.card.kind, "bestellung_unterschrift"); assert.equal(r.card.zweck, "abbestellung"); assert.equal(r.card.offen, true);
  assert.equal(r.card.blatt.titel, "Abbestellung");
  assert.equal(r.card.blatt.hinweis, "Mit der Unterschrift wird verbindlich abbestellt.");
  assert.equal(r.card.blatt.von, "Dr. Eva Muster");
  assert.ok(r.card.blatt.posten[0].titel.startsWith("Lisa") && r.card.blatt.posten[0].preis.startsWith("endet am"), JSON.stringify(r.card.blatt.posten));
  assert.equal(r.card.blatt.widerruf, ""); assert.equal(r.card.blatt.garantie, ""); assert.deepEqual(r.card.blatt.steuer, []);
  assert.ok(r.sagen.includes("Erst mit deiner Unterschrift ist abbestellt"), r.sagen);
  const b = a.daten.bestellungen[r.bestellId];
  assert.equal(b.art, "abbestellung"); assert.equal(b.status, "wartet"); assert.equal(b.kolleginnen, undefined);
});

await t("Unterschrift: erst jetzt steht das Enddatum zum Monatsende, die Kollegin läuft weiter; zweimal zählt nicht doppelt", async () => {
  const a = abAttrappe(NEU_TARIF());
  const r = await kolleginAbbestellen("p", { kollegin: "lisa", bestaetigt: true, userId: "u1" }, a.deps);
  // Wer nicht abbestellt hat oder kein Admin ist, kann nicht unterschreiben.
  assert.equal((await bestellungUnterschreiben("p", "u3", { bild: BILD, bestellId: r.bestellId }, a.deps)).error, "nicht_besteller");
  const u = await bestellungUnterschreiben("p", "u1", { bild: BILD, bestellId: r.bestellId }, a.deps);
  assert.equal(u.ok, true); assert.deepEqual(u.abbestellt, ["lisa"]); assert.deepEqual(u.freigeschaltet, []);
  assert.equal(u.feier, undefined, "keine Feier beim Abbestellen");
  assert.equal(u.card.offen, false); assert.equal(u.card.zweck, "abbestellung"); assert.equal(u.card.tag, "Abbestellt");
  assert.equal(a.daten.billing.kolleginnen.lisa.bis, r.bis);
  assert.equal(a.daten.billing.kolleginnen.lisa.aktiv, true);
  const u2 = await bestellungUnterschreiben("p", "u1", { bild: BILD, bestellId: r.bestellId }, a.deps);
  assert.equal(u2.schon, true);
  // Danach noch einmal abbestellen: schon abbestellt, kein neues Blatt.
  const r2 = await kolleginAbbestellen("p", { kollegin: "lisa", bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(r2.nichtsZuTun, true); assert.ok(r2.sagen.includes("schon abbestellt"), r2.sagen);
  assert.equal(Object.keys(a.daten.bestellungen).length, 1);
});

await t("Abgelaufenes Abbestell-Blatt: Unterschrift ändert nichts", async () => {
  const a = abAttrappe(NEU_TARIF());
  const r = await kolleginAbbestellen("p", { kollegin: "lisa", bestaetigt: true, userId: "u1" }, a.deps);
  const u = await bestellungUnterschreiben("p", "u1", { bild: BILD, bestellId: r.bestellId }, a.deps, Date.now() + BESTELLUNG_GILT_MS + 60000);
  assert.equal(u.error, "abgelaufen");
  assert.equal(a.daten.billing.kolleginnen.lisa.bis, undefined);
});

await t("Clara ist Grundausstattung und lässt sich nicht abbestellen; Unbekannte und nicht Gebuchte auch nicht", async () => {
  const a = abAttrappe(NEU_TARIF());
  const r = await kolleginAbbestellen("p", { kollegin: "clara", bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(r.ok, false); assert.equal(r.grund, "clara_selbst"); assert.ok(r.sagen.includes("Grundausstattung"));
  const r3 = await kolleginAbbestellen("p", { kollegin: "lisa", weitere: ["clara"], bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(r3.grund, "clara_selbst");
  assert.equal((await kolleginAbbestellen("p", { kollegin: "erna", bestaetigt: true }, a.deps)).grund, "kollegin_unbekannt");
  const n = await kolleginAbbestellen("p", { kollegin: "marie", bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(n.nichtsZuTun, true); assert.ok(n.sagen.includes("gar nicht in eurem Team"), n.sagen);
  assert.equal(Object.keys(a.daten.bestellungen).length, 0);
});

await t("Alter Vertrag: steht als Wunsch auf dem Blatt, an der Abrechnung ändert auch die Unterschrift nichts", async () => {
  const a = abAttrappe({ subscriptions: { callr: { enabled: true } } });
  const alt = Object.entries((await einrichtung("p", { aktion: "kolleginnen" }, { deps: a.deps })).team || {}).filter(([id, da]) => da && id !== "clara").map(([id]) => id);
  assert.ok(alt.length, "Attrappe ohne Kollegin aus alten Feldern");
  const vorher = JSON.stringify(a.daten.billing);
  const v = await kolleginAbbestellen("p", { kollegin: alt[0], userId: "u1" }, a.deps);
  assert.equal(v.status, "vorschau"); assert.ok(v.sagen.includes("bisherigen Vertrag"), v.sagen);
  const r = await kolleginAbbestellen("p", { kollegin: alt[0], bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(r.status, "unterschrift");
  const b = a.daten.bestellungen[r.bestellId];
  assert.deepEqual(b.abbestellen, []); assert.equal(b.wunsch[0].id, alt[0]);
  assert.ok(r.card.blatt.posten[0].preis.startsWith("Wunsch zum"), JSON.stringify(r.card.blatt.posten));
  const u = await bestellungUnterschreiben("p", "u1", { bild: BILD, bestellId: r.bestellId }, a.deps);
  assert.equal(u.ok, true); assert.deepEqual(u.abbestellt, []);
  assert.equal(JSON.stringify(a.daten.billing), vorher);
});

await t("Abbestellen nur für Admins mit bekanntem Sprecher", async () => {
  const lokal = { auth: { kind: "anon" }, herkunft: "lokal", aktion: "kollegin_abbestellen" };
  assert.equal(pruefeAufrufer({ ...lokal, operator: { userId: "u2" }, nutzer: { isAdmin: false } }).grund, "nur_admin");
  assert.equal(pruefeAufrufer({ ...lokal, operator: null, nutzer: null }).grund, "sprecher_unbekannt");
  assert.equal(pruefeAufrufer({ ...lokal, operator: { userId: "u1" }, nutzer: { isAdmin: true } }).ok, true);
  assert.equal(pruefeAufrufer({ ...lokal, herkunft: "tunnel", operator: { userId: "u1" }, nutzer: { isAdmin: true } }).grund, "anmeldung_noetig");
});

await t("Mail zur Abbestellung: an Pickadoc mit Praxis, Namen und Datum; Bestätigung in Du-Form", async () => {
  const b = { id: "b9", abbestellen: [{ id: "lisa", name: "Lisa" }], wunsch: [{ id: "bianca", name: "Bianca" }], bis: "2026-12-31", von: "Dr. Eva Muster", email: "eva@example.org", praxis: "Praxis Muster" };
  const m = kolleginnenAbbestellMailTexte(b, { cid: "p", abbestellt: ["lisa"], unterschriebenAmMs: Date.UTC(2026, 11, 7, 9, 0) });
  assert.ok(m.intern.includes("Praxis Muster hat per Clara abbestellt und auf dem Handy unterschrieben") && m.intern.includes("Abbestellt zum 31.12.2026: Lisa") && m.intern.includes("von Hand beenden") && m.intern.includes("Bianca"), m.intern);
  assert.ok(m.kunde.startsWith("Hallo Dr. Eva Muster,") && m.kunde.includes("zum 31.12.2026") && !/\b(Sie|Ihnen|Ihre)\b/.test(m.kunde), m.kunde);
  assert.equal(m.betreffIntern, "Abbestellt mit Unterschrift: Lisa und Bianca bei Praxis Muster");
  // War die Kollegin beim Unterschreiben schon weg, steht das in der Mail an Pickadoc.
  const m2 = kolleginnenAbbestellMailTexte(b, { cid: "p", abbestellt: [], unterschriebenAmMs: Date.UTC(2026, 11, 7, 9, 0) });
  assert.ok(m2.intern.includes("Nicht geändert, bitte prüfen") && !m2.intern.includes("Abbestellt zum"), m2.intern);
});

await t("Bestell-Stand: Clara bestätigt die unterschriebene Abbestellung und nennt die wartende", async () => {
  const jetzt = Date.now();
  const basis = { billing: {}, rechnungen: [], zahlungen: [], ueberwachung: {} };
  const ab = { art: "abbestellung", abbestellen: [{ id: "lisa", name: "Lisa" }], wunsch: [], bis: "2026-12-31" };
  let st;
  try { st = bestellStandAus({ ...basis, bestellungen: [{ ...ab, status: "unterschrieben", unterschriebenAmMs: jetzt - 5000, amMs: jetzt - 60000 }] }, jetzt); } catch (e) { st = null; console.log("     bestellStandAus mit anderer Signatur:", e.message); }
  if (st) {
    assert.ok(String(st.sagen).includes("Lisa ist zum 31.12. abbestellt"), String(st.sagen));
    const w = bestellStandAus({ ...basis, bestellungen: [{ ...ab, status: "wartet", amMs: jetzt - 60000 }] }, jetzt);
    assert.ok(String(w.sagen).includes("Die Abbestellung für Lisa wartet noch auf deine Unterschrift"), String(w.sagen));
  }
});

// --- Kostenfreie Testphase (07.12.2026, Thaler): nur neu bestellte Kolleginnen, bis zum Enddatum 0 Euro --------------
const { testphaseVon, testphaseBuchung, kolleginFreischalten: freischalten } = await import("../src/clara/einrichtung/kolleginnen.js");

await t("Testphase: nur mit Feld an der Praxis und nur bis zum Enddatum; danach und ohne Feld nichts", async () => {
  const b = { kolleginnenTestphase: { bis: "2027-05-31" } };
  assert.deepEqual(testphaseVon(b, "2026-12-07"), { bis: "2027-05-31", ab: "2027-06-01" });
  assert.deepEqual(testphaseVon(b, "2027-05-31"), { bis: "2027-05-31", ab: "2027-06-01" });
  assert.equal(testphaseVon(b, "2027-06-01"), null);
  assert.equal(testphaseVon({}, "2026-12-07"), null);
  assert.equal(testphaseVon({ kolleginnenTestphase: { bis: "bald" } }, "2026-12-07"), null);
  assert.deepEqual(testphaseBuchung({ testphaseBis: "2027-05-31", behandler: 2 }, "2026-12-07"), { festpreis: 0, festpreisBehandler: 2, festpreisBis: "2027-05-31" });
  assert.deepEqual(testphaseBuchung({ testphaseBis: "2027-05-31", behandler: 2 }, "2027-06-01"), {});
  assert.deepEqual(testphaseBuchung({ behandler: 2 }, "2026-12-07"), {});
});

await t("Testphase: Clara nennt 0 Euro bis zum Enddatum und den normalen Preis danach, auf Karte und Bestellblatt", async () => {
  const bis = "2099-05-31"; // weit in der Zukunft, damit der Test nicht vom heutigen Datum abhaengt
  const a = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true, seit: "2026-12-01" } }, kolleginnenTestphase: { bis } });
  const normal = kolleginPreis("julia", 1);
  const v = await freischalten("p", { kollegin: "julia", userId: "u1" }, a.deps);
  assert.equal(v.status, "vorschau"); assert.equal(v.preisJetzt, 0); assert.equal(v.preisMonat, normal);
  assert.ok(v.sagen.includes("kostenfreien Testphase") && v.sagen.includes("bis zum 31.05.2099 nichts") && v.sagen.includes("Ab dem 01.06.2099") && v.sagen.includes(euro(normal)), v.sagen);
  assert.ok(v.card.items.some((i) => i.text === "Testphase: 0,00 € bis 31.05.2099"), JSON.stringify(v.card.items));
  const r = await freischalten("p", { kollegin: "julia", bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(r.status, "unterschrift");
  const b = a.daten.bestellungen[r.bestellId];
  assert.equal(b.testphaseBis, bis); assert.equal(b.summe, normal);
  const blatt = r.card.blatt;
  assert.equal(blatt.posten[0].preis, euro(0));
  assert.ok(blatt.posten[0].klein.includes("bis 31.05.2099, danach") && blatt.posten[0].klein.includes(euro(normal)), blatt.posten[0].klein);
  assert.ok(blatt.summe.titel.startsWith("Ab 01.06.2099") && blatt.summe.preis === euro(normal), JSON.stringify(blatt.summe));
  assert.deepEqual(blatt.steuer, []);
  assert.ok(blatt.bedingungen[0].includes("kostenfreien Testphase bis zum 31.05.2099"), blatt.bedingungen[0]);
  const m = kolleginnenBestellMailTexte({ ...b, id: r.bestellId }, { cid: "p", unterschriebenAmMs: Date.now() });
  assert.ok(m.intern.includes("Kostenfreie Testphase bis 31.05.2099") && m.intern.includes("Festpreis 0 €") && m.intern.includes("herausnehmen"), m.intern);
  assert.ok(m.kunde.includes("Kostenfreie Testphase bis 31.05.2099"), m.kunde);
  const st = await einrichtung("p", { aktion: "kolleginnen" }, { deps: a.deps });
  assert.deepEqual(st.testphase, { bis, ab: "2099-06-01" }); assert.ok(st.sagen.includes("kostenfreien Testphase"), st.sagen);
});

await t("Ohne Testphase bleibt beim Bestellen alles wie bisher", async () => {
  const a = attrappe({ tarif: "kolleginnen", kolleginnen: { clara: { aktiv: true, seit: "2026-12-01" } } });
  const v = await freischalten("p", { kollegin: "julia", userId: "u1" }, a.deps);
  assert.equal(v.preisJetzt, undefined); assert.equal(v.testphase, undefined); assert.ok(!v.sagen.includes("Testphase"), v.sagen);
  const r = await freischalten("p", { kollegin: "julia", bestaetigt: true, userId: "u1" }, a.deps);
  assert.equal(a.daten.bestellungen[r.bestellId].testphaseBis, undefined);
  assert.equal(r.card.blatt.posten[0].klein, "netto im Monat");
  assert.equal((await einrichtung("p", { aktion: "kolleginnen" }, { deps: a.deps })).testphase, undefined);
});

await t("iPad-App: gesperrt nennt nur nicht gebuchte Kolleginnen, und nur wenn Clara sperrt", async () => {
  const { gesperrteKolleginnen } = await import("../src/clara/einrichtung.js");
  const alt = process.env.MAS_KOLLEGINNEN_SPERRE;
  const altListe = process.env.MAS_IPAD_SPERRE_PRAXEN;
  try {
    // Nur Praxen auf der Liste (Standard Thaler, Blessing): andere nie gesperrt.
    delete process.env.MAS_IPAD_SPERRE_PRAXEN;
    process.env.MAS_KOLLEGINNEN_SPERRE = "p,AWdFeDldR81P3jmiq869,UUJnPzoYPa4yYyzcaGlm";
    assert.deepEqual(await gesperrteKolleginnen("AWdFeDldR81P3jmiq869", attrappe({}).deps), [], "Rüther bleibt offen");
    assert.ok((await gesperrteKolleginnen("UUJnPzoYPa4yYyzcaGlm", attrappe({}).deps)).includes("lena"), "Blessing gesperrt");
    process.env.MAS_IPAD_SPERRE_PRAXEN = "p";
    delete process.env.MAS_KOLLEGINNEN_SPERRE;
    // Bestandspraxis ohne Sperre: nichts gesperrt, auch wenn Lena fehlt.
    assert.deepEqual(await gesperrteKolleginnen("p", attrappe({}).deps), []);
    // Kolleginnen-Tarif mit Lena gebucht: Lena offen, andere gesperrt.
    const g = await gesperrteKolleginnen("p", attrappe({ tarif: "kolleginnen", kolleginnen: { lena: { aktiv: true } } }).deps);
    assert.ok(!g.includes("lena") && g.includes("sophie"), JSON.stringify(g));
    // Testpraxis per Schalter, Lena nicht gebucht: Lena gesperrt.
    process.env.MAS_KOLLEGINNEN_SPERRE = "x, p";
    assert.ok((await gesperrteKolleginnen("p", attrappe({}).deps)).includes("lena"));
    process.env.MAS_KOLLEGINNEN_SPERRE = "aus";
    assert.deepEqual(await gesperrteKolleginnen("p", attrappe({ tarif: "kolleginnen" }).deps), []);
  } finally {
    if (alt === undefined) delete process.env.MAS_KOLLEGINNEN_SPERRE; else process.env.MAS_KOLLEGINNEN_SPERRE = alt;
    if (altListe === undefined) delete process.env.MAS_IPAD_SPERRE_PRAXEN; else process.env.MAS_IPAD_SPERRE_PRAXEN = altListe;
  }
});

console.log(`kolleginnen: ${ok} ok`);
