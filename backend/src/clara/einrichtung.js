// Praxis-Einrichtung mit Clara (04.12.2026, Michael: "Einrichtung komplett ueber Clara, Sprache und Chat").
//
// Ein Werkzeug, mehrere Aktionen. Clara (Sprache oder Chat) liefert die Felder fertig verstanden vom
// Sprachmodell; hier wird nichts aus Saetzen herausgelesen. Jede Antwort hat `sagen` (sprechfertig) und
// fuer den PC/Flipscreen die nackten Daten.
//
//   stand              Was ist eingerichtet, was fehlt noch? (liest nur; mit userId auch die persoenliche Ebene)
//   praxis             Praxisdaten (Name, Adresse, Telefon, E-Mail) aendern
//   fachgruppe         Fachgruppen-Paket einspielen: Besuchsgruende, Dokumente, ClonR-Skripte (einmal je Praxis)
//   mitarbeiter        Mitarbeiter anlegen, auf Wunsch mit eigenem Kalender
//
// Schreiben ist zweistufig wie bei allen Clara-Aktionen: ohne `bestaetigt` nur Vorschau, die Clara vorliest;
// erst mit `bestaetigt: true` wird geschrieben. Jede Schreib-Aktion liefert `undo` (clara/rueckgaengig.js).
//
// Passwoerter laufen NIE durch Clara. Ein Mitarbeiter mit E-Mail bekommt einen Zugang ohne Passwort und
// setzt es selbst ueber "Passwort vergessen" auf der Login-Seite.
//
// Die Datenform folgt docgendaweb (functions/src/controllers/users.ts createNewUser,
// services/installationsService.ts createCalendar, models/calendar.ts toJSON).

const EINRICHTUNG_KENNUNG = "Clara-Einrichtung";
const ZURUECK_MS = 15 * 60 * 1000; // wie RUECKGAENGIG_MS

const ROLLEN = {
  doctor: "Behandler",
  assistant: "Assistenz",
  secretary: "Empfang",
  manager: "Praxismanagement",
  administrativeAgent: "Verwaltung",
  technician: "Technik",
};
const PRAXIS_FELDER = {
  name: "Praxisname",
  street: "Straße",
  postalCode: "Postleitzahl",
  city: "Ort",
  phoneNumber: "Telefon",
  email: "E-Mail",
};

const s = (x) => (x == null ? "" : String(x).trim());
const kurz = (x, n = 120) => s(x).replace(/\s+/g, " ").slice(0, n);
const istJa = (x) => x === true || x === "true";
const emailOk = (e) => {
  const t = s(e);
  const at = t.indexOf("@");
  return at > 0 && t.indexOf(".", at) > at + 1 && !t.includes(" ") && t.length <= 200;
};

export function rolleNormal(rolle) {
  const r = s(rolle);
  if (ROLLEN[r]) return r;
  const treffer = Object.entries(ROLLEN).find(([, label]) => label.toLowerCase() === r.toLowerCase());
  return treffer ? treffer[0] : "";
}

export function personName(p) {
  return [s(p.titel), s(p.vorname), s(p.nachname)].filter(Boolean).join(" ");
}

/** Firestore-Zugriffe. In Tests durch eine Attrappe ersetzt. */
export async function firestoreDeps() {
  const { default: admin } = await import("../firebase.js");
  const db = admin.firestore();
  const client = (cid) => db.collection("clients").doc(cid);
  return {
    async standorte(cid) {
      const snap = await client(cid).collection("locations").get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.isDeleted !== true);
    },
    async standortSetzen(cid, lid, felder) {
      await client(cid).collection("locations").doc(lid).set(felder, { merge: true });
    },
    async mitarbeiter(cid) {
      const snap = await client(cid).collection("users").get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((u) => u.isEnabled !== false && u.role !== "patient");
    },
    async kalender(cid, lid) {
      const snap = await client(cid).collection("locations").doc(lid).collection("calendars").get();
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((c) => c.isDeleted !== true);
    },
    async besuchsgruende(cid, lid) {
      const snap = await client(cid).collection("locations").doc(lid).collection("visitMotives").limit(1).get();
      return snap.size;
    },
    async emailVergeben(email) {
      try { await admin.auth().getUserByEmail(email); return true; } catch (e) {
        if (e?.code === "auth/user-not-found") return false;
        throw e;
      }
    },
    async zugangAnlegen(email) {
      const u = await admin.auth().createUser({ email, disabled: false });
      return u.uid;
    },
    async zugangRechte(uid, claims) { await admin.auth().setCustomUserClaims(uid, claims); },
    async zugangLoeschen(uid) { await admin.auth().deleteUser(uid); },
    neueId(cid) { return client(cid).collection("users").doc().id; },
    neueKalenderId(cid, lid) { return client(cid).collection("locations").doc(lid).collection("calendars").doc().id; },
    async nutzerSchreiben(cid, uid, daten) { await client(cid).collection("users").doc(uid).set(daten); },
    async nutzerLesen(cid, uid) {
      const doc = await client(cid).collection("users").doc(uid).get();
      return doc.exists ? doc.data() : null;
    },
    async nutzerLoeschen(cid, uid) { await client(cid).collection("users").doc(uid).delete(); },
    async kalenderSchreiben(cid, lid, kid, daten) {
      await client(cid).collection("locations").doc(lid).collection("calendars").doc(kid).set(daten);
    },
    async kalenderLoeschen(cid, lid, kid) {
      await client(cid).collection("locations").doc(lid).collection("calendars").doc(kid).delete();
    },
    // Gemeinsame Einrichtungsliste der Praxis: wer hat die Praxis-Ebene erledigt?
    async einrichtungLesen(cid) {
      const doc = await client(cid).collection("mas_config").doc("einrichtung").get();
      return doc.exists ? doc.data() : {};
    },
    async einrichtungMerken(cid, patch) {
      await client(cid).collection("mas_config").doc("einrichtung").set(patch, { merge: true });
    },
    // Fachgruppen-Paket: Auftrag an die Cloud Function onClaraEinrichtungAuftrag (docgendaweb), Ergebnis abwarten.
    async fachgruppeAuftrag(cid, auftrag, { warteMs = 25000 } = {}) {
      const ref = client(cid).collection("mas_einrichtung").doc();
      await ref.set({ ...auftrag, angelegtAmMs: Date.now() });
      const ende = Date.now() + warteMs;
      while (Date.now() < ende) {
        await new Promise((r) => setTimeout(r, 1500));
        const snap = await ref.get();
        const st = snap.exists ? snap.data()?.status : "";
        if (st === "ok" || st === "fehler") return { id: ref.id, ...snap.data() };
      }
      return { id: ref.id, status: "laeuft" };
    },
  };
}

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

async function hauptStandort(cid, d) {
  const alle = await d.standorte(cid);
  if (!alle.length) return null;
  return [...alle].sort((a, b) => s(a.name).localeCompare(s(b.name), "de"))[0];
}

const hatZeiten = (k) => Array.isArray(k?.availabilitySlots) && k.availabilitySlots.length > 0;

/**
 * Zwei Ebenen (Michael 04.12.2026): die Praxis-Ebene macht EINER fuer alle, die persoenliche Ebene jeder
 * Behandler fuer sich. Rein, damit testbar.
 *   praxis:      Praxisdaten, Fachgruppe (Besuchsgruende, Dokumente, ClonR-Skripte), Mitarbeiter
 *   persoenlich: eigener Kalender, eigene Sprechzeiten (nur mit bekanntem Sprecher)
 */
export function offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende, ich = null }) {
  const praxis = [];
  const fehlt = ["name", "street", "postalCode", "city", "phoneNumber"].filter((f) => !s(standort?.[f]));
  if (fehlt.length) praxis.push({ ebene: "praxis", punkt: "praxis", text: `Praxisdaten: es fehlt ${fehlt.map((f) => PRAXIS_FELDER[f]).join(", ")}` });
  if (!besuchsgruende) praxis.push({ ebene: "praxis", punkt: "fachgruppe", text: "Fachgruppe: noch nicht gewählt (Besuchsgründe, Dokumente, ClonR-Skripte)" });
  if (!mitarbeiter.length) praxis.push({ ebene: "praxis", punkt: "mitarbeiter", text: "Mitarbeiter: noch niemand angelegt" });

  const persoenlich = [];
  if (ich) {
    const meine = kalender.filter((k) => s(k.userId) === s(ich.id) || (Array.isArray(ich.calendarIds) && ich.calendarIds.includes(k.id)));
    if (!meine.length) persoenlich.push({ ebene: "persoenlich", punkt: "kalender", text: "Ihr Kalender: noch keiner" });
    else if (!meine.some(hatZeiten)) persoenlich.push({ ebene: "persoenlich", punkt: "sprechzeiten", text: "Ihre Sprechzeiten: noch keine eingetragen" });
  } else if (!kalender.length) {
    praxis.push({ ebene: "praxis", punkt: "kalender", text: "Kalender: noch keiner angelegt" });
  }
  return [...praxis, ...persoenlich];
}

function standSagen({ standort, mitarbeiter, offen, praxisVon, ich }) {
  const teile = [];
  const praxisOffen = offen.filter((o) => o.ebene === "praxis");
  const meinOffen = offen.filter((o) => o.ebene === "persoenlich");
  const vonAnderem = praxisVon?.name && (!ich || s(praxisVon.userId) !== s(ich.id));
  if (!praxisOffen.length && vonAnderem) {
    teile.push(`Die Praxis hat ${praxisVon.name} schon eingerichtet.`);
  } else {
    teile.push(standort?.name ? `Die Praxis heißt ${standort.name}.` : "Die Praxis hat noch keinen Namen.");
    teile.push(mitarbeiter.length === 1 ? "Es gibt einen Mitarbeiter." : `Es gibt ${mitarbeiter.length} Mitarbeiter.`);
  }
  if (!offen.length) teile.push(ich ? "Für Sie ist alles eingerichtet." : "Die Grundeinrichtung ist vollständig.");
  else {
    if (praxisOffen.length) teile.push(`Für die Praxis fehlt noch: ${praxisOffen.map((o) => o.text.split(":")[0]).join(", ")}.`);
    if (meinOffen.length) teile.push(`${praxisOffen.length ? "Und für Sie" : "Für Sie fehlt nur noch"}: ${meinOffen.map((o) => o.text.split(":")[0].replace(/^Ihre?\s+/, "")).join(", ")}.`);
  }
  return teile.join(" ");
}

async function stand(cid, body, d) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort. Den legt Pickadoc beim Vertragsabschluss an; bitte melden Sie sich beim Support." };
  const [mitarbeiter, kalender, besuchsgruende, liste] = await Promise.all([
    d.mitarbeiter(cid), d.kalender(cid, standort.id), d.besuchsgruende(cid, standort.id), d.einrichtungLesen(cid),
  ]);
  const ich = s(body.userId) ? mitarbeiter.find((u) => u.id === s(body.userId)) || null : null;
  const offen = offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende, ich });
  return {
    ok: true,
    status: "ok",
    praxis: Object.fromEntries(Object.keys(PRAXIS_FELDER).map((f) => [f, s(standort[f])])),
    praxisVon: liste?.praxisVon?.name ? { name: s(liste.praxisVon.name) } : null,
    fachgruppe: s(liste?.fachgruppe) ? { key: s(liste.fachgruppe), name: FACHGRUPPEN[s(liste.fachgruppe)] || s(liste.fachgruppe) } : null,
    fachgruppen: besuchsgruende ? null : Object.entries(FACHGRUPPEN).map(([key, name]) => ({ key, name })),
    mitarbeiter: mitarbeiter.map((u) => ({
      name: personName({ titel: u.title, vorname: u.firstName, nachname: u.lastName }) || s(u.email),
      rolle: ROLLEN[u.role] || s(u.role),
      kalender: Array.isArray(u.calendarIds) && u.calendarIds.length > 0,
    })),
    kalender: kalender.map((k) => ({ name: s(k.name), sprechzeiten: hatZeiten(k) })),
    offen,
    sagen: standSagen({ standort, mitarbeiter, offen, praxisVon: liste?.praxisVon, ich }),
  };
}

/** Wer hat die Praxis-Ebene erledigt? Nur der Erste wird gemerkt. */
async function praxisVonMerken(cid, body, d) {
  const liste = await d.einrichtungLesen(cid).catch(() => ({}));
  if (liste?.praxisVon?.name) return;
  const name = kurz(body.sprecherName, 80);
  if (!name) return;
  await d.einrichtungMerken(cid, { praxisVon: { name, userId: s(body.userId) || null, amMs: Date.now() } }).catch(() => {});
}

async function fachgruppe(cid, body, d) {
  const key = s(body.fachgruppe).toLowerCase();
  const name = FACHGRUPPEN[key];
  if (!name) {
    return { ok: false, status: "rueckfrage", grund: "fachgruppe_unbekannt", fachgruppen: Object.entries(FACHGRUPPEN).map(([k, n]) => ({ key: k, name: n })), sagen: "Welche Fachrichtung hat die Praxis? Ich zeige Ihnen die Auswahl auf dem Bildschirm." };
  }
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  if (await d.besuchsgruende(cid, standort.id)) {
    return { ok: false, status: "fehler", grund: "schon_eingerichtet", sagen: "Die Praxis hat schon Besuchsgründe. Die Fachgruppe spiele ich nicht doppelt ein; einzelne Besuchsgründe ändern wir gezielt." };
  }
  if (!istJa(body.bestaetigt)) {
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, fachgruppe: { key, name }, sagen: `Ich richte die Praxis für ${name} ein: die passenden Besuchsgründe, Dokumente und ClonR-Skripte aus unserem Katalog. Soll ich?` };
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
    sagen: `Erledigt. Die Praxis hat jetzt ${Number(r.besuchsgruende) || 0} Besuchsgründe für ${name}${dok ? ` und ${dok} Dokumente` : ""}. Einzelne Besuchsgründe können wir jederzeit anpassen.`,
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

async function praxis(cid, body, d, { mitUndo }) {
  const felder = praxisFelder(body.felder);
  if (!Object.keys(felder).length) {
    return { ok: false, status: "fehler", grund: "keine_felder", sagen: "Welche Praxisdaten soll ich eintragen? Zum Beispiel Name, Adresse oder Telefonnummer." };
  }
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const liste = Object.entries(felder).map(([f, v]) => `${PRAXIS_FELDER[f]} ${v}`).join(", ");
  if (!istJa(body.bestaetigt)) {
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, felder, sagen: `Ich trage ein: ${liste}. Stimmt das so?` };
  }
  const vorher = Object.fromEntries(Object.keys(felder).map((f) => [f, s(standort[f])]));
  await d.standortSetzen(cid, standort.id, felder);
  return {
    ok: true, status: "ok", felder, sagen: `Erledigt, ich habe ${liste} eingetragen.`,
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

async function mitarbeiter(cid, body, d, { mitUndo }) {
  const { person: p, fehlt } = mitarbeiterEingabe(body.person);
  if (fehlt.length) {
    return { ok: false, status: "rueckfrage", fehlt, sagen: `Dafür brauche ich noch ${fehlt.join(" und ")}.` };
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
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, person: p, sagen: `Ich lege an: ${vorschau}. Soll ich?` };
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
    sagen: `Erledigt, ${name} ist angelegt${kid ? " und hat einen eigenen Kalender" : ""}.${login}`,
    ...mitUndo("einrichtung", { id: `mitarbeiter:${standort.id}:${uid}:${kid}:${p.email ? "1" : "0"}`, label: `${name} anlegen` }),
  };
}

/** Gegenaktion fuer rueckgaengig.js: Praxisdaten zuruecksetzen oder frisch angelegten Mitarbeiter loeschen. */
export async function einrichtungZurueck(cid, undo, deps) {
  const d = deps || (await firestoreDeps());
  const teile = s(undo?.id).split(":");
  if (teile[0] === "praxis" && teile[1]) {
    let vorher = {};
    try { vorher = JSON.parse(s(undo.vorher) || "{}"); } catch { vorher = {}; }
    await d.standortSetzen(cid, teile[1], praxisRoh(vorher));
    return { ok: true };
  }
  if (teile[0] === "mitarbeiter" && teile[1] && teile[2]) {
    const [, lid, uid, kid, mitZugang] = teile;
    // Nur loeschen, was die Einrichtung selbst gerade angelegt hat: das `undo` kommt vom Aufrufer zurueck
    // und darf nie einen beliebigen Nutzer treffen.
    const n = await d.nutzerLesen(cid, uid);
    if (!n || n.createdBy !== EINRICHTUNG_KENNUNG || !(Date.now() - Number(n.createdAtMs) <= ZURUECK_MS)) return { ok: false };
    if (kid && !(Array.isArray(n.calendarIds) && n.calendarIds.includes(kid))) return { ok: false };
    if (kid) await d.kalenderLoeschen(cid, lid, kid);
    await d.nutzerLoeschen(cid, uid);
    if (mitZugang === "1" && n.email) await d.zugangLoeschen(uid);
    return { ok: true };
  }
  return { ok: false };
}

function praxisRoh(vorher) {
  const aus = {};
  for (const f of Object.keys(PRAXIS_FELDER)) if (f in vorher) aus[f] = s(vorher[f]);
  return aus;
}

export const EINRICHTUNG_AKTIONEN = ["stand", "praxis", "fachgruppe", "mitarbeiter"];

/** Einstieg fuer die Route. `deps` nur fuer Tests. */
/**
 * Wer darf die Einrichtung aufrufen, und wer spricht? Rein, damit testbar.
 *   auth      req.auth ({ kind, isAdmin, superUser, userId })
 *   herkunft  "lokal" | "netz" | "tunnel" (zugang.js)
 *   aktion    die gewuenschte Aktion
 *   operator  Sprecher am gekoppelten Geraet ({ name, userId }) oder null (nur ohne Anmeldung gebraucht)
 *   nutzer    Plattform-Nutzer zu auth.userId bzw. operator.userId ({ isAdmin, title, firstName, lastName }) oder null
 * Liefert { ok, grund?, userId, sprecherName }.
 *
 * Clara V8 (Sprache) laeuft auf diesem Rechner ohne Anmeldung: sie darf nur lokal herein, und dann gilt der
 * Sprecher am gekoppelten Geraet. Schreiben darf, wer Praxis-Admin ist; den Stand darf jeder abfragen.
 * Ein aelteres Geraet ohne verknuepften Nutzer hat ein Admin gekoppelt und darf weiter wie bisher.
 */
export function pruefeAufrufer({ auth, herkunft, aktion, operator = null, nutzer = null }) {
  const a = auth || {};
  const liest = s(aktion) === "stand";
  const nameVon = (n) => (n ? [n.title, n.firstName, n.lastName].map(s).filter(Boolean).join(" ") : "");
  if (a.kind === "user") {
    if (!liest && !a.isAdmin && !a.superUser) return { ok: false, grund: "nur_admin" };
    return { ok: true, userId: s(a.userId), sprecherName: nameVon(nutzer) };
  }
  let ichLokal = false;
  if (a.kind === "service") ichLokal = true;
  else if ((a.kind === "anon" || a.kind === "public") && herkunft === "lokal") ichLokal = true;
  if (!ichLokal) return { ok: false, grund: "anmeldung_noetig" };
  const uid = s(operator?.userId);
  if (uid && !liest && nutzer && nutzer.isAdmin !== true) return { ok: false, grund: "nur_admin" };
  if (uid && !liest && !nutzer) return { ok: false, grund: "nur_admin" };
  return { ok: true, userId: uid, sprecherName: nameVon(nutzer) || kurz(operator?.name, 80) };
}

export async function einrichtung(cid, body, { deps, mitUndo } = {}) {
  const b = body && typeof body === "object" ? body : {};
  const aktion = s(b.aktion);
  if (!EINRICHTUNG_AKTIONEN.includes(aktion)) {
    return { ok: false, status: "fehler", grund: "aktion_unbekannt", sagen: "Das kann ich bei der Einrichtung noch nicht." };
  }
  const d = deps || (await firestoreDeps());
  const undo = mitUndo || (await import("./rueckgaengig.js")).mitUndo;
  if (aktion === "stand") return stand(cid, b, d);
  if (aktion === "fachgruppe") return fachgruppe(cid, b, d);
  if (aktion === "praxis") {
    const r = await praxis(cid, b, d, { mitUndo: undo });
    if (r.status === "ok") await praxisVonMerken(cid, b, d);
    return r;
  }
  return mitarbeiter(cid, b, d, { mitUndo: undo });
}
