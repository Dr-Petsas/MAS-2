// Praxis-Einrichtung mit Clara: Teil "praxis" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { EINRICHTUNG_KENNUNG, PRAXIS_FELDER, ROLLEN, auswahlKarte, emailOk, hauptStandort, istJa, kurz, personName, rolleNormal, s } from "./basis.js";

/** Fachgruppen-Kataloge (docgendaweb/functions/src/data/landingpages-catalog, Stand 04.12.2026). */
export const FACHGRUPPEN = {
  "anaesthesiologie": "Anästhesiologie",
  "augenheilkunde": "Augenheilkunde",
  "chirurgie": "Allgemein- und Viszeralchirurgie",
  "dermatologie": "Dermatologie",
  "diabetologie-endokrinologie": "Diabetologie / Endokrinologie",
  "gastroenterologie": "Gastroenterologie",
  "gefaessmedizin": "Gefäßmedizin",
  "gynaekologie": "Gynäkologie",
  "hausarzt": "Allgemeinmedizin / Hausarzt",
  "hno": "HNO-Heilkunde",
  "innere-medizin": "Innere Medizin",
  "kardiologie": "Kardiologie",
  "kieferorthopaedie": "Kieferorthopädie",
  "kinder-jugendmedizin": "Kinder- und Jugendmedizin",
  "neurologie": "Neurologie",
  "onkologie": "Onkologie",
  "oralchirurgie-mkg": "Oralchirurgie / MKG-Chirurgie",
  "orthopaedie": "Orthopädie",
  "plastische-chirurgie": "Plastische und Ästhetische Chirurgie",
  "pneumologie": "Pneumologie",
  "psychiatrie-psychotherapie": "Psychiatrie und Psychotherapie",
  "radiologie": "Radiologie",
  "rheumatologie": "Rheumatologie",
  "urologie": "Urologie",
  "zahnmedizin": "Zahnmedizin",
};

/** Wer hat die Praxis-Ebene erledigt? Nur der Erste wird gemerkt. */
export async function praxisVonMerken(cid, body, d) {
  const liste = await d.einrichtungLesen(cid).catch(() => ({}));
  if (liste?.praxisVon?.name) return;
  const name = kurz(body.sprecherName, 80);
  if (!name) return;
  await d.einrichtungMerken(cid, { praxisVon: { name, userId: s(body.userId) || null, amMs: Date.now() } }).catch(() => {});
}

export async function fachgruppe(cid, body, d) {
  const key = s(body.fachgruppe).toLowerCase();
  const name = FACHGRUPPEN[key];
  if (!name) {
    return {
      ok: false, status: "rueckfrage", grund: "fachgruppe_unbekannt", fachgruppen: Object.entries(FACHGRUPPEN).map(([k, n]) => ({ key: k, name: n })),
      card: auswahlKarte({ title: "Fachgruppe", heading: "Welche Fachrichtung hat die Praxis?", satz: "Unsere Fachgruppe ist {wahl}.",
        optionen: Object.values(FACHGRUPPEN).sort((x, y) => x.localeCompare(y, "de")).map((n) => ({ text: n })) }),
      sagen: "Welche Fachrichtung hat die Praxis? Ich zeige Ihnen die Auswahl auf dem Bildschirm.",
    };
  }
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  if (await d.besuchsgruende(cid, standort.id)) {
    return { ok: false, status: "fehler", grund: "schon_eingerichtet", sagen: "Die Praxis hat schon Besuchsgründe. Die Fachgruppe spiele ich nicht doppelt ein; einzelne Besuchsgründe ändern wir gezielt." };
  }
  if (!istJa(body.bestaetigt)) {
    return {
      ok: true, status: "vorschau", bestaetigungNoetig: true, fachgruppe: { key, name },
      card: { kind: "fachgruppe", tag: "Einrichtung · Vorschau", title: name, heading: "Das kommt in Ihre Praxis",
        items: [{ level: "info", text: "Besuchsgründe mit Dauer, online buchbar" }, { level: "info", text: "Dokumente für SignR (Anamnese, Aufklärung)" }, { level: "info", text: "ClonR-Skripte für Ihre Videos" }],
        footer: "Clara mit Ja bestätigen" },
      sagen: `Ich richte die Praxis für ${name} ein: die passenden Besuchsgründe, Dokumente und ClonR-Skripte aus unserem Katalog. Soll ich?`,
    };
  }
  const r = await d.fachgruppeAuftrag(cid, { art: "fachgruppe", catalogKey: key, locationId: standort.id, doctorName: kurz(body.sprecherName, 80) });
  if (r.status === "laeuft") {
    await d.einrichtungMerken(cid, { fachgruppe: key }).catch(() => {});
    return { ok: true, status: "laeuft", fachgruppe: { key, name }, sagen: "Ich spiele das Paket gerade ein, das dauert einen Moment. Fragen Sie mich gleich nach dem Stand." };
  }
  if (r.status !== "ok") {
    const text = r.grund === "schon_eingerichtet" ? "Die Praxis hatte inzwischen schon Besuchsgründe, ich habe nichts doppelt eingespielt." : "Das Einspielen hat nicht geklappt. Bitte versuchen Sie es gleich noch einmal.";
    return { ok: false, status: "fehler", grund: r.grund || "intern", sagen: text };
  }
  await d.einrichtungMerken(cid, { fachgruppe: key }).catch(() => {});
  await praxisVonMerken(cid, body, d);
  const dok = Number(r.dokumente) || 0;
  return {
    ok: true, status: "ok", fachgruppe: { key, name }, besuchsgruende: Number(r.besuchsgruende) || 0, dokumente: dok,
    sagen: `Erledigt. Die Praxis hat jetzt ${Number(r.besuchsgruende) || 0} Besuchsgründe für ${name}${dok ? ` und ${dok} Dokumente` : ""}. Texte und Titel der Landingpages sind schon dabei. Schauen Sie nur grob drüber, ob Ihnen die Zeiten passen; Feinheiten richten Sie am bequemsten am Praxis-PC ein.`,
  };
}

/** Nur bekannte Felder, gekuerzt. Rein, damit testbar. */
export function praxisFelder(eingabe) {
  const e = eingabe && typeof eingabe === "object" ? eingabe : {};
  const aus = {};
  for (const f of Object.keys(PRAXIS_FELDER)) {
    if (e[f] == null || !s(e[f])) continue;
    aus[f] = kurz(e[f], f === "name" ? 120 : 80);
  }
  if (aus.email && !emailOk(aus.email)) delete aus.email;
  if (aus.postalCode && !/^\d{5}$/.test(aus.postalCode)) delete aus.postalCode;
  return aus;
}

/**
 * Formular-Karte fuer den Flipscreen: jedes Feld mit Stand (ok, neu, fehlt). Ein angetipptes Feld laesst sich
 * eintippen; das Handy schickt dann `satz` mit Feld und Wert an Clara, sie macht daraus die neue Vorschau.
 */
export function praxisKarte(standort, felder = {}, { vorschau = false } = {}) {
  const liste = Object.entries(PRAXIS_FELDER).map(([f, label]) => {
    const alt = s(standort?.[f]);
    const neu = f in felder && s(felder[f]) !== alt;
    const wert = neu ? s(felder[f]) : alt;
    return { key: f, label, wert, status: neu ? "neu" : wert ? "ok" : "fehlt", ...(neu && alt ? { vorher: alt } : {}) };
  });
  const fehlt = liste.filter((x) => x.status === "fehlt").length;
  return {
    kind: "formular", tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung", title: "Praxisdaten",
    heading: liste.find((x) => x.key === "name")?.wert || "Ihre Praxis",
    felder: liste, satz: "Praxisdaten: {label} ist {wert}.", bearbeitbar: true,
    footer: vorschau ? "Prüfen und Clara mit Ja bestätigen · Feld antippen zum Tippen"
      : fehlt ? `${fehlt} ${fehlt === 1 ? "Angabe fehlt" : "Angaben fehlen"} · Feld antippen oder Clara sagen` : "Feld antippen oder Clara sagen, was sich ändern soll",
  };
}

export async function praxis(cid, body, d, { mitUndo }) {
  const felder = praxisFelder(body.felder);
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  if (!Object.keys(felder).length) {
    // Ohne Felder: aktuellen Stand zeigen und fragen (Cockpit "Praxisdaten" angetippt).
    const karte = praxisKarte(standort);
    const fehlen = karte.felder.filter((x) => x.status === "fehlt").map((x) => x.label);
    return {
      ok: true, status: "auswahl", card: karte,
      sagen: fehlen.length ? `Für die Praxisdaten fehlt noch: ${fehlen.join(", ")}. Sagen Sie es mir einfach, oder tippen Sie es auf der Karte ein.`
        : "Die Praxisdaten sind vollständig. Was soll ich ändern?",
    };
  }
  const liste = Object.entries(felder).map(([f, v]) => `${PRAXIS_FELDER[f]} ${v}`).join(", ");
  if (!istJa(body.bestaetigt)) {
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, felder, card: praxisKarte(standort, felder, { vorschau: true }), sagen: `Ich trage ein: ${liste}. Stimmt das so?` };
  }
  const vorher = Object.fromEntries(Object.keys(felder).map((f) => [f, s(standort[f])]));
  await d.standortSetzen(cid, standort.id, felder);
  return {
    ok: true, status: "ok", felder, card: praxisKarte({ ...standort, ...felder }), sagen: `Erledigt, ich habe ${liste} eingetragen.`,
    ...mitUndo("einrichtung", { id: `praxis:${standort.id}`, label: "die Praxisdaten", vorher: JSON.stringify(vorher) }),
  };
}

/** Pruefen und vereinheitlichen. Rein, damit testbar. */
export function mitarbeiterEingabe(eingabe) {
  const e = eingabe && typeof eingabe === "object" ? eingabe : {};
  const p = {
    titel: kurz(e.titel, 30),
    vorname: kurz(e.vorname, 60),
    nachname: kurz(e.nachname, 60),
    geschlecht: ["f", "m", "d"].includes(s(e.geschlecht)) ? s(e.geschlecht) : "",
    rolle: rolleNormal(e.rolle),
    email: s(e.email).toLowerCase(),
    kalender: e.kalender == null ? null : istJa(e.kalender),
    admin: istJa(e.admin),
  };
  const fehlt = [];
  if (!p.nachname) fehlt.push("den Nachnamen");
  if (!p.rolle) fehlt.push("die Rolle (Behandler, Assistenz, Empfang, Praxismanagement, Verwaltung oder Technik)");
  if (p.email && !emailOk(p.email)) fehlt.push("eine gültige E-Mail-Adresse");
  // Behandler bekommen standardmaessig einen Kalender, alle anderen nur auf Wunsch.
  if (p.kalender === null) p.kalender = p.rolle === "doctor";
  return { person: p, fehlt };
}

/**
 * Team-Karte: alle Mitarbeiter als Kacheln, dazu die Person, die gerade angelegt wird (mit fehlenden Angaben).
 * Rein, damit testbar.
 */
export function teamKarte(mitarbeiter, { neu = null, fehlt = [], vorschau = false, angelegt = false } = {}) {
  const leute = mitarbeiter.map((u) => ({
    name: personName({ titel: u.title, vorname: u.firstName, nachname: u.lastName }) || s(u.email) || "ohne Namen",
    rolle: ROLLEN[u.role] || s(u.role),
    kalender: Array.isArray(u.calendarIds) && u.calendarIds.length > 0,
    admin: u.isAdmin === true,
    ...(s(u.avatarUrl).startsWith("https://") ? { bild: s(u.avatarUrl) } : {}),
  })).sort((a, b) => a.name.localeCompare(b.name, "de")).slice(0, 30);
  const karte = {
    kind: "team", tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung", title: "Team",
    heading: `${leute.length} ${leute.length === 1 ? "Person" : "Personen"}`, leute,
    neuSatz: "Ich möchte einen Mitarbeiter anlegen.",
    footer: vorschau ? "Clara mit Ja bestätigen" : fehlt.length ? "Sagen Sie Clara, was fehlt" : "Plus antippen oder Clara sagen, wen sie anlegen soll",
  };
  if (neu) {
    karte.neu = {
      name: personName(neu) || "Neue Person", rolle: ROLLEN[neu.rolle] || "", email: s(neu.email),
      kalender: neu.kalender === true, admin: neu.admin === true, fehlt: fehlt.map((f) => f.replace(/^(den|die|eine) /, "").split(" (")[0]),
      angelegt: !!angelegt,
    };
  }
  return karte;
}

export async function mitarbeiter(cid, body, d, { mitUndo }) {
  const leer = !body.person || typeof body.person !== "object" || !Object.values(body.person).some((v) => s(v));
  const { person: p, fehlt } = mitarbeiterEingabe(body.person);
  if (leer) {
    const team = await d.mitarbeiter(cid);
    return {
      ok: true, status: "auswahl", card: teamKarte(team),
      sagen: `Im Team ${team.length === 1 ? "ist eine Person" : `sind ${team.length} Personen`}. Wen soll ich anlegen? Ich brauche Name und Rolle, für einen eigenen Zugang auch die E-Mail.`,
    };
  }
  if (fehlt.length) {
    const team = await d.mitarbeiter(cid);
    return { ok: false, status: "rueckfrage", fehlt, card: teamKarte(team, { neu: p, fehlt }), sagen: `Dafür brauche ich noch ${fehlt.join(" und ")}.` };
  }
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const name = personName(p);
  if (p.email && await d.emailVergeben(p.email)) {
    return { ok: false, status: "fehler", grund: "email_vergeben", sagen: `Die E-Mail-Adresse ${p.email} hat schon einen Pickadoc-Zugang. Bitte eine andere nennen oder ohne E-Mail anlegen.` };
  }
  const vorschau = [
    `${name} als ${ROLLEN[p.rolle]}`,
    p.kalender ? "mit eigenem Kalender" : "ohne eigenen Kalender",
    p.email ? `mit Zugang für ${p.email}` : "ohne eigenen Zugang",
    p.admin ? "mit Admin-Rechten" : "",
  ].filter(Boolean).join(", ");
  if (!istJa(body.bestaetigt)) {
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, person: p, card: teamKarte(await d.mitarbeiter(cid), { neu: p, vorschau: true }), sagen: `Ich lege an: ${vorschau}. Soll ich?` };
  }

  // Zugang zuerst: scheitert er, ist noch nichts geschrieben.
  const uid = p.email ? await d.zugangAnlegen(p.email) : d.neueId(cid);
  const kid = p.kalender ? d.neueKalenderId(cid, standort.id) : "";
  try {
    await d.nutzerSchreiben(cid, uid, {
      id: uid,
      clientId: cid,
      role: p.rolle,
      email: p.email,
      gender: p.geschlecht,
      title: p.titel,
      firstName: p.vorname,
      lastName: p.nachname,
      calendarIds: kid ? [kid] : [],
      allowOnlineAppointments: !!kid,
      isEnabled: true,
      isAdmin: p.admin,
      locationId: standort.id,
      locationName: s(standort.name),
      showTour: true,
      createdBy: EINRICHTUNG_KENNUNG,
      createdAtMs: Date.now(),
    });
    if (kid) {
      await d.kalenderSchreiben(cid, standort.id, kid, {
        id: kid,
        clientId: cid,
        locationId: standort.id,
        locationName: s(standort.name),
        userId: uid,
        name: [s(p.titel), p.nachname].filter(Boolean).join(" "),
        abbreviation: "",
        calendarSpecialtyId: null,
        selected: false,
        allowOnlineAppointments: true,
        showPractitionerNameOnline: true,
        internal: false,
        parentId: "",
        parentName: "",
        children: [],
        license: "free",
        subscriptionId: "",
        avatarUrl: "",
        isDeleted: false,
        availabilitySlots: [],
      });
    }
    if (p.email) await d.zugangRechte(uid, { role: p.rolle, isAdmin: p.admin, clientId: cid });
  } catch (e) {
    // Halbe Anlage wieder wegraeumen, damit kein verwaister Zugang bleibt.
    if (kid) await d.kalenderLoeschen(cid, standort.id, kid).catch(() => {});
    await d.nutzerLoeschen(cid, uid).catch(() => {});
    if (p.email) await d.zugangLoeschen(uid).catch(() => {});
    throw e;
  }

  const login = p.email ? ` ${p.vorname || name} setzt das Passwort selbst über „Passwort vergessen“ auf der Login-Seite.` : "";
  return {
    ok: true, status: "ok", person: { ...p, id: uid, kalenderId: kid || null },
    card: teamKarte((await d.mitarbeiter(cid)).filter((u) => u.id !== uid), { neu: p, angelegt: true }),
    sagen: `Erledigt, ${name} ist angelegt${kid ? " und hat einen eigenen Kalender" : ""}.${login}`,
    ...mitUndo("einrichtung", { id: `mitarbeiter:${standort.id}:${uid}:${kid}:${p.email ? "1" : "0"}`, label: `${name} anlegen` }),
  };
}

export function praxisRoh(vorher) {
  const aus = {};
  for (const f of Object.keys(PRAXIS_FELDER)) if (f in vorher) aus[f] = s(vorher[f]);
  return aus;
}
