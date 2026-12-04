// Praxis-Einrichtung mit Clara (04.12.2026, Michael: "Einrichtung komplett ueber Clara, Sprache und Chat").
//
// Ein Werkzeug, mehrere Aktionen. Clara (Sprache oder Chat) liefert die Felder fertig verstanden vom
// Sprachmodell; hier wird nichts aus Saetzen herausgelesen. Jede Antwort hat `sagen` (sprechfertig) und
// fuer den PC/Flipscreen die nackten Daten.
//
//   stand              Was ist eingerichtet, was fehlt noch? (liest nur)
//   praxis             Praxisdaten (Name, Adresse, Telefon, E-Mail) aendern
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
  };
}

async function hauptStandort(cid, d) {
  const alle = await d.standorte(cid);
  if (!alle.length) return null;
  return [...alle].sort((a, b) => s(a.name).localeCompare(s(b.name), "de"))[0];
}

/** Welche Einrichtungs-Punkte sind offen? Rein, damit testbar. */
export function offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende }) {
  const offen = [];
  const fehlt = ["name", "street", "postalCode", "city", "phoneNumber"].filter((f) => !s(standort?.[f]));
  if (fehlt.length) offen.push({ punkt: "praxis", text: `Praxisdaten: es fehlt ${fehlt.map((f) => PRAXIS_FELDER[f]).join(", ")}` });
  if (!mitarbeiter.length) offen.push({ punkt: "mitarbeiter", text: "Mitarbeiter: noch niemand angelegt" });
  if (!kalender.length) offen.push({ punkt: "kalender", text: "Kalender: noch keiner angelegt" });
  if (!besuchsgruende) offen.push({ punkt: "besuchsgruende", text: "Besuchsgründe: noch keine" });
  const mitZeiten = kalender.filter((k) => Array.isArray(k.availabilitySlots) && k.availabilitySlots.length);
  if (kalender.length && !mitZeiten.length) offen.push({ punkt: "sprechzeiten", text: "Sprechzeiten: noch keine eingetragen" });
  return offen;
}

function standSagen(standort, mitarbeiter, kalender, offen) {
  const teile = [];
  teile.push(standort?.name ? `Die Praxis heißt ${standort.name}.` : "Die Praxis hat noch keinen Namen.");
  teile.push(mitarbeiter.length === 1 ? "Es gibt einen Mitarbeiter" : `Es gibt ${mitarbeiter.length} Mitarbeiter`);
  teile[teile.length - 1] += kalender.length === 1 ? " und einen Kalender." : ` und ${kalender.length} Kalender.`;
  if (!offen.length) teile.push("Die Grundeinrichtung ist vollständig.");
  else teile.push(`Offen ist noch: ${offen.map((o) => o.text.split(":")[0]).join(", ")}.`);
  return teile.join(" ");
}

async function stand(cid, d) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort. Den legt Pickadoc beim Vertragsabschluss an; bitte melden Sie sich beim Support." };
  const [mitarbeiter, kalender, besuchsgruende] = await Promise.all([
    d.mitarbeiter(cid), d.kalender(cid, standort.id), d.besuchsgruende(cid, standort.id),
  ]);
  const offen = offenePunkte({ standort, mitarbeiter, kalender, besuchsgruende });
  return {
    ok: true,
    status: "ok",
    praxis: Object.fromEntries(Object.keys(PRAXIS_FELDER).map((f) => [f, s(standort[f])])),
    mitarbeiter: mitarbeiter.map((u) => ({
      name: personName({ titel: u.title, vorname: u.firstName, nachname: u.lastName }) || s(u.email),
      rolle: ROLLEN[u.role] || s(u.role),
      kalender: Array.isArray(u.calendarIds) && u.calendarIds.length > 0,
    })),
    kalender: kalender.map((k) => ({ name: s(k.name), sprechzeiten: Array.isArray(k.availabilitySlots) && k.availabilitySlots.length > 0 })),
    offen,
    sagen: standSagen(standort, mitarbeiter, kalender, offen),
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

export const EINRICHTUNG_AKTIONEN = ["stand", "praxis", "mitarbeiter"];

/** Einstieg fuer die Route. `deps` nur fuer Tests. */
export async function einrichtung(cid, body, { deps, mitUndo } = {}) {
  const b = body && typeof body === "object" ? body : {};
  const aktion = s(b.aktion);
  if (!EINRICHTUNG_AKTIONEN.includes(aktion)) {
    return { ok: false, status: "fehler", grund: "aktion_unbekannt", sagen: "Das kann ich bei der Einrichtung noch nicht." };
  }
  const d = deps || (await firestoreDeps());
  const undo = mitUndo || (await import("./rueckgaengig.js")).mitUndo;
  if (aktion === "stand") return stand(cid, d);
  if (aktion === "praxis") return praxis(cid, b, d, { mitUndo: undo });
  return mitarbeiter(cid, b, d, { mitUndo: undo });
}
