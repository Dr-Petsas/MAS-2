// Praxis-Einrichtung mit Clara: Teil "credits" (Michael 06.12.2026, 19:51: "ja Video-Credits bestellen sollte auch gehen").
//
// Andocken statt zweiter Logik. Regeln und Pakete sind eine Abschrift aus pickadoc-platform
// (docgendaweb/shared/src/models/clonR/creditPolicy.ts, Stand 06.12.2026): 250 Frei-Credits einmalig je Praxis,
// Pakete 500 / 1000 / 2500 zum Preis je Credit aus settings/global (sonst 0,10 EUR), gekaufte Credits verfallen nicht.
//
// In der App kauft die Praxis ein Paket per Ueberweisung (creditKauf.ts): Rechnung, Zahlung, dann Gutschrift.
// Ueber Clara laeuft es wie bei den Kolleginnen (Michael 06.12.2026: schriftlich mit Finger-Unterschrift auf dem
// Flipscreen, "dann kommt das auf die Rechnung ... viel besser als Echtzeitueberweisung und Geldeingang ueberwachen
// bei Nachbestellungen"):
//   ohne Ja   Stand, Paket, Preis, Frage
//   mit Ja    Bestellblatt mit Unterschriftfeld aufs Handy, noch nichts gutgeschrieben
//   Unterschrift (kolleginnen.js bestellungUnterschreiben, art "credits"):
//             clients/{id}/creditKaeufe/{bestellId}     -> zaehlt sofort zum Vorrat (App und Monatslauf lesen das)
//             clients/{id}/zusatzAntraege/{bestellId}   -> angenommen, einmalige Rechnungsposition vorgemerkt; der
//                                                          Monatslauf rechnet sie genau einmal ab (zusatzPositionen)
// Einstieg und Ueberblick: ../einrichtung.js
import { hauptStandort, istJa, s } from "./basis.js";
import { euro } from "./bestellen.js";
import { bestellRahmen, blattAus, zusageSatz } from "./bestellblatt.js";
import { bestellArt, heuteIso, kolleginnenStatus, rechnungAnAus } from "./kolleginnen.js";

export const CREDIT_PAKETE = [500, 1000, 2500];
export const EURO_JE_CREDIT = 0.10;
export const FREI_CREDITS_EINMALIG = 250;
export const CREDITS_JE_VIER_SEKUNDEN = 5;
/** Ab diesem Tag zaehlt der Verbrauch gegen die einmaligen Frei-Credits (01.12.2026, 0 Uhr in Berlin). */
export const CREDITS_EINMALIG_AB_MS = Date.UTC(2026, 10, 30, 23, 0, 0);
/** Rechnungszeile wie die Credit-Rechnung der Plattform (customerBillingService.ts createCreditInvoice). */
export const creditBezeichnung = (credits) => `Video-Credits für Vera (ClonR und Marketing-Videos), Paket ${zahl(credits)} Credits`;

const r2 = (n) => Math.round(n * 100) / 100;
const zahl = (n) => Number(n).toLocaleString("de-DE");
const TZ = "Europe/Berlin";
const datumDe = (iso) => (s(iso).length >= 10 ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const uhrDe = (ms) => new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

/** Regeln aus settings/global, mit den Vorgaben der Plattform. */
export function creditRegeln(gs) {
  const g = gs || {};
  const pos = (x, sonst) => (Number(x) > 0 ? Number(x) : sonst);
  return {
    euroJeCredit: pos(g.creditToEuroFactor, EURO_JE_CREDIT),
    freiEinmalig: pos(g.oneTimeFreeCredits, FREI_CREDITS_EINMALIG),
    jeVierSek: pos(g.clonRVideoCreditsPerFourSeconds, CREDITS_JE_VIER_SEKUNDEN),
  };
}

/** Vorrat wie buildMonthlyCreditSummary: einmalige Frei-Credits + gekaufte Pakete - Verbrauch davor, + Gutschriften des Monats. */
export function creditVorrat({ freiEinmalig = FREI_CREDITS_EINMALIG, gekauft = 0, vorher = 0, gutschrift = 0, verbraucht = 0 }) {
  const basis = Math.max(0, freiEinmalig + Math.max(0, gekauft) - Math.max(0, vorher));
  const gesamt = basis + Math.max(0, gutschrift);
  return { gesamt, uebrig: Math.max(0, gesamt - Math.max(0, verbraucht)), ueber: Math.max(0, Math.max(0, verbraucht) - gesamt) };
}

export const paketPreis = (credits, euroJeCredit = EURO_JE_CREDIT) => r2(credits * euroJeCredit);
/** Videominuten wie der Nachkauf-Dialog der App: 4 Sekunden kosten jeVierSek Credits. */
export const videoMinuten = (credits, jeVierSek = CREDITS_JE_VIER_SEKUNDEN) => Math.floor(credits / (jeVierSek * 15));
const minutenText = (n) => (n < 1 ? "weniger als eine Videominute" : n === 1 ? "etwa eine Videominute" : `etwa ${n} Videominuten`);

async function lage(cid, d) {
  const [billing, kalender, stand] = await Promise.all([d.billingLesen(cid), d.alleKalender(cid), d.creditsStand ? d.creditsStand(cid).catch(() => null) : null]);
  const regeln = { euroJeCredit: stand?.euroJeCredit || EURO_JE_CREDIT, jeVierSek: stand?.jeVierSek || CREDITS_JE_VIER_SEKUNDEN };
  return { billing: billing || {}, vera: kolleginnenStatus(billing, kalender).vera.gebucht, stand, regeln };
}

const paketListe = (regeln) => CREDIT_PAKETE.map((c) => ({ credits: c, preis: paketPreis(c, regeln.euroJeCredit), minuten: videoMinuten(c, regeln.jeVierSek) }));
const VERA_FEHLT = "Video-Credits sind für Veras Videos, und Vera ist bei euch noch nicht im Team. Wenn du magst, kann ich dir Vera zum Freischalten anbieten.";

/** aktion "credits": wie viele Video-Credits noch da sind und welche Pakete es gibt. Lesen darf jeder. */
export async function creditsStandSagen(cid, body, d) {
  const { vera, stand, regeln } = await lage(cid, d);
  if (!vera) return { ok: false, status: "ok", grund: "vera_fehlt", sagen: VERA_FEHLT };
  const pakete = paketListe(regeln);
  const paketSatz = `Nachbestellen kannst du Pakete mit ${pakete.map((p) => `${zahl(p.credits)} Credits für ${euro(p.preis)}`).join(", ")}, jeweils netto. Gekaufte Credits verfallen nicht.`;
  const standSatz = stand
    ? `Ihr habt noch ${zahl(stand.uebrig)} Video-Credits, das reicht für ${minutenText(videoMinuten(stand.uebrig, regeln.jeVierSek))}.`
    : "Den Stand eurer Video-Credits kann ich gerade nicht lesen.";
  return {
    ok: true, status: "ok", uebrig: stand ? stand.uebrig : null, pakete,
    sagen: `${standSatz} ${paketSatz}`,
    card: {
      kind: "credits", tag: "Vera · Videos", title: "Video-Credits", subtitle: stand ? `Noch ${zahl(stand.uebrig)} Credits` : "Stand gerade nicht lesbar",
      heading: "Pakete zum Nachbestellen",
      items: pakete.map((p) => ({ level: "info", icon: "euro", text: `${zahl(p.credits)} Credits: ${euro(p.preis)} netto, ${minutenText(p.minuten)}` })),
      footer: "Sag zum Beispiel „Bestell 500 Credits“",
    },
  };
}

/** Bestellblatt und fertige Karte fuer ein Credit-Paket (Kartenart wie bei den Kolleginnen: bestellung_unterschrift). */
export function creditBestellKarte(b, { fertig = false } = {}) {
  const an = [b.rechnungAn?.name, b.rechnungAn?.street, b.rechnungAn?.zipCity].map(s).filter(Boolean).join(", ");
  const abrechnung = "Berechnet wird einmalig mit der nächsten Monatsrechnung.";
  const fest = [
    { level: "info", icon: "euro", text: `Paket ${zahl(b.credits)} Video-Credits: ${euro(b.preis)} netto, einmalig` },
    { level: "info", icon: "calendar", text: abrechnung },
    ...(an ? [{ level: "info", icon: "doc", text: `Rechnung an ${an}` }] : []),
  ];
  if (fertig) {
    const wann = b.unterschriebenAmMs ? ` am ${datumDe(heuteIso(new Date(b.unterschriebenAmMs)))} um ${uhrDe(b.unterschriebenAmMs)} Uhr` : "";
    const probe = b.probe === true;  // Probelauf: nichts gutgeschrieben, also auch nichts so melden
    return {
      kind: "bestellung_unterschrift", bestellId: s(b.id), offen: false, tag: probe ? "Probelauf" : "Gutgeschrieben", title: "Bestellung",
      subtitle: `vom ${datumDe(b.tag)}`, heading: probe ? "Unterschrieben (Probelauf)" : "Unterschrieben und gutgeschrieben",
      items: [
        probe
          ? { level: "warn", icon: "clock", text: "Probelauf: die Video-Credits sind nicht gutgeschrieben, es wird nichts berechnet" }
          : { level: "ok", icon: "check", text: `${zahl(b.credits)} Video-Credits sind ab sofort da` },
        { level: "ok", icon: "doc", text: `Unterschrieben${wann}${b.von ? ` von ${b.von}` : ""}` },
        ...fest,
        ...(probe ? [] : [{ level: "info", icon: "mail", text: "Bestätigung kommt per E-Mail" }]),
      ],
      footer: "Bestellt per Clara, mit Unterschrift",
    };
  }
  return {
    kind: "bestellung_unterschrift", bestellId: s(b.id), offen: true, tag: "Bitte unterschreiben", title: "Bestellung",
    subtitle: `vom ${datumDe(b.tag)}`, heading: "Verbindliche Bestellung",
    items: [...fest, ...(b.von ? [{ level: "info", icon: "person", text: `Bestellt von ${b.von}` }] : [])],
    footer: "Antippen, um mit dem Finger zu unterschreiben",
    blatt: blattAus(b, {
      posten: [{ titel: `Video-Credits für Vera · Paket ${zahl(b.credits)} Credits`, preis: euro(b.preis), klein: "netto, einmalig" }],
      netto: b.preis, takt: "einmalig",
      bedingungen: [abrechnung, "Gekaufte Credits verfallen nicht."],
      erfolg: `Die ${zahl(b.credits)} Credits sind damit sofort gutgeschrieben.`,
    }),
  };
}

/**
 * aktion "credits_bestellen": ohne Ja Paket, Preis und Frage; mit Ja das Bestellblatt zum Unterschreiben aufs Handy.
 * Gutgeschrieben wird erst mit der Finger-Unterschrift. Nur Admin mit bekanntem Sprecher (pruefeAufrufer).
 */
export async function creditsBestellen(cid, body, d) {
  const { billing, vera, stand, regeln } = await lage(cid, d);
  if (billing.gesperrt === true) return { ok: false, status: "fehler", grund: "praxis_gesperrt", sagen: "Die Praxis ist gerade gesperrt, deshalb kann ich nichts bestellen. Bitte meldet euch bei Pickadoc." };
  if (!vera) return { ok: false, status: "ok", grund: "vera_fehlt", sagen: VERA_FEHLT };
  const pakete = paketListe(regeln);
  const credits = Math.round(Number(body.paket));
  const paket = pakete.find((p) => p.credits === credits);
  if (!paket) {
    return {
      ok: false, status: "ok", grund: "paket_fehlt",
      sagen: `Welches Paket soll es sein? Es gibt ${pakete.map((p) => `${zahl(p.credits)} Credits für ${euro(p.preis)}`).join(", ")}, jeweils netto.`,
    };
  }
  const tag = heuteIso();
  if (!istJa(body.bestaetigt)) {
    const habt = stand ? ` Ihr habt gerade noch ${zahl(stand.uebrig)} Credits.` : "";
    return {
      ok: true, status: "vorschau", paket: credits, preis: paket.preis, erledigt: false,
      sagen: `Das Paket mit ${zahl(credits)} Video-Credits kostet ${euro(paket.preis)} netto, einmalig. Das reicht für ${minutenText(paket.minuten)}.${habt} `
        + "Die Credits sind mit deiner Unterschrift sofort da und verfallen nicht. Berechnet wird mit der nächsten Monatsrechnung. "
        + `${zusageSatz(process.env, { garantie: false })} Soll ich dir die Bestellung zum Unterschreiben aufs Handy legen?`,
      card: {
        kind: "credits", tag: "Vera · Videos", title: `${zahl(credits)} Video-Credits`, subtitle: stand ? `Ihr habt noch ${zahl(stand.uebrig)} Credits` : "",
        heading: "Nachbestellen",
        items: [
          { level: "info", icon: "euro", text: `${euro(paket.preis)} netto, einmalig` },
          { level: "info", icon: "clock", text: `Reicht für ${minutenText(paket.minuten)}` },
          { level: "info", icon: "calendar", text: "Berechnet wird einmalig mit der nächsten Monatsrechnung." },
          { level: "info", icon: "doc", text: "Sofort da mit deiner Unterschrift auf dem Handy, verfallen nicht" },
        ],
        footer: "Sag „Ja“, dann kommt die Bestellung zum Unterschreiben",
      },
    };
  }
  const uid = s(body.userId);
  const alle = d.mitarbeiter ? await d.mitarbeiter(cid).catch(() => []) : [];
  const ich = alle.find((u) => u.id === uid) || null;
  const von = ich ? [ich.title, ich.firstName, ich.lastName].map(s).filter(Boolean).join(" ") : s(body.sprecherName);
  const standort = d.standorte ? await hauptStandort(cid, d).catch(() => null) : null;
  const bestellung = {
    art: "credits", status: "wartet", credits, preis: paket.preis, euroJeCredit: regeln.euroJeCredit, tag, userId: uid, von, email: s(ich?.email),
    rechnungAn: rechnungAnAus(billing, standort), praxis: s(standort?.name), ...(await bestellRahmen(d, process.env, { garantie: false })),
  };
  bestellung.id = await d.bestellungAnlegen(cid, bestellung);
  const an = s(bestellung.rechnungAn.name);
  return {
    ok: true, status: "unterschrift", paket: credits, bestellId: bestellung.id, erledigt: false, gutgeschrieben: false, preis: paket.preis,
    sagen: `Die Bestellung liegt jetzt auf deinem Handy: ${zahl(credits)} Video-Credits für ${euro(paket.preis)} netto${an ? `, Rechnung an ${an}` : ""}. `
      + "Bitte lies sie durch und unterschreib mit dem Finger. Erst mit deiner Unterschrift sind die Credits da.",
    card: creditBestellKarte(bestellung),
  };
}

/** Mailtexte zur unterschriebenen Credit-Bestellung: an Pickadoc (Unterschrift im Anhang) und an den Besteller. */
export function creditBestellMailTexte(b, { cid = "", unterschriebenAmMs = 0 } = {}) {
  const geld = (n) => Number(n).toLocaleString("de-DE", { minimumFractionDigits: 2 });
  const an = [b.rechnungAn?.name, b.rechnungAn?.street, b.rechnungAn?.zipCity].map(s).filter(Boolean).join(", ");
  const wann = unterschriebenAmMs ? `${datumDe(heuteIso(new Date(unterschriebenAmMs)))} um ${uhrDe(unterschriebenAmMs)} Uhr` : datumDe(b.tag);
  const kopf = [
    `- Paket ${zahl(b.credits)} Video-Credits: ${geld(b.preis)} € netto, einmalig`,
    "Berechnet wird einmalig mit der nächsten Monatsrechnung.",
    an ? `Rechnung an: ${an}` : "",
  ].filter(Boolean);
  const praxis = s(b.praxis) || cid;
  const intern = [
    `${praxis} hat per Clara Video-Credits bestellt und auf dem Handy unterschrieben.`,
    "",
    ...kopf,
    "",
    `Bestellt und unterschrieben von ${b.von || "unbekannt"}${b.email ? ` <${b.email}>` : ""} am ${wann}.`,
    "Die Unterschrift hängt an. Die Credits sind gutgeschrieben; die Position ist für die Monatsrechnung vorgemerkt (Superuser, Wunschfunktionen).",
    `Praxis-ID ${cid}, Bestellung ${s(b.id)}.`,
  ].join("\n");
  const kunde = [
    b.von ? `Hallo ${b.von},` : "Hallo,",
    "",
    `vielen Dank für Ihre Bestellung vom ${wann}. ${zahl(b.credits)} Video-Credits sind für ${praxis} ab sofort gutgeschrieben.`,
    "",
    ...kopf,
    "",
    "Ihr Pickadoc-Team",
  ].join("\n");
  return { intern, kunde, betreff: `${zahl(b.credits)} Video-Credits` };
}

// Die Unterschrift laeuft ueber denselben Weg wie bei den Kolleginnen (kolleginnen.js bestellungUnterschreiben).
bestellArt("credits", { karte: creditBestellKarte, abschliessen: "creditBestellungAbschliessen" });
