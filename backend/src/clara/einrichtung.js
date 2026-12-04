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
//   sprechzeiten       persoenlich: woechentliche Sprechzeiten im EIGENEN Kalender des Sprechers (ersetzt die bisherigen)
//   zimmer             persoenlich: eigene Behandlungszimmer waehlen (ohne `zimmer`: Liste); neue Zimmer nur als Admin
//   benachrichtigungen SMS/E-Mail an Patienten: Bestaetigung, Erinnerungen, Recall, Folgetermin, Bewertung, Absender
//   besuchsgruende    Besuchsgruende: online buchbar an/aus und Dauer (ohne `aenderungen`: Liste)
//   foto, unterschrift persoenlich: oeffnet auf dem Handy Kamera bzw. Unterschriftfeld; gespeichert wird ueber
//                      /clara/devices/profil (routes/devices.js) fuer den Nutzer, mit dem das Handy gekoppelt ist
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
  // Cloud Functions im Callable-Protokoll aufrufen (wie das Frontend mit httpsCallable).
  const callable = async (name, daten, ms) => {
    const basis = (process.env.PICKADOC_REAL_CF_BASE_URL || "https://europe-west3-docgenda.cloudfunctions.net").replace(/\/+$/, "");
    const r = await fetch(`${basis}/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: daten }), signal: AbortSignal.timeout(ms) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j?.error) throw new Error(s(j?.error?.message) || `HTTP ${r.status}`);
    return j?.result ?? null;
  };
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
    async kalenderAendern(cid, lid, kid, patch) {
      await client(cid).collection("locations").doc(lid).collection("calendars").doc(kid).set(patch, { merge: true });
    },
    async buchbareBesuchsgruende(cid, lid) {
      const snap = await client(cid).collection("locations").doc(lid).collection("visitMotives").get();
      return snap.docs.filter((x) => x.data()?.allowOnlineBooking === true && x.data()?.isDeleted !== true).map((x) => x.id);
    },
    // Sicherung fuer "doch nicht": der alte Stand bleibt bei uns, Clara haelt nur die zufaellige Kennung.
    async sicherungAnlegen(cid, daten) {
      const ref = client(cid).collection("mas_einrichtung_zurueck").doc();
      await ref.set({ ...daten, amMs: Date.now() });
      return ref.id;
    },
    async sicherungLesen(cid, id) {
      const doc = await client(cid).collection("mas_einrichtung_zurueck").doc(id).get();
      return doc.exists ? doc.data() : null;
    },
    async sicherungLoeschen(cid, id) { await client(cid).collection("mas_einrichtung_zurueck").doc(id).delete(); },
    // Behandlungszimmer: clients/{cid}/locations/{lid}/rooms (wie roomsService im Frontend), Zuordnung users.roomIds.
    async zimmer(cid, lid) {
      const snap = await client(cid).collection("locations").doc(lid).collection("rooms").get();
      return snap.docs.map((x) => ({ id: x.id, name: s(x.data()?.name), cardinality: Number(x.data()?.cardinality) || 0 }));
    },
    async zimmerAnlegen(cid, lid, { name, cardinality }) {
      const ref = client(cid).collection("locations").doc(lid).collection("rooms").doc();
      await ref.set({ id: ref.id, name, cardinality });
      return ref.id;
    },
    async zimmerLoeschen(cid, lid, rid) { await client(cid).collection("locations").doc(lid).collection("rooms").doc(rid).delete(); },
    async besuchsgruendeListe(cid, lid) {
      const snap = await client(cid).collection("locations").doc(lid).collection("visitMotives").get();
      return snap.docs.filter((x) => x.id !== "selfCheckinEmergencyVisitMotive" && x.data()?.isDeleted !== true).map((x) => ({
        id: x.id, name: s(x.data()?.name), duration: Number(x.data()?.duration) || 15,
        allowOnlineBooking: x.data()?.allowOnlineBooking === true, cardinality: Number(x.data()?.cardinality) || 0,
      }));
    },
    async besuchsgrundAendern(cid, lid, id, patch) {
      await client(cid).collection("locations").doc(lid).collection("visitMotives").doc(id).set(patch, { merge: true });
    },
    // Zusatzmodule nur lesen (Pfade wie im Frontend): SignR-Dokumente, ClonR-Avatare, Telefon-Agenten, Self-Check-in.
    async module(cid, lid) {
      const zaehle = (q) => q.get().then((x) => x.size).catch(() => null);
      const loc = client(cid).collection("locations").doc(lid);
      const [dokumente, avatare, terminals, agenten] = await Promise.all([
        zaehle(loc.collection("pdocuments")),
        zaehle(client(cid).collection("clonRAvatars").where("isDeleted", "==", false)),
        zaehle(loc.collection("selfCheckInTerminals")),
        db.collection("agents").where("clientId", "==", cid).get()
          .then((x) => x.docs.filter((a) => a.data()?.enabled !== false).length).catch(() => null),
      ]);
      return { dokumente, avatare, terminals, agenten };
    },
    // ClonR je Behandler (wie clonRAvatarsService/clonRVoicesService im Frontend): Avatare und Stimmen der Praxis,
    // fertige Videos stehen an den Besuchsgruenden (landingPage.videoGroups je Kalender).
    async clonrStand(cid, lid) {
      const [av, st, vm] = await Promise.all([
        client(cid).collection("clonRAvatars").where("isDeleted", "==", false).get(),
        client(cid).collection("clonRVoices").get(),
        client(cid).collection("locations").doc(lid).collection("visitMotives").get(),
      ]);
      return {
        avatare: av.docs.map((x) => ({ id: x.id, ...x.data() })),
        stimmen: st.docs.map((x) => ({ id: x.id, ...x.data() })).filter((x) => x.isDeleted !== true),
        besuchsgruende: vm.docs.filter((x) => x.id !== "selfCheckinEmergencyVisitMotive" && x.data()?.isDeleted !== true)
          .map((x) => ({ id: x.id, name: s(x.data()?.name), online: x.data()?.allowOnlineBooking === true, videoGroups: x.data()?.landingPage?.videoGroups || [] })),
      };
    },
    // Avatar-Foto wie onboarderGuide/clonRStudio: Storage clients/{cid}/clonRAvatars/{id}.jpg, Avatar sourceType "photo".
    async clonrAvatarSpeichern(cid, { avatarId, uid, kalender, name, puffer }) {
      const { randomUUID } = await import("node:crypto");
      const id = avatarId || randomUUID();
      const bucket = admin.storage().bucket();
      const pfad = `clients/${cid}/clonRAvatars/${id}.jpg`;
      const token = randomUUID();
      await bucket.file(pfad).save(puffer, { contentType: "image/jpeg", resumable: false, metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
      const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(pfad)}?alt=media&token=${token}`;
      const ref = client(cid).collection("clonRAvatars").doc(id);
      const da = (await ref.get()).exists;
      await ref.set({
        id, userId: uid, name, sourceType: "photo", originalPhotoUrl: url, editedPhotoUrl: "", imageFileExtension: "jpg",
        calendarId: kalender, status: "completed", errorReason: "",
        ...(da ? {} : { videoUrl: "", videoFileExtension: "", thumbnailUrl: "", editPrompt: "", createdAt: new Date(), createdBy: uid,
          isDeleted: false, deletedAt: null, deletedBy: "", isSystem: false }),
      }, { merge: true });
      return { id, url };
    },
    // Stimmklon wie clonRVoiceCreateCtrl: Probe nach clients/{cid}/clonRVoices/{id}.wav, Stimme "completed" mit
    // customVoiceId "qwen:<id>". Qwen klont erst beim Erzeugen eines Videos aus dieser Probe (textToSpeechService).
    async clonrStimmeSpeichern(cid, { voiceId, uid, name, puffer }) {
      const { randomUUID } = await import("node:crypto");
      const id = voiceId || randomUUID();
      const bucket = admin.storage().bucket();
      const pfad = `clients/${cid}/clonRVoices/${id}.wav`;
      const token = randomUUID();
      await bucket.file(pfad).save(puffer, { contentType: "audio/wav", resumable: false, metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
      const url = `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(pfad)}?alt=media&token=${token}`;
      const ref = client(cid).collection("clonRVoices").doc(id);
      const da = (await ref.get()).exists;
      await ref.set({
        id, customVoiceId: `qwen:${id}`, userId: uid, name, audioUrl: url, audioFileExtension: "wav", status: "completed", errorReason: "",
        ...(da ? {} : { createdAt: new Date(), createdBy: uid, isDeleted: false, deletedAt: null, deletedBy: "", isSystem: false, audioFx: null, previewAudioUrl: "" }),
      }, { merge: true });
      return { id, url };
    },
    // Sprechskripte aus dem Fachgruppen-Paket (seedClonRScriptsFromCatalog): je Besuchsgrund eins.
    async clonrSkripte(cid) {
      const snap = await client(cid).collection("clonRScripts").get();
      return snap.docs.map((x) => {
        const v = x.data() || {};
        const tr = Array.isArray(v.translations) ? v.translations : [];
        const de = tr.find((x2) => x2?.language === "de");
        return { id: x.id, motiv: s(v.linkedVisitMotiveBlueprintId), text: s(de?.text), sekunden: Number(de?.audioLength) || 0,
          sprachen: tr.filter((x2) => s(x2?.text)).map((x2) => s(x2.language)) };
      }).filter((x) => x.motiv && x.text && x.text.length > 0);
    },
    // Video wie das ClonR-Studio ueber die Cloud Function generateBehandlerVideo (Callable-Protokoll).
    async clonrVideoStarten(daten) { return callable("generateBehandlerVideo", daten, 560000); },
    // Uebersetzung wie das Studio: Callable "translate" mit DeepL.
    async clonrUebersetzen(text, lang) { return s(await callable("translate", { text, targetLanguage: lang, engine: "deepl" }, 60000)); },
    async clonrSkriptSprache(cid, sid, lang, text) {
      const ref = client(cid).collection("clonRScripts").doc(sid);
      await db.runTransaction(async (tx) => {
        const doc = await tx.get(ref);
        const tr = Array.isArray(doc.data()?.translations) ? doc.data().translations.filter((x) => x?.language !== lang) : [];
        tr.push({ language: lang, text, audioId: "", audioUrl: "", audioLength: 0, audioTextHash: 0, status: "" });
        tx.set(ref, { translations: tr }, { merge: true });
      });
    },
    async clonrVideosVon(cid, avatarId) {
      const snap = await client(cid).collection("clonRVideos").where("avatarId", "==", avatarId).get();
      return snap.docs.map((x) => ({ id: x.id, scriptId: s(x.data()?.scriptId), language: s(x.data()?.language), status: s(x.data()?.status) }));
    },
    // Credits wie creditsService/creditPolicy: 500 Frei-Credits je Monat (settings/global), Verbrauch = fertige Videos
    // des Monats, Superuser-Gutschriften (creditGrants) nur fuer diesen Monat.
    async creditsStand(cid) {
      const jetzt = new Date();
      const t = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit" }).format(jetzt).slice(0, 7);
      const [jahr, monat] = t.split("-").map(Number);
      const start = new Date(Date.UTC(jahr, monat - 1, 1) - 2 * 3600000), ende = new Date(Date.UTC(jahr, monat, 1));
      const [gs, vids, grants] = await Promise.all([
        db.collection("settings").doc("global").get(),
        client(cid).collection("clonRVideos").where("createdAt", ">=", start).where("createdAt", "<", ende).get(),
        client(cid).collection("creditGrants").where("month", "==", t).get(),
      ]);
      const g = gs.data() || {};
      const frei = (Number(g.monthlyFreeCredits) > 0 ? Number(g.monthlyFreeCredits) : 500) + grants.docs.reduce((n, x) => n + (Number(x.data()?.credits) || 0), 0);
      const verbraucht = vids.docs.filter((x) => x.data()?.status === "finished").reduce((n, x) => n + Math.max(0, Number(x.data()?.credits) || 0), 0);
      return { freiUebrig: Math.max(0, frei - verbraucht), verbraucht, euroJeCredit: Number(g.creditToEuroFactor) > 0 ? Number(g.creditToEuroFactor) : 0.1,
        jeVierSek: Number(g.clonRVideoCreditsPerFourSeconds) > 0 ? Number(g.clonRVideoCreditsPerFourSeconds) : 5 };
    },
    async nutzerAendern(cid, uid, patch) { await client(cid).collection("users").doc(uid).set(patch, { merge: true }); },
    // Profilfoto wie das Frontend (usersService.updateUserAvatar): Storage clients/{cid}/users/{uid}.jpg,
    // Download-URL mit Token, dazu avatarUrl am Nutzer und an seinen Kalendern.
    async fotoHochladen(cid, uid, puffer) {
      const { randomUUID } = await import("node:crypto");
      const bucket = admin.storage().bucket();
      const pfad = `clients/${cid}/users/${uid}.jpg`;
      const token = randomUUID();
      await bucket.file(pfad).save(puffer, { contentType: "image/jpeg", resumable: false, metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
      return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(pfad)}?alt=media&token=${token}`;
    },
    async kalenderBildSetzen(cid, uid, url) {
      const orte = await client(cid).collection("locations").get();
      for (const ort of orte.docs) {
        const snap = await ort.ref.collection("calendars").where("userId", "==", uid).get();
        for (const k of snap.docs) await k.ref.set({ avatarUrl: url }, { merge: true });
      }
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
 *   persoenlich: eigener Kalender, eigene Sprechzeiten, bei Behandlern Foto und Unterschrift (nur mit bekanntem Sprecher)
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
    if (s(ich.role) === "doctor") {
      if (!s(ich.avatarUrl)) persoenlich.push({ ebene: "persoenlich", punkt: "foto", text: "Ihr Foto: noch keines" });
      if (!s(ich.signature)) persoenlich.push({ ebene: "persoenlich", punkt: "unterschrift", text: "Ihre Unterschrift: noch keine" });
    }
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

/** Wochenstunden aus den Sprechzeit-Slots eines Kalenders (fuer das Cockpit). */
function wochenMinuten(slots) {
  let m = 0;
  for (const x of Array.isArray(slots) ? slots : []) {
    const a = (Number(x?.startTime?.hour) || 0) * 60 + (Number(x?.startTime?.minute) || 0);
    const z = (Number(x?.endTime?.hour) || 0) * 60 + (Number(x?.endTime?.minute) || 0);
    if (z > a) m += z - a;
  }
  return m;
}

/**
 * Einrichtungs-Cockpit fuer den Flipscreen (Michael 04.12.2026: "die Einstellungen Punkt fuer Punkt, 10 mal cooler
 * per Sprache und Flipscreen"). Gruppen in der Reihenfolge des Pickadoc-Menues; jeder Punkt hat `sagen`: den Satz,
 * den das Handy beim Antippen an Clara schickt. Rein, damit testbar.
 */
export function einrichtungsKarte({ standort, mitarbeiter, kalender, besuchsgruende, buchbar = 0, zimmer = [], fachgruppe = "", ich = null, module = null, clonr = null }) {
  const fehlt = ["name", "street", "postalCode", "city", "phoneNumber"].filter((f) => !s(standort?.[f]));
  const zahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const gruppen = [
    { titel: "Meine Praxis", punkte: [
      { punkt: "praxis", titel: "Praxisdaten", erledigt: !fehlt.length,
        wert: fehlt.length ? `fehlt: ${fehlt.map((f) => PRAXIS_FELDER[f]).join(", ")}` : s(standort?.name),
        sagen: "Ich möchte die Praxisdaten einrichten." },
      { punkt: "mitarbeiter", titel: "Team", erledigt: mitarbeiter.length > 1,
        wert: zahl(mitarbeiter.length, "Person", "Personen"), sagen: "Ich möchte Mitarbeiter anlegen." },
      { punkt: "zimmer_praxis", titel: "Zimmer", erledigt: zimmer.length > 0,
        wert: zimmer.length ? zahl(zimmer.length, "Zimmer", "Zimmer") : "noch keine", sagen: "Welche Zimmer hat die Praxis?" },
    ] },
    { titel: "CalendR", punkte: [
      { punkt: "fachgruppe", titel: "Fachgruppe", erledigt: besuchsgruende > 0,
        wert: FACHGRUPPEN[s(fachgruppe)] || (besuchsgruende > 0 ? "Besuchsgründe vorhanden" : "noch nicht gewählt"),
        sagen: "Ich möchte die Fachgruppe einspielen." },
      { punkt: "buchung", titel: "Online-Buchung", erledigt: buchbar > 0,
        wert: buchbar ? `${zahl(buchbar, "Besuchsgrund", "Besuchsgründe")} online` : "nichts online buchbar",
        sagen: "Welche Besuchsgründe sind online buchbar?" },
    ] },
    { titel: "Benachrichtigungen", punkte: [
      (() => {
        const ns = benachrichtigungenStand(standort?.notificationsSettings);
        const an = [ns.confirmationSmsEnabled && "Bestätigung", ns.firstReminderEnabled && `Erinnerung ${ns.firstReminderHoursBefore} h`, ns.recallSmsEnabled && "Recall"].filter(Boolean);
        return { punkt: "benachrichtigungen", titel: "SMS an Patienten", erledigt: !!(standort?.notificationsSettings && typeof standort.notificationsSettings === "object"),
          wert: an.length ? an.join(", ") : "alles aus", sagen: "Welche SMS bekommen unsere Patienten?" };
      })(),
    ] },
  ];
  if (ich) {
    const meine = kalender.filter((k) => s(k.userId) === s(ich.id) || (Array.isArray(ich.calendarIds) && ich.calendarIds.includes(k.id)));
    const min = meine.reduce((m, k) => m + wochenMinuten(k.availabilitySlots), 0);
    const meineZimmer = zimmer.filter((z) => Array.isArray(ich.roomIds) && ich.roomIds.includes(z.id));
    const punkte = [
      { punkt: "kalender", titel: "Kalender", erledigt: meine.length > 0, wert: meine.length ? s(meine[0].name) || "vorhanden" : "noch keiner",
        sagen: "Ich brauche einen eigenen Kalender." },
      { punkt: "sprechzeiten", titel: "Sprechzeiten", erledigt: min > 0,
        wert: min ? `${Math.round(min / 6) / 10} h pro Woche`.replace(".", ",") : "noch keine", sagen: "Ich möchte meine Sprechzeiten einstellen." },
      { punkt: "zimmer", titel: "Meine Zimmer", erledigt: meineZimmer.length > 0,
        wert: meineZimmer.length ? meineZimmer.map((z) => z.name).join(", ") : "keine zugeordnet", sagen: "Ich möchte meine Zimmer festlegen." },
    ];
    if (s(ich.role) === "doctor") {
      punkte.push({ punkt: "foto", titel: "Foto", erledigt: !!s(ich.avatarUrl), wert: s(ich.avatarUrl) ? "hinterlegt" : "noch keines", sagen: "Nimm mein Foto auf." });
      if (clonr) punkte.push({ punkt: "clonr", titel: "ClonR", erledigt: !!clonr.avatar && clonr.stimmeFertig && clonr.videos > 0,
        wert: [clonr.avatar ? "Foto ✓" : "Foto fehlt", clonr.stimmeFertig ? "Stimme ✓" : "Stimme fehlt", `${clonr.videos} ${clonr.videos === 1 ? "Video" : "Videos"}`].join(" · "),
        sagen: "Ich möchte meinen ClonR einrichten." });
      punkte.push({ punkt: "unterschrift", titel: "Unterschrift", erledigt: !!s(ich.signature), wert: s(ich.signature) ? "hinterlegt" : "noch keine", sagen: "Ich möchte meine Unterschrift hinterlegen." });
    }
    gruppen.push({ titel: "Für Sie", punkte });
  }
  const zusatz = modulPunkte(module);
  if (zusatz.length) gruppen.push({ titel: "Zusatzmodule", optional: true, punkte: zusatz });
  const alle = gruppen.filter((g) => !g.optional).flatMap((g) => g.punkte);
  const erledigt = alle.filter((p) => p.erledigt).length;
  const naechster = alle.find((p) => !p.erledigt);
  return {
    kind: "einrichtung", tag: "Einrichtung", title: s(standort?.name) || "Ihre Praxis",
    gruppen, erledigt, gesamt: alle.length, naechster: naechster ? naechster.punkt : "",
    footer: "Punkt antippen oder Clara sagen, womit es weitergeht",
  };
}

// Zusatzmodule (nur Stand, eingerichtet wird am PC): zaehlen nicht in den Fortschritt, weil nicht jede Praxis sie hat.
export const MODULE = {
  dokumente: { titel: "SignR-Dokumente", feld: "dokumente", eins: "Dokument", viele: "Dokumente", ort: "in den Einstellungen unter Dokumente" },
  clonr: { titel: "ClonR", feld: "avatare", eins: "Avatar", viele: "Avatare", ort: "im Menü unter ClonR" },
  telefon: { titel: "Telefon-Agenten", feld: "agenten", eins: "Agent aktiv", viele: "Agenten aktiv", ort: "in den Einstellungen unter Telefon-Agenten" },
  selfcheckin: { titel: "Self-Check-in", feld: "terminals", eins: "Terminal", viele: "Terminals", ort: "in den Einstellungen unter Self-Check-in" },
};

export function modulPunkte(module) {
  if (!module) return [];
  return Object.entries(MODULE).filter(([, m]) => typeof module[m.feld] === "number").map(([punkt, m]) => {
    const n = module[m.feld];
    return { punkt: `modul_${punkt}`, titel: m.titel, erledigt: n > 0, wert: n ? `${n} ${n === 1 ? m.eins : m.viele}` : "nicht eingerichtet",
      sagen: `Wie steht es um ${m.titel}?` };
  });
}

/** Lesend: Stand eines Zusatzmoduls und wo es am PC eingerichtet wird. */
async function modul(cid, body, d) {
  const key = s(body.modul).toLowerCase().replace(/^modul_/, "").replace(/[^a-z]/g, "");
  const m = MODULE[key];
  if (!m) return { ok: false, status: "rueckfrage", grund: "modul_unbekannt", module: Object.keys(MODULE), sagen: `Welches Modul meinen Sie: ${Object.values(MODULE).map((x) => x.titel).join(", ")}?` };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const stand = d.module ? await d.module(cid, standort.id).catch(() => null) : null;
  const n = stand?.[m.feld];
  if (typeof n !== "number") return { ok: true, status: "ok", modul: key, sagen: `${m.titel} kann ich gerade nicht nachsehen. Eingerichtet wird es am PC ${m.ort}.` };
  return {
    ok: true, status: "ok", modul: key, anzahl: n,
    sagen: n ? `${m.titel}: ${n} ${n === 1 ? m.eins : m.viele}. Ändern können Sie das am PC ${m.ort}.`
      : `${m.titel} ist noch nicht eingerichtet. Das geht am PC ${m.ort}; Ihr Pickadoc-Team hilft gern dabei.`,
  };
}

async function stand(cid, body, d) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort. Den legt Pickadoc beim Vertragsabschluss an; bitte melden Sie sich beim Support." };
  const [mitarbeiter, kalender, besuchsgruende, liste, buchbar, zimmer, module, clonrDaten] = await Promise.all([
    d.mitarbeiter(cid), d.kalender(cid, standort.id), d.besuchsgruende(cid, standort.id), d.einrichtungLesen(cid),
    d.buchbareBesuchsgruende ? d.buchbareBesuchsgruende(cid, standort.id).catch(() => []) : [],
    d.zimmer ? d.zimmer(cid, standort.id).catch(() => []) : [],
    d.module ? d.module(cid, standort.id).catch(() => null) : null,
    d.clonrStand ? d.clonrStand(cid, standort.id).catch(() => null) : null,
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
    card: einrichtungsKarte({ standort, mitarbeiter, kalender, besuchsgruende, buchbar: buchbar.length, zimmer, fachgruppe: liste?.fachgruppe, ich, module,
      clonr: ich && clonrDaten ? clonrMeinStand({ ich, kalender, stand: clonrDaten }) : null }),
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

/**
 * Auswahl-Karte zum Antippen. Einfach: ein Tipp schickt `satz` mit {wahl}. Mehrfach: Kacheln umschalten,
 * "Fertig" schickt `satz` mit {liste}. Rein, damit testbar.
 */
export function auswahlKarte({ title, heading = "", optionen, satz, mehrfach = false, tag = "Einrichtung", footer = "" }) {
  return {
    kind: "auswahl", tag, title, heading, mehrfach: !!mehrfach, satz,
    optionen: optionen.map((o) => ({ text: s(o.text), ...(o.unter ? { unter: s(o.unter) } : {}), ...(o.gewaehlt ? { gewaehlt: true } : {}), ...(o.neu ? { neu: true } : {}) })),
    footer: footer || (mehrfach ? "Antippen zum Wählen, dann Fertig · oder Clara sagen" : "Antippen oder Clara sagen"),
  };
}

async function praxis(cid, body, d, { mitUndo }) {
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

async function mitarbeiter(cid, body, d, { mitUndo }) {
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

// ── Sprechzeiten (persoenliche Ebene) ────────────────────────────────────────
// Format wie docgendaweb shared/src/models/availabilitySlot.ts und functions/src/services/availabilitySlotsSetup.ts:
// woechentlich wiederkehrend, Startdatum = erster passender Wochentag im Januar 2026.

const WOCHENTAGE = [
  { key: "montag", label: "Montag", js: 1, start: "2026-01-05", oh: "monday" },
  { key: "dienstag", label: "Dienstag", js: 2, start: "2026-01-06", oh: "tuesday" },
  { key: "mittwoch", label: "Mittwoch", js: 3, start: "2026-01-07", oh: "wednesday" },
  { key: "donnerstag", label: "Donnerstag", js: 4, start: "2026-01-08", oh: "thursday" },
  { key: "freitag", label: "Freitag", js: 5, start: "2026-01-09", oh: "friday" },
  { key: "samstag", label: "Samstag", js: 6, start: "2026-01-10", oh: "saturday" },
  { key: "sonntag", label: "Sonntag", js: 0, start: "2026-01-11", oh: "sunday" },
];
export const SPRECHZEIT_TAGE = WOCHENTAGE.map((w) => w.key);

/** "08:30" -> { hour: 8, minute: 30 }; nur das feste Format, das das Sprachmodell liefert. */
function uhrzeit(x) {
  // Das Sprachmodell liefert die Uhrzeit fertig als "HH:MM"; hier wird nur die Form geprueft, nichts verstanden.
  const teile = s(x).split(":");
  if (teile.length !== 2 || !teile[0] || teile[1].length !== 2) return null;
  const hour = Number(teile[0]), minute = Number(teile[1]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || minute < 0) return null;
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) return null;
  return { hour, minute };
}
const minuten = (t) => t.hour * 60 + t.minute;
function uhrSagen(t) { return t.minute ? `${t.hour}:${String(t.minute).padStart(2, "0")}` : `${t.hour}`; }

/** Eintraege [{ tage | tag, von, bis }] auf einzelne Tage verteilen und die Form pruefen. */
function tagesBloecke(liste, fehlt) {
  const aus = [];
  for (const z of liste) {
    if (!z || typeof z !== "object") continue;
    const tage = [...new Set((Array.isArray(z.tage) ? z.tage : [z.tag]).map((x) => s(x).toLowerCase()).filter(Boolean))];
    const von = uhrzeit(z.von), bis = uhrzeit(z.bis);
    const unbekannt = tage.filter((x) => !SPRECHZEIT_TAGE.includes(x));
    if (!tage.length || unbekannt.length) { fehlt.push("die Wochentage"); continue; }
    if (!von || !bis) { fehlt.push("die Uhrzeiten von und bis"); continue; }
    if (minuten(bis) <= minuten(von)) { fehlt.push(`eine Endzeit nach ${uhrSagen(von)} Uhr`); continue; }
    for (const tag of tage) aus.push({ tag, von, bis });
  }
  return aus;
}
const ausMinuten = (m) => ({ hour: Math.floor(m / 60), minute: m % 60 });

/**
 * Eingabe vom Sprachmodell, fertig verstanden:
 *   zeiten = [{ tage: ["montag", ...], von: "08:00", bis: "18:00" }, ...]   Sprechzeiten
 *   pausen = [{ tage: [...], von: "12:00", bis: "13:00" }, ...]               werden aus den Sprechzeiten herausgeschnitten
 * Liefert { bloecke: [{ tag, von, bis }] nach Wochentag und Uhrzeit sortiert, fehlt, konflikte: [Wochentage],
 * pauseDaneben: [Wochentage, an denen die Pause keine Sprechzeit trifft] }. Rein, damit testbar.
 */
export function sprechzeitenEingabe(zeiten, pausen = []) {
  const liste = Array.isArray(zeiten) ? zeiten.slice(0, 40) : [];
  const fehlt = [];
  const konflikte = [];
  const pauseDaneben = [];
  let bloecke = tagesBloecke(liste, fehlt);
  if (!liste.length) fehlt.push("die Sprechzeiten (Wochentage mit Uhrzeit von und bis)");
  const rang = (tag) => SPRECHZEIT_TAGE.indexOf(tag);
  const sortieren = (l) => l.sort((a, b) => rang(a.tag) - rang(b.tag) || minuten(a.von) - minuten(b.von));
  sortieren(bloecke);
  for (let i = 1; i < bloecke.length; i++) {
    const a = bloecke[i - 1], b = bloecke[i];
    if (a.tag === b.tag && minuten(b.von) < minuten(a.bis)) konflikte.push(WOCHENTAGE[rang(a.tag)].label);
  }
  // Pausen herausschneiden: aus 8-18 mit Pause 12-13 werden 8-12 und 13-18.
  for (const p of tagesBloecke(Array.isArray(pausen) ? pausen.slice(0, 40) : [], fehlt)) {
    const pa = minuten(p.von), pz = minuten(p.bis);
    let getroffen = false;
    bloecke = bloecke.flatMap((b) => {
      const a = minuten(b.von), z = minuten(b.bis);
      if (b.tag !== p.tag || pz <= a || pa >= z) return [b];
      getroffen = true;
      const teile = [];
      if (pa > a) teile.push({ tag: b.tag, von: b.von, bis: ausMinuten(pa) });
      if (pz < z) teile.push({ tag: b.tag, von: ausMinuten(pz), bis: b.bis });
      return teile;
    });
    if (!getroffen) pauseDaneben.push(WOCHENTAGE[rang(p.tag)].label);
  }
  sortieren(bloecke);
  return { bloecke, fehlt: [...new Set(fehlt)], konflikte: [...new Set(konflikte)], pauseDaneben: [...new Set(pauseDaneben)] };
}

/** "Montag bis Freitag 8 bis 12 und 14 bis 18 Uhr, Samstag 9 bis 12 Uhr". Rein, damit testbar. */
export function sprechzeitenSagen(bloecke) {
  const proTag = new Map();
  for (const b of bloecke) {
    const teil = `${uhrSagen(b.von)} bis ${uhrSagen(b.bis)}`;
    proTag.set(b.tag, [...(proTag.get(b.tag) || []), teil]);
  }
  const gruppen = [];
  for (const w of WOCHENTAGE) {
    if (!proTag.has(w.key)) continue;
    const text = `${proTag.get(w.key).join(" und ")} Uhr`;
    const letzte = gruppen[gruppen.length - 1];
    const folgt = letzte && letzte.text === text && WOCHENTAGE.indexOf(letzte.bis) === WOCHENTAGE.indexOf(w) - 1;
    if (folgt) letzte.bis = w;
    else gruppen.push({ von: w, bis: w, text });
  }
  return gruppen.map((g) => {
    const tage = g.von === g.bis ? g.von.label : WOCHENTAGE.indexOf(g.bis) - WOCHENTAGE.indexOf(g.von) === 1 ? `${g.von.label} und ${g.bis.label}` : `${g.von.label} bis ${g.bis.label}`;
    return `${tage} ${g.text}`;
  }).join(", ");
}

/** Bloecke -> availabilitySlots (toJSON-Form). Rein, damit testbar. */
/** Rosa wie die erste Vorschlagsfarbe im Sprechzeiten-Dialog der Plattform (#e91e63, zu 85 % aufgehellt). */
export const SPRECHZEIT_ROSA = "#fcdde8";

/** Farbe der neuen Sprechzeiten: die bisherige des Kalenders, sonst Rosa (Wiedererkennung Kalender = Karte). */
export function sprechzeitFarbe(slots) {
  const alt = (Array.isArray(slots) ? slots : []).map((x) => s(x?.color)).find((c) => /^#[0-9a-fA-F]{6}$/.test(c) && c.toLowerCase() !== "#ffffff");
  return alt || SPRECHZEIT_ROSA;
}

export function sprechzeitenSlots(bloecke, { cid, kid, userId, buchbar, farbe = SPRECHZEIT_ROSA, jetzt = new Date() }) {
  const zaehler = {};
  const stempel = jetzt.getTime().toString(36);
  return bloecke.map((b) => {
    const w = WOCHENTAGE.find((x) => x.key === b.tag);
    const i = (zaehler[b.tag] = (zaehler[b.tag] ?? -1) + 1);
    return {
      id: `clara-${w.js}-${i}-${stempel}`,
      calendarId: kid,
      clientId: cid,
      title: "Sprechzeit",
      color: farbe,
      startDate: w.start,
      startTime: { hour: b.von.hour, minute: b.von.minute },
      endTime: { hour: b.bis.hour, minute: b.bis.minute },
      isRepeating: true,
      recurrenceIntervalWeeks: 1,
      representationId: "",
      maxPrivateSelfPayerSlots: -1,
      maxPublicInsuranceSlots: -1,
      allowedVisitMotives: buchbar.map((id) => ({ visitMotiveId: id, patientTypes: ["all"] })),
      createdAt: jetzt.toJSON(),
      createdByUserId: s(userId),
      updatedAt: jetzt.toJSON(),
      updatedByUserId: s(userId),
    };
  });
}

/**
 * Arbeitszeiten (openingHours) aus den Sprechzeiten, damit der Kalender nicht ausgegraut ist: je Tag vom ersten
 * Beginn bis zum letzten Ende, bei genau zwei Bloecken die Luecke als Pause. Rein, damit testbar.
 */
export function arbeitszeitenAus(bloecke) {
  const t = (x) => ({ hour: x.hour, minute: x.minute });
  const oh = { enabled: true };
  for (const w of WOCHENTAGE) {
    const tag = bloecke.filter((b) => b.tag === w.key);
    if (!tag.length) {
      oh[w.oh] = { hasOpen: false, hasPause: false, open: { start: { hour: 8, minute: 0 }, end: { hour: 18, minute: 0 } }, pause: { start: { hour: 12, minute: 0 }, end: { hour: 13, minute: 0 } } };
      continue;
    }
    const zwei = tag.length === 2;
    oh[w.oh] = {
      hasOpen: true,
      hasPause: zwei,
      open: { start: t(tag[0].von), end: t(tag[tag.length - 1].bis) },
      pause: zwei ? { start: t(tag[0].bis), end: t(tag[1].von) } : { start: { hour: 12, minute: 0 }, end: { hour: 13, minute: 0 } },
    };
  }
  return oh;
}

const hhmm = (x) => `${String(x.hour).padStart(2, "0")}:${String(x.minute).padStart(2, "0")}`;

/**
 * Karte fuer die Kartenseite der Clara-App (Flipscreen): die Woche Montag bis Sonntag wie in den Einstellungen,
 * je Tag die Zeitbloecke als Balken (clara-chat.js zeichnet kind "sprechzeiten"). Rein, damit testbar.
 */
/** Bisherige woechentliche Sprechzeiten eines Kalenders als Text je Wochentag ("08:00-12:00 14:00-18:00"). */
export function bisherigeJeTag(slots) {
  const je = {};
  for (const sl of Array.isArray(slots) ? slots : []) {
    if (!sl?.isRepeating || !sl.startTime || !sl.endTime) continue;
    const d = new Date(`${s(sl.startDate)}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) continue;
    const w = WOCHENTAGE.find((x) => x.js === d.getUTCDay());
    if (!w) continue;
    (je[w.key] = je[w.key] || []).push(`${hhmm(sl.startTime)}-${hhmm(sl.endTime)}`);
  }
  return Object.fromEntries(Object.entries(je).map(([k, v]) => [k, v.sort().join(" ")]));
}

export function sprechzeitenKarte(bloecke, { kalenderName = "", vorschau = false, ersetzt = false, bisher = null, farbe = SPRECHZEIT_ROSA } = {}) {
  return {
    kind: "sprechzeiten",
    tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung · eingetragen",
    title: kalenderName ? `Sprechzeiten ${kalenderName}` : "Ihre Sprechzeiten",
    subtitle: vorschau ? `Bitte prüfen und Clara mit Ja bestätigen${ersetzt ? " (ersetzt die bisherigen)" : ""}` : "Im Kalender eingetragen, online buchbar",
    heading: "Woche",
    // Vorschau: Kanten der Tagesleiste lassen sich ziehen; der neue Stand geht als Satz an Clara zurueck.
    bearbeitbar: !!vorschau,
    farbe,
    // Vorschau: Tage, die sich gegenueber dem Kalender aendern, markiert (die Karte laeuft beim Sprechen mit).
    woche: WOCHENTAGE.map((w) => {
      const eigene = bloecke.filter((b) => b.tag === w.key).map((b) => ({ von: hhmm(b.von), bis: hhmm(b.bis) }));
      // Wie in den Pickadoc-Einstellungen (Arbeitszeiten): je Tag "Geöffnet von-bis" und "Pause von/bis".
      const offen = eigene.length ? { von: eigene[0].von, bis: eigene[eigene.length - 1].bis } : null;
      const pausen = eigene.slice(1).map((b, i) => ({ von: eigene[i].bis, bis: b.von }));
      const tag = { tag: w.label, bloecke: eigene, offen, pausen };
      if (vorschau && bisher) tag.geaendert = eigene.map((b) => `${b.von}-${b.bis}`).sort().join(" ") !== (bisher[w.key] || "");
      return tag;
    }),
    footer: vorschau ? "Noch nichts gespeichert" : "Rückgängig: „doch nicht“ zu Clara sagen",
  };
}

// Letzte Vorschau je Sprecher (nur im Speicher, 15 Minuten): welcher Tag hat sich per Stimme gerade geaendert?
// Den holt die Karte auf dem Handy nach vorne (Michael 04.12.2026: "nach Diktat kommt der Tag nach vorne").
const letzteVorschau = new Map();
const VORSCHAU_MS = 15 * 60 * 1000;

/** Tage (0 = Montag), deren Bloecke sich gegenueber der letzten Vorschau geaendert haben. Rein, damit testbar. */
export function geaenderteTage(vorher, bloecke) {
  if (!vorher) return [];
  const jetzt = jeTagText(bloecke);
  return WOCHENTAGE.map((w, i) => ((vorher[w.key] || "") !== (jetzt[w.key] || "") ? i : -1)).filter((i) => i >= 0);
}
function jeTagText(bloecke) {
  const je = {};
  for (const b of bloecke) (je[b.tag] = je[b.tag] || []).push(`${hhmm(b.von)}-${hhmm(b.bis)}`);
  return Object.fromEntries(Object.entries(je).map(([k, v]) => [k, v.join(" ")]));
}
function vorschauMerken(schluessel, bloecke) {
  const jetzt = Date.now();
  for (const [k, v] of letzteVorschau) if (jetzt - v.amMs > VORSCHAU_MS) letzteVorschau.delete(k);
  const alt = letzteVorschau.get(schluessel);
  letzteVorschau.set(schluessel, { tage: jeTagText(bloecke), amMs: jetzt });
  return alt ? alt.tage : null;
}

function meineKalender(kalender, ich) {
  return kalender.filter((k) => s(k.userId) === s(ich.id) || (Array.isArray(ich.calendarIds) && ich.calendarIds.includes(k.id)));
}

async function sprechzeiten(cid, body, d, { mitUndo }) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. Sprechzeiten trage ich nur im eigenen Kalender ein; bitte das Gerät mit Ihrem Zugang koppeln." };
  const { bloecke, fehlt, konflikte, pauseDaneben } = sprechzeitenEingabe(body.zeiten, body.pausen);
  if (fehlt.length) return { ok: false, status: "rueckfrage", fehlt, sagen: `Dafür brauche ich noch ${fehlt.join(" und ")}.` };
  if (pauseDaneben.length) return { ok: false, status: "rueckfrage", pauseDaneben, sagen: `Am ${pauseDaneben.join(" und am ")} liegt die Pause außerhalb der Sprechzeit. Welche Pause meinen Sie dort?` };
  if (!bloecke.length) return { ok: false, status: "rueckfrage", sagen: "Nach den Pausen bleibt keine Sprechzeit übrig. Welche Zeiten soll ich eintragen?" };
  if (konflikte.length) return { ok: false, status: "rueckfrage", konflikte, sagen: `Am ${konflikte.join(" und am ")} überschneiden sich zwei Zeiten. Bitte sagen Sie mir die Zeiten für ${konflikte.length > 1 ? "diese Tage" : "diesen Tag"} noch einmal.` };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const [mitarbeiter, kalender] = await Promise.all([d.mitarbeiter(cid), d.kalender(cid, standort.id)]);
  const ich = mitarbeiter.find((u) => u.id === uid);
  const meine = ich ? meineKalender(kalender, ich) : [];
  if (!meine.length) return { ok: false, status: "fehler", grund: "kein_eigener_kalender", sagen: "Sie haben noch keinen eigenen Kalender. Den legt ein Praxis-Admin an, dann trage ich Ihre Sprechzeiten ein." };
  const k = meine[0];
  const buchbar = await d.buchbareBesuchsgruende(cid, standort.id);
  if (!buchbar.length) return { ok: false, status: "fehler", grund: "keine_besuchsgruende", sagen: "Die Praxis hat noch keine online buchbaren Besuchsgründe. Zuerst die Fachgruppe einspielen, dann trage ich die Sprechzeiten ein." };

  const text = sprechzeitenSagen(bloecke);
  const ersetzt = hatZeiten(k);
  const arbeitszeitenNeu = !(k.openingHours && k.openingHours.enabled === true);
  const kalenderName = s(k.name);
  const farbe = sprechzeitFarbe(k.availabilitySlots);
  if (!istJa(body.bestaetigt)) {
    // Ein oder zwei Tage per Stimme geaendert: den ersten holt die Karte gross nach vorne.
    const neu = geaenderteTage(vorschauMerken(`${cid}|${uid}`, bloecke), bloecke);
    const card = sprechzeitenKarte(bloecke, { kalenderName, vorschau: true, ersetzt, bisher: bisherigeJeTag(k.availabilitySlots), farbe });
    if (neu.length >= 1 && neu.length <= 2) { card.fokus = neu[0]; card.fokusId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }
    return {
      ok: true, status: "vorschau", bestaetigungNoetig: true, zeiten: bloecke, kalender: kalenderName,
      card,
      sagen: `Ich trage in Ihrem Kalender${kalenderName ? ` ${kalenderName}` : ""} diese Sprechzeiten ein: ${text}.${ersetzt ? " Die bisherigen Sprechzeiten ersetze ich." : ""} Patienten können dann online alle ${buchbar.length} Besuchsgründe buchen. Soll ich?`,
    };
  }
  const sicherung = await d.sicherungAnlegen(cid, {
    art: "sprechzeiten", userId: uid, locationId: standort.id, kalenderId: k.id,
    availabilitySlots: Array.isArray(k.availabilitySlots) ? k.availabilitySlots : [],
    openingHours: arbeitszeitenNeu ? (k.openingHours || null) : null, arbeitszeitenNeu,
  });
  const patch = { availabilitySlots: sprechzeitenSlots(bloecke, { cid, kid: k.id, userId: uid, buchbar, farbe }) };
  if (arbeitszeitenNeu) patch.openingHours = arbeitszeitenAus(bloecke);
  await d.kalenderAendern(cid, standort.id, k.id, patch);
  letzteVorschau.delete(`${cid}|${uid}`);
  return {
    ok: true, status: "ok", zeiten: bloecke, kalender: kalenderName,
    // schliessId: die Karte auf dem Handy schliesst eine offene Tagesansicht genau einmal.
    card: { ...sprechzeitenKarte(bloecke, { kalenderName, farbe }), schliessId: Date.now().toString(36) },
    sagen: `Erledigt. Ihre Sprechzeiten sind ${text}.`,
    ...mitUndo("einrichtung", { id: `sprechzeiten:${sicherung}`, label: "die Sprechzeiten" }),
  };
}

// ── Behandlungszimmer (persoenlich, 04.12.2026) ─────────────────────────────
// Jeder Behandler waehlt seine Zimmer aus der Liste der Praxis. Was es noch nicht gibt, legt nur ein
// Praxis-Admin an. Clara versteht die Sprache und gibt die Namen; hier wird nur genau verglichen.

const zimmerSchluessel = (x) => s(x).toLowerCase().split(" ").filter(Boolean).join(" ");

/** Namen -> { treffer: [zimmer], neu: [namen] }, ohne Doppelte. Rein, damit testbar. */
export function zimmerZuordnen(namen, vorhanden) {
  const treffer = [], neu = [], gesehen = new Set();
  for (const roh of Array.isArray(namen) ? namen : []) {
    const k = zimmerSchluessel(roh);
    if (!k || gesehen.has(k)) continue;
    gesehen.add(k);
    const z = vorhanden.find((x) => zimmerSchluessel(x.name) === k);
    if (z) treffer.push(z); else neu.push(kurz(roh, 60));
  }
  return { treffer, neu };
}

function zimmerKarte(alle, meine, { neu = [], vorschau = false } = {}) {
  const ids = new Set(meine.map((z) => z.id));
  return auswahlKarte({
    tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung", title: "Behandlungszimmer",
    heading: alle.length || neu.length ? "In welchen Zimmern arbeiten Sie?" : "Noch keine Zimmer angelegt. Sagen Sie Clara die Namen.",
    mehrfach: true, satz: "Ich arbeite in diesen Zimmern: {liste}.",
    optionen: [...alle.map((z) => ({ text: z.name, gewaehlt: ids.has(z.id) })), ...neu.map((n) => ({ text: n, gewaehlt: true, neu: true, unter: "wird neu angelegt" }))],
    footer: vorschau ? "Prüfen und Clara mit Ja bestätigen · oder antippen und Fertig" : "",
  });
}

async function zimmer(cid, body, d, { mitUndo }) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. Zimmer ordne ich nur dem eigenen Zugang zu; bitte das Gerät mit Ihrem Zugang koppeln." };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const [mitarbeiter, alle] = await Promise.all([d.mitarbeiter(cid), d.zimmer(cid, standort.id)]);
  const ich = mitarbeiter.find((u) => u.id === uid);
  if (!ich) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich finde Ihren Zugang in dieser Praxis nicht." };
  alle.sort((a, b) => a.cardinality - b.cardinality || a.name.localeCompare(b.name, "de"));
  const bisher = alle.filter((z) => Array.isArray(ich.roomIds) && ich.roomIds.includes(z.id));
  const namenListe = alle.map((z) => z.name).join(", ");

  const gewuenscht = Array.isArray(body.zimmer) ? body.zimmer : [];
  if (!gewuenscht.length) {
    return {
      ok: true, status: "auswahl", zimmer: alle.map((z) => z.name), meine: bisher.map((z) => z.name),
      card: zimmerKarte(alle, bisher),
      sagen: alle.length
        ? `Die Praxis hat diese Zimmer: ${namenListe}.${bisher.length ? ` Ihnen zugeordnet: ${bisher.map((z) => z.name).join(", ")}.` : ""} In welchen arbeiten Sie?`
        : "Die Praxis hat noch keine Behandlungszimmer. Wie heißen Ihre Zimmer?",
    };
  }
  const { treffer, neu } = zimmerZuordnen(gewuenscht, alle);
  if (neu.length && ich.isAdmin !== true) {
    return {
      ok: false, status: "rueckfrage", unbekannt: neu, zimmer: alle.map((z) => z.name),
      sagen: `${neu.join(" und ")} gibt es in der Praxis nicht.${alle.length ? ` Vorhanden sind: ${namenListe}.` : ""} Neue Zimmer legt ein Praxis-Admin an.`,
    };
  }
  const neuText = neu.length ? ` Neu angelegt ${neu.length > 1 ? "werden" : "wird"} ${neu.join(" und ")}.` : "";
  const alleNamen = [...treffer.map((z) => z.name), ...neu];
  if (!istJa(body.bestaetigt)) {
    return {
      ok: true, status: "vorschau", bestaetigungNoetig: true, zimmer: alleNamen,
      card: zimmerKarte(alle, treffer, { neu, vorschau: true }),
      sagen: `Ich ordne Ihnen diese Zimmer zu: ${alleNamen.join(", ")}.${neuText}${bisher.length ? " Die bisherige Zuordnung ersetze ich." : ""} Soll ich?`,
    };
  }
  let n = alle.reduce((m, z) => Math.max(m, z.cardinality), 0);
  const angelegt = [];
  for (const name of neu) angelegt.push({ id: await d.zimmerAnlegen(cid, standort.id, { name, cardinality: ++n }), name });
  const sicherung = await d.sicherungAnlegen(cid, {
    art: "zimmer", userId: uid, locationId: standort.id,
    roomIds: Array.isArray(ich.roomIds) ? ich.roomIds : [], angelegt: angelegt.map((z) => z.id),
  });
  const roomIds = [...treffer.map((z) => z.id), ...angelegt.map((z) => z.id)];
  await d.nutzerAendern(cid, uid, { roomIds });
  return {
    ok: true, status: "ok", zimmer: alleNamen,
    card: zimmerKarte([...alle, ...angelegt], [...treffer, ...angelegt]),
    sagen: `Erledigt. Ihre Zimmer: ${alleNamen.join(", ")}.`,
    ...mitUndo("einrichtung", { id: `zimmer:${sicherung}`, label: "die Zimmer" }),
  };
}

// ── Besuchsgruende (Praxis-Ebene, 04.12.2026) ────────────────────────────────
// Online buchbar an/aus und Dauer. Clara liefert Name und Wunsch; hier wird nur genau verglichen.
// Wird ein Grund online geschaltet, kommt er in die Sprechzeiten, die Clara angelegt hat (Slot-ID "clara-...");
// von Hand gepflegte Sprechzeiten bleiben unberuehrt.

/** Aenderungswuensche pruefen. Rein, damit testbar. Liefert { aenderungen: [{ id, name, online?, dauer? }], unbekannt, fehler }. */
export function besuchsgrundAenderungen(eingabe, liste) {
  const aenderungen = [], unbekannt = [], fehler = [];
  for (const e of Array.isArray(eingabe) ? eingabe.slice(0, 60) : []) {
    const name = kurz(e?.name, 80);
    if (!name) continue;
    const v = liste.find((x) => zimmerSchluessel(x.name) === zimmerSchluessel(name));
    if (!v) { unbekannt.push(name); continue; }
    const a = { id: v.id, name: v.name };
    if (e.online != null && e.online !== "") a.online = istJa(e.online);
    if (e.dauer != null && e.dauer !== "") {
      const d = Number(e.dauer);
      if (!Number.isInteger(d) || d < 5 || d > 480 || d % 5) { fehler.push(`${v.name}: Dauer in 5-Minuten-Schritten zwischen 5 und 480`); continue; }
      a.dauer = d;
    }
    if (a.online === undefined && a.dauer === undefined) continue;
    const bisher = aenderungen.find((x) => x.id === v.id);
    if (bisher) Object.assign(bisher, a); else aenderungen.push(a);
  }
  return { aenderungen, unbekannt, fehler };
}

function besuchsgruendeKarte(liste, aenderungen = [], { vorschau = false } = {}) {
  const je = new Map(aenderungen.map((a) => [a.id, a]));
  const gruende = [...liste].sort((a, b) => a.cardinality - b.cardinality || a.name.localeCompare(b.name, "de")).slice(0, 80).map((v) => {
    const a = je.get(v.id) || {};
    const online = a.online ?? v.allowOnlineBooking;
    const dauer = a.dauer ?? v.duration;
    return { name: v.name, online, dauer, ...(a.online !== undefined && a.online !== v.allowOnlineBooking ? { onlineNeu: true } : {}), ...(a.dauer !== undefined && a.dauer !== v.duration ? { dauerNeu: true, dauerVorher: v.duration } : {}) };
  });
  const an = gruende.filter((g) => g.online).length;
  return {
    kind: "besuchsgruende", tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung", title: "Besuchsgründe",
    heading: `${an} von ${gruende.length} online buchbar`, gruende,
    satzOnline: "Besuchsgrund {name}: online buchbar {wert}.", satzDauer: "Besuchsgrund {name} dauert {wert} Minuten.",
    footer: vorschau ? "Clara mit Ja bestätigen · Schalter und Minuten antippen" : "Nur grob prüfen · Recalls, Folgetermine und Texte am Praxis-PC",
  };
}

async function besuchsgruende(cid, body, d, { mitUndo }) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const liste = await d.besuchsgruendeListe(cid, standort.id);
  if (!liste.length) return { ok: false, status: "fehler", grund: "keine_besuchsgruende", sagen: "Die Praxis hat noch keine Besuchsgründe. Zuerst die Fachgruppe einspielen." };
  const { aenderungen, unbekannt, fehler } = besuchsgrundAenderungen(body.aenderungen, liste);
  if (!aenderungen.length && !unbekannt.length && !fehler.length) {
    const an = liste.filter((v) => v.allowOnlineBooking);
    return {
      ok: true, status: "auswahl", besuchsgruende: liste.map((v) => ({ name: v.name, online: v.allowOnlineBooking, dauer: v.duration })),
      card: besuchsgruendeKarte(liste),
      // Michael 04.12.2026: Besuchsgruende kommen fertig aus dem Fachgruppen-Paket; hier nur grob drueberschauen.
      // Das eigentliche Einrichten (Recalls, Folgetermine, Texte) ist am Praxis-PC bequemer.
      sagen: `Die Praxis hat ${liste.length} Besuchsgründe, ${an.length} davon online buchbar. Schauen Sie nur grob, ob die Zeiten passen. Alles Weitere, auch Recalls und Folgetermine, richten Sie am besten am Praxis-PC ein, das ist bequemer.`,
    };
  }
  if (unbekannt.length || fehler.length) {
    return {
      ok: false, status: "rueckfrage", unbekannt, fehler, besuchsgruende: liste.map((v) => v.name), card: besuchsgruendeKarte(liste, aenderungen, { vorschau: true }),
      sagen: [unbekannt.length ? `${unbekannt.join(" und ")} finde ich nicht unter den Besuchsgründen.` : "", fehler.join(". ")].filter(Boolean).join(" ") + " Welchen meinen Sie?",
    };
  }
  const text = aenderungen.map((a) => [a.name, a.online === undefined ? "" : a.online ? "online buchbar" : "nicht mehr online", a.dauer ? `${a.dauer} Minuten` : ""].filter(Boolean).join(" ")).join(", ");
  if (!istJa(body.bestaetigt)) {
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, aenderungen, card: besuchsgruendeKarte(liste, aenderungen, { vorschau: true }), sagen: `Ich ändere: ${text}. Soll ich?` };
  }
  const vorher = Object.fromEntries(aenderungen.map((a) => { const v = liste.find((x) => x.id === a.id); return [a.id, { allowOnlineBooking: v.allowOnlineBooking, duration: v.duration }]; }));
  // Neu online: in Claras Sprechzeiten aufnehmen, damit Patienten ihn dort auch buchen koennen.
  const neuOnline = aenderungen.filter((a) => a.online === true && !vorher[a.id].allowOnlineBooking).map((a) => a.id);
  const kalenderVorher = [];
  if (neuOnline.length) {
    for (const k of await d.kalender(cid, standort.id)) {
      const slots = Array.isArray(k.availabilitySlots) ? k.availabilitySlots : [];
      if (!slots.some((x) => s(x?.id).startsWith("clara-"))) continue;
      kalenderVorher.push({ id: k.id, availabilitySlots: slots });
      const neu = slots.map((x) => {
        if (!s(x?.id).startsWith("clara-")) return x;
        const da = new Set((x.allowedVisitMotives || []).map((m) => m.visitMotiveId));
        return { ...x, allowedVisitMotives: [...(x.allowedVisitMotives || []), ...neuOnline.filter((id) => !da.has(id)).map((id) => ({ visitMotiveId: id, patientTypes: ["all"] }))] };
      });
      await d.kalenderAendern(cid, standort.id, k.id, { availabilitySlots: neu });
    }
  }
  const sicherung = await d.sicherungAnlegen(cid, { art: "besuchsgruende", locationId: standort.id, vorher, kalender: kalenderVorher });
  for (const a of aenderungen) {
    const patch = {};
    if (a.online !== undefined) patch.allowOnlineBooking = a.online;
    if (a.dauer !== undefined) patch.duration = a.dauer;
    await d.besuchsgrundAendern(cid, standort.id, a.id, patch);
  }
  const neuListe = liste.map((v) => { const a = aenderungen.find((x) => x.id === v.id); return a ? { ...v, allowOnlineBooking: a.online ?? v.allowOnlineBooking, duration: a.dauer ?? v.duration } : v; });
  return {
    ok: true, status: "ok", aenderungen, card: besuchsgruendeKarte(neuListe),
    sagen: `Erledigt: ${text}.`,
    ...mitUndo("einrichtung", { id: `besuchsgruende:${sicherung}`, label: "die Besuchsgründe" }),
  };
}

// ── Benachrichtigungen (Praxis-Ebene, 04.12.2026) ────────────────────────────
// Wie notificationsPage.tsx: locations/{lid}.notificationsSettings. Fehlende Felder haben die Vorgaben des Modells.

const ERINNERUNG_STUNDEN = [1, 2, 4, 12, 24, 48];
const BN_VORGABE = {
  confirmationSmsEnabled: true, firstReminderEnabled: true, firstReminderHoursBefore: 24, secondReminderEnabled: false, secondReminderHoursBefore: 2,
  recallSmsEnabled: true, successorSmsEnabled: true, ratingEmailEnabled: true, ratingSmsEnabled: true, useCustomSenderName: false, customSenderName: "",
  reminderSmsEnabled: true,
};
// Clara-Feld -> Firestore-Feld
const BN_FELDER = {
  bestaetigung: "confirmationSmsEnabled", erinnerung1: "firstReminderEnabled", erinnerung1Stunden: "firstReminderHoursBefore",
  erinnerung2: "secondReminderEnabled", erinnerung2Stunden: "secondReminderHoursBefore", recall: "recallSmsEnabled",
  folgetermin: "successorSmsEnabled", bewertungEmail: "ratingEmailEnabled", bewertungSms: "ratingSmsEnabled",
};

export function benachrichtigungenStand(ns) {
  const n = ns && typeof ns === "object" ? ns : {};
  const aus = {};
  for (const [k, v] of Object.entries(BN_VORGABE)) aus[k] = n[k] === undefined || n[k] === null ? v : n[k];
  aus.firstReminderEnabled = n.firstReminderEnabled !== false;
  aus.secondReminderEnabled = n.secondReminderEnabled === true;
  if (!ERINNERUNG_STUNDEN.includes(Number(aus.firstReminderHoursBefore))) aus.firstReminderHoursBefore = 24;
  if (!ERINNERUNG_STUNDEN.includes(Number(aus.secondReminderHoursBefore))) aus.secondReminderHoursBefore = 2;
  aus.customSenderName = s(aus.customSenderName);
  return aus;
}

/** Wuensche -> Patch fuer notificationsSettings. Rein, damit testbar. Liefert { patch, fehler }. */
export function benachrichtigungenPatch(eingabe, stand) {
  const e = eingabe && typeof eingabe === "object" ? eingabe : {};
  const patch = {}, fehler = [];
  for (const [k, f] of Object.entries(BN_FELDER)) {
    if (e[k] === undefined || e[k] === null || e[k] === "") continue;
    if (f.endsWith("HoursBefore")) {
      const h = Number(e[k]);
      if (!ERINNERUNG_STUNDEN.includes(h)) { fehler.push(`Vorlauf nur ${ERINNERUNG_STUNDEN.join(", ")} Stunden`); continue; }
      if (h !== stand[f]) patch[f] = h;
    } else {
      const v = istJa(e[k]);
      if (v !== stand[f]) patch[f] = v;
    }
  }
  if (e.absender !== undefined && e.absender !== null) {
    const name = s(e.absender).split(" ").join("");
    let gut = name.length <= 11;
    for (const z of name) if (!((z >= "a" && z <= "z") || (z >= "A" && z <= "Z") || (z >= "0" && z <= "9"))) gut = false;
    if (!gut) fehler.push("Absendername höchstens 11 Buchstaben oder Ziffern, ohne Umlaute und Sonderzeichen");
    else if (!name && stand.useCustomSenderName) patch.useCustomSenderName = false;
    else if (name && (name !== stand.customSenderName || !stand.useCustomSenderName)) { patch.customSenderName = name; patch.useCustomSenderName = true; }
  }
  const neu = { ...stand, ...patch };
  if (neu.firstReminderEnabled && neu.secondReminderEnabled && !(neu.secondReminderHoursBefore < neu.firstReminderHoursBefore)) {
    fehler.push("Die 2. Erinnerung muss näher am Termin liegen als die 1.");
  }
  if (Object.keys(patch).some((k) => k.includes("Reminder"))) patch.reminderSmsEnabled = neu.firstReminderEnabled || neu.secondReminderEnabled;
  return { patch, fehler };
}

const stundenText = (h) => (h === 1 ? "1 Stunde vorher" : `${h} Stunden vorher`);

function benachrichtigungenKarte(stand, patch = {}, { vorschau = false, praxisName = "" } = {}) {
  const n = { ...stand, ...patch };
  const neu = (f) => f in patch;
  const punkt = (key, titel, wann, feld, extra = {}) => ({ key, titel, wann, an: n[feld] === true, ...(neu(feld) ? { neu: true } : {}), ...extra });
  return {
    kind: "benachrichtigungen", tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung", title: "Benachrichtigungen",
    absender: { an: n.useCustomSenderName === true && !!n.customSenderName, name: n.customSenderName || "", neu: neu("customSenderName") || neu("useCustomSenderName") },
    praxis: praxisName,
    weg: [
      punkt("bestaetigung", "Bestätigung", "sofort nach der Buchung", "confirmationSmsEnabled"),
      punkt("erinnerung1", "1. Erinnerung", stundenText(n.firstReminderHoursBefore), "firstReminderEnabled", { stunden: n.firstReminderHoursBefore, stundenNeu: neu("firstReminderHoursBefore") }),
      punkt("erinnerung2", "2. Erinnerung", stundenText(n.secondReminderHoursBefore), "secondReminderEnabled", { stunden: n.secondReminderHoursBefore, stundenNeu: neu("secondReminderHoursBefore") }),
      { key: "termin", titel: "Termin", wann: "", fest: true, an: true },
      punkt("bewertungEmail", "Bewertung per E-Mail", "nach der Behandlung", "ratingEmailEnabled"),
      punkt("bewertungSms", "Bewertung per SMS", "nur ohne E-Mail", "ratingSmsEnabled"),
      punkt("folgetermin", "Folgetermin", "wenn im Besuchsgrund eingestellt", "successorSmsEnabled"),
      punkt("recall", "Recall", "zur Vorsorge", "recallSmsEnabled"),
    ],
    stunden: ERINNERUNG_STUNDEN,
    satzAn: "Benachrichtigung {titel}: {wert}.", satzStunden: "Benachrichtigung {titel}: {wert} Stunden vorher.",
    footer: vorschau ? "Clara mit Ja bestätigen · Punkte antippen" : "Punkt antippen zum Ein- und Ausschalten, Zeit antippen zum Ändern",
  };
}

async function benachrichtigungen(cid, body, d, { mitUndo }) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const stand = benachrichtigungenStand(standort.notificationsSettings);
  const praxisName = s(standort.name);
  const leer = !body.einstellungen || typeof body.einstellungen !== "object" || !Object.keys(body.einstellungen).length;
  if (leer) {
    const aktiv = [stand.confirmationSmsEnabled && "Bestätigung", stand.firstReminderEnabled && `Erinnerung ${stundenText(stand.firstReminderHoursBefore)}`,
      stand.secondReminderEnabled && `zweite Erinnerung ${stundenText(stand.secondReminderHoursBefore)}`, stand.recallSmsEnabled && "Recall"].filter(Boolean);
    return { ok: true, status: "auswahl", card: benachrichtigungenKarte(stand, {}, { praxisName }), sagen: `Patienten bekommen gerade: ${aktiv.join(", ") || "keine SMS"}. Was soll ich ändern?` };
  }
  const { patch, fehler } = benachrichtigungenPatch(body.einstellungen, stand);
  if (fehler.length) return { ok: false, status: "rueckfrage", fehler, card: benachrichtigungenKarte(stand, patch, { vorschau: true, praxisName }), sagen: `${fehler.join(". ")}. Wie soll ich es einstellen?` };
  const sichtbar = Object.keys(patch).filter((k) => k !== "reminderSmsEnabled");
  if (!sichtbar.length) return { ok: true, status: "ok", card: benachrichtigungenKarte(stand, {}, { praxisName }), sagen: "Das ist schon so eingestellt." };
  const was = [];
  for (const [k, f] of Object.entries(BN_FELDER)) {
    if (!(f in patch)) continue;
    const titel = { bestaetigung: "Bestätigung", erinnerung1: "erste Erinnerung", erinnerung1Stunden: "erste Erinnerung", erinnerung2: "zweite Erinnerung", erinnerung2Stunden: "zweite Erinnerung", recall: "Recall", folgetermin: "Folgetermin-SMS", bewertungEmail: "Bewertung per E-Mail", bewertungSms: "Bewertung per SMS" }[k];
    was.push(f.endsWith("HoursBefore") ? `${titel} ${stundenText(patch[f])}` : `${titel} ${patch[f] ? "an" : "aus"}`);
  }
  if ("customSenderName" in patch) was.push(`Absender ${patch.customSenderName}`);
  else if (patch.useCustomSenderName === false) was.push("Absender wieder Standard");
  if (!istJa(body.bestaetigt)) {
    return { ok: true, status: "vorschau", bestaetigungNoetig: true, card: benachrichtigungenKarte(stand, patch, { vorschau: true, praxisName }), sagen: `Ich stelle ein: ${was.join(", ")}. Soll ich?` };
  }
  const vorher = Object.fromEntries(Object.keys(patch).map((k) => [k, standort.notificationsSettings?.[k] ?? null]));
  await d.standortSetzen(cid, standort.id, { notificationsSettings: patch });
  const sicherung = await d.sicherungAnlegen(cid, { art: "benachrichtigungen", locationId: standort.id, vorher });
  return {
    ok: true, status: "ok", card: benachrichtigungenKarte({ ...stand, ...patch }, {}, { praxisName }), sagen: `Erledigt: ${was.join(", ")}.`,
    ...mitUndo("einrichtung", { id: `benachrichtigungen:${sicherung}`, label: "die Benachrichtigungen" }),
  };
}

// ── Foto und Unterschrift (persoenlich, 04.12.2026) ──────────────────────────
// Clara oeffnet auf dem Handy die Kamera bzw. ein Unterschriftfeld (Karte mit offen=true, call.html).
// Das Handy speichert selbst ueber /clara/devices/profil, immer fuer den Nutzer, mit dem es gekoppelt ist.

const PROFIL_ARTEN = {
  foto: { kind: "profil_foto", titel: "Ihr Foto", feld: "avatarUrl",
    sagen: "Ich öffne auf Ihrem Handy die Kamera. Am besten mit ruhigem Hintergrund und gutem Licht.",
    tippen: "Antippen, um das Foto aufzunehmen" },
  clonr_stimme: { kind: "clonr_stimme", titel: "Stimme für ClonR", feld: "",
    sagen: "Ich öffne auf Ihrem Handy die Aufnahme. Lesen Sie den Text ruhig und deutlich vor, etwa 30 Sekunden, am besten in einem stillen Raum.",
    tippen: "Antippen, um die Aufnahme zu öffnen" },
  clonr_foto: { kind: "clonr_foto", titel: "Foto für ClonR", feld: "",
    sagen: "Ich öffne auf Ihrem Handy Kamera oder Galerie. Für ClonR am besten frontal, Schultern sichtbar, ruhiger Hintergrund. Es darf auch dasselbe Foto wie Ihr Profilfoto sein, dann laden Sie es hier einfach noch einmal hoch.",
    tippen: "Antippen, um das Foto aufzunehmen" },
  unterschrift: { kind: "unterschrift", titel: "Ihre Unterschrift", feld: "signature",
    sagen: "Ich öffne auf Ihrem Handy das Unterschriftfeld. Unterschreiben Sie einfach mit dem Finger.",
    tippen: "Antippen, um zu unterschreiben" },
};

export function profilKarte(art, { vorhanden = false, gespeichert = false } = {}) {
  const a = PROFIL_ARTEN[art];
  return {
    kind: a.kind, tag: "Einrichtung", title: a.titel, heading: "Persönlich",
    offen: !gespeichert,
    items: [gespeichert
      ? { level: "ok", text: "Gespeichert" }
      : { level: vorhanden ? "info" : "warn", text: vorhanden ? "Vorhanden, wird beim Speichern ersetzt" : "Noch nicht hinterlegt" }],
    footer: gespeichert ? "" : a.tippen,
  };
}

async function aufsHandy(cid, body, d, art) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. Bitte das Gerät mit Ihrem Zugang koppeln." };
  const ich = (await d.mitarbeiter(cid)).find((u) => u.id === uid);
  if (!ich) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich finde Ihren Zugang in dieser Praxis nicht." };
  const vorhanden = !!s(ich[PROFIL_ARTEN[art].feld]);
  return {
    ok: true, status: "ok", art, vorhanden,
    card: profilKarte(art, { vorhanden }),
    sagen: `${PROFIL_ARTEN[art].sagen}${vorhanden ? " Das bisherige ersetze ich beim Speichern." : ""}`,
  };
}

// ── ClonR je Behandler (04.12.2026, Michael: "Der ClonR muss eingerichtet werden") ──────────────
// Drei Schritte wie im ClonR-Studio: Foto -> Avatar, Stimmprobe -> geklonte Stimme, je Besuchsgrund ein Video.
// Das Foto nimmt Clara am Handy auf; Stimme und Videos zeigt sie vorerst nur an (Entscheidung Michael offen).

/** Mein ClonR-Stand. Rein, damit testbar. */
export function clonrMeinStand({ ich, kalender, stand }) {
  const kalIds = meineKalender(kalender, ich).map((k) => k.id);
  const neu = (a, b) => zeitMs(b.createdAt) - zeitMs(a.createdAt);
  const avatar = [...(stand?.avatare || [])].sort(neu).find((a) => (kalIds.includes(s(a.calendarId)) || s(a.userId) === s(ich.id))
    && (s(a.originalPhotoUrl) || s(a.videoUrl)) && a.status !== "error") || null;
  const stimmen = [...(stand?.stimmen || [])].sort(neu).filter((v) => s(v.userId) === s(ich.id) || s(v.createdBy) === s(ich.id));
  const stimme = stimmen.find((v) => v.status === "completed") || stimmen[0] || null;
  const gruende = stand?.besuchsgruende || [];
  const mitVideo = gruende.filter((g) => (Array.isArray(g.videoGroups) ? g.videoGroups : [])
    .some((v) => kalIds.includes(s(v?.calendarId)) && s(v?.videoGroupId) && s(v.videoGroupId) !== "external"));
  return {
    kalender: kalIds[0] || "", avatar, stimme, stimmeFertig: stimme?.status === "completed",
    videos: mitVideo.length, online: gruende.filter((g) => g.online).length,
    ohneVideo: gruende.filter((g) => g.online && !mitVideo.includes(g)),
    gruendeOnline: gruende.filter((g) => g.online),
  };
}

const zeitMs = (x) => (x && typeof x.toMillis === "function" ? x.toMillis() : x instanceof Date ? x.getTime() : Number(new Date(x || 0)) || 0);

export function clonrKarte(m, { name = "" } = {}) {
  const punkte = [
    { punkt: "clonr_foto", titel: "Foto für den Avatar", erledigt: !!m.avatar, wert: m.avatar ? "hinterlegt" : "noch keines",
      sagen: "Nimm mein Foto für ClonR auf." },
    { punkt: "clonr_stimme", titel: "Ihre Stimme", erledigt: m.stimmeFertig,
      wert: m.stimmeFertig ? "geklont" : m.stimme ? "in Arbeit" : "noch nicht aufgenommen", sagen: "Nimm meine Stimme für ClonR auf." },
    { punkt: "clonr_videos", titel: "Videos", erledigt: m.videos > 0,
      wert: m.videos ? `${m.videos} von ${m.online} Besuchsgründen` : "noch keine", sagen: "Erzeuge meine ClonR-Videos." },
  ];
  const naechster = punkte.find((p) => !p.erledigt);
  return {
    kind: "einrichtung", tag: "ClonR", title: name ? `ClonR · ${name}` : "Ihr ClonR",
    gruppen: [{ titel: "In drei Schritten", punkte }],
    erledigt: punkte.filter((p) => p.erledigt).length, gesamt: punkte.length, naechster: naechster ? naechster.punkt : "",
    footer: "Punkt antippen oder Clara fragen · Feinschliff am PC im ClonR-Studio",
  };
}

function clonrSagen(m) {
  if (!m.avatar) return "Ihr ClonR braucht drei Dinge: ein Foto, Ihre Stimme und dann die Videos. Zuerst das Foto. Soll ich auf Ihrem Handy die Kamera öffnen?";
  if (!m.stimmeFertig) return "Ihr Foto ist da. Als Nächstes Ihre Stimme: Sie lesen auf dem Handy etwa 30 Sekunden einen kurzen Text vor. Soll ich die Aufnahme öffnen?";
  if (m.ohneVideo.length) return `Foto und Stimme sind fertig. ${m.ohneVideo.length} online buchbare Besuchsgründe haben noch kein Video von Ihnen. Soll ich sie erzeugen?`;
  return `Ihr ClonR ist eingerichtet: ${m.videos} von ${m.online} online buchbaren Besuchsgründen haben ein Video von Ihnen. Vervollständigen, etwa Skripte anpassen oder Videos prüfen, geht am besten am PC im ClonR-Studio.`;
}

// Sprachen, die Qwen-TTS spricht (docgendaweb textToSpeechService.qwenLanguage); andere fielen still auf Deutsch zurueck.
export const CLONR_SPRACHEN = { de: "Deutsch", en: "Englisch", fr: "Französisch", es: "Spanisch", it: "Italienisch", pt: "Portugiesisch", ru: "Russisch", ja: "Japanisch", ko: "Koreanisch", zh: "Chinesisch" };

/** Grobe Credit-Schaetzung wie creditPolicy.getVideoCreditsPrice: je angefangene 4 Sekunden; Laenge aus dem Text (~140 Woerter/Minute). */
export function clonrCreditsSchaetzen(text, { sekunden = 0, jeVierSek = 5 } = {}) {
  const sek = sekunden > 0 ? sekunden : (s(text).split(/\s+/).filter(Boolean).length / 140) * 60;
  return sek > 0 ? Math.ceil(sek / 4) * jeVierSek : 0;
}

/** Auftraege je Besuchsgrund und Sprache, ohne die schon vorhandenen. Rein, damit testbar. */
export function clonrAuftraege({ m, skripte, videos, sprachen }) {
  const auftraege = [];
  let ohneSkript = 0;
  for (const g of m.gruendeOnline || []) {
    const sk = skripte.find((x) => x.motiv === g.id);
    if (!sk) { ohneSkript += 1; continue; }
    for (const lang of sprachen) {
      const da = videos.some((v) => v.scriptId === sk.id && s(v.language || "de") === lang && v.status !== "error")
        || (lang === "de" && !m.ohneVideo.some((x) => x.id === g.id));
      if (!da) auftraege.push({ grund: g, skript: sk, lang });
    }
  }
  return { auftraege, ohneSkript };
}

const laufendeVideos = new Set(); // cid|uid, damit ein zweites Ja nicht doppelt erzeugt

async function clonrVideos(cid, body, d, { ich, standort, m }) {
  if (!m.avatar) return { ok: false, status: "rueckfrage", grund: "foto_fehlt", sagen: "Für die Videos brauche ich zuerst Ihr Foto. Soll ich die Kamera öffnen?" };
  if (!m.stimmeFertig) return { ok: false, status: "rueckfrage", grund: "stimme_fehlt", sagen: "Für die Videos brauche ich zuerst Ihre Stimme. Soll ich die Aufnahme öffnen?" };
  const schluessel = `${cid}|${ich.id}`;
  if (laufendeVideos.has(schluessel)) return { ok: true, status: "ok", laeuft: true, sagen: "Ihre Videos werden gerade erzeugt. Sie erscheinen nach und nach auf den Landingpages." };
  const roh = Array.isArray(body.sprachen) && body.sprachen.length ? body.sprachen : ["de"];
  const sprachen = [...new Set(roh.map((x) => s(x).toLowerCase()))];
  const falsch = sprachen.filter((x) => !CLONR_SPRACHEN[x]);
  if (falsch.length) return { ok: false, status: "rueckfrage", grund: "sprache", sprachen: Object.values(CLONR_SPRACHEN), sagen: `Videos kann ich in diesen Sprachen erzeugen: ${Object.values(CLONR_SPRACHEN).join(", ")}.` };
  const [skripte, videos, credits] = await Promise.all([
    d.clonrSkripte(cid), d.clonrVideosVon(cid, m.avatar.id), d.creditsStand ? d.creditsStand(cid).catch(() => null) : null,
  ]);
  let { auftraege, ohneSkript } = clonrAuftraege({ m, skripte, videos, sprachen });
  const gewuenscht = Array.isArray(body.gruende) ? body.gruende : [];
  if (gewuenscht.length) {
    const namen = gewuenscht.map((n) => zimmerSchluessel(n));
    const unbekannt = gewuenscht.filter((n) => !auftraege.some((a) => zimmerSchluessel(a.grund.name) === zimmerSchluessel(n))).map((n) => kurz(n, 80));
    if (unbekannt.length) return { ok: false, status: "rueckfrage", unbekannt, gruende: [...new Set(auftraege.map((a) => a.grund.name))], sagen: `Für ${unbekannt.join(" und ")} kann ich kein neues Video erzeugen: entweder gibt es schon eines, der Besuchsgrund ist nicht online buchbar oder es fehlt das Sprechskript.` };
    auftraege = auftraege.filter((a) => namen.includes(zimmerSchluessel(a.grund.name)));
  }
  if (!auftraege.length) return { ok: true, status: "ok", sagen: ohneSkript ? "Für die fehlenden Besuchsgründe gibt es noch kein Sprechskript. Das legen Sie im ClonR-Studio am PC an." : clonrSagen(m) };
  const jeVier = credits?.jeVierSek || 5;
  const summe = auftraege.reduce((n, a) => n + clonrCreditsSchaetzen(a.skript.text, { sekunden: a.lang === "de" ? a.skript.sekunden : 0, jeVierSek: jeVier }), 0);
  const gruende = [...new Map(auftraege.map((a) => [a.grund.id, a.grund])).values()];
  const sprachText = listeSatzDe(sprachen.map((x) => CLONR_SPRACHEN[x]));
  let creditText = `Das kostet etwa ${summe} Credits.`;
  if (credits) {
    const ueber = Math.max(0, summe - credits.freiUebrig);
    creditText += ` Diesen Monat sind noch ${credits.freiUebrig} Frei-Credits übrig${ueber ? `; etwa ${ueber} Credits, also rund ${String((ueber * credits.euroJeCredit).toFixed(2)).replace(".", ",")} Euro, kämen auf die Monatsrechnung` : ""}.`;
  }
  const ja = istJa(body.bestaetigt);
  const karte = auswahlKarte({
    tag: ja ? "ClonR" : "ClonR · Vorschau", title: "Videos erzeugen",
    heading: `${auftraege.length} ${auftraege.length === 1 ? "Video" : "Videos"} · ${sprachText} · etwa ${summe} Credits`,
    mehrfach: true, satz: "Erzeuge ClonR-Videos für: {liste}.",
    optionen: gruende.map((g) => ({ text: g.name, gewaehlt: true })),
    footer: ja ? "Feinschliff am PC im ClonR-Studio" : "Clara mit Ja bestätigen · am PC im ClonR-Studio komfortabler",
  });
  if (!ja) {
    return {
      ok: true, status: "vorschau", bestaetigungNoetig: true, gruende: gruende.map((g) => g.name), sprachen, videos: auftraege.length, credits: summe, card: karte,
      sagen: `Ich erzeuge ${auftraege.length === 1 ? "ein Video" : `${auftraege.length} Videos`} mit Ihrem Gesicht und Ihrer Stimme, ${gruende.length === 1 ? `für ${gruende[0].name}` : `für ${gruende.length} Besuchsgründe`} auf ${sprachText}. ${creditText}${ohneSkript ? ` Für ${ohneSkript} weitere fehlt noch das Sprechskript.` : ""} Am PC im ClonR-Studio geht das komfortabler, hier geht es aber auch. Soll ich?`,
    };
  }
  laufendeVideos.add(schluessel);
  (async () => {
    for (const a of auftraege) {
      try {
        if (a.lang !== "de" && !a.skript.sprachen?.includes(a.lang)) {
          const text = await d.clonrUebersetzen(a.skript.text, a.lang);
          if (!s(text)) throw new Error(`Übersetzung nach ${a.lang} leer`);
          await d.clonrSkriptSprache(cid, a.skript.id, a.lang, s(text));
          a.skript.sprachen = [...(a.skript.sprachen || []), a.lang];
        }
        await d.clonrVideoStarten({
          clientId: cid, avatarId: m.avatar.id, voiceId: m.stimme.id, scriptId: a.skript.id, targetLanguage: a.lang, userId: ich.id,
          visitMotiveId: a.grund.id, locationId: standort.id, calendarId: m.kalender,
        });
      } catch (e) { console.warn(`[einrichtung] ClonR-Video ${a.grund.id}/${a.lang} fehlgeschlagen: ${e?.message || e}`); }
    }
  })().finally(() => laufendeVideos.delete(schluessel));
  return {
    ok: true, status: "ok", gestartet: auftraege.length, gruende: gruende.map((g) => g.name), sprachen, card: karte,
    sagen: `Gestartet. ${auftraege.length === 1 ? "Das Video erscheint" : `Die ${auftraege.length} Videos erscheinen`} nach und nach auf den Landingpages; das dauert einige Minuten. Vervollständigen, etwa Skripte anpassen oder Videos prüfen, geht am besten am PC im ClonR-Studio.`,
  };
}

function listeSatzDe(teile) {
  return teile.length < 2 ? teile.join("") : `${teile.slice(0, -1).join(", ")} und ${teile[teile.length - 1]}`;
}

async function clonrMein(cid, body, d) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. ClonR richte ich nur für den eigenen Zugang ein; bitte das Gerät mit Ihrem Zugang koppeln." };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const [mitarbeiter, kalender, stand] = await Promise.all([d.mitarbeiter(cid), d.kalender(cid, standort.id), d.clonrStand(cid, standort.id)]);
  const ich = mitarbeiter.find((u) => u.id === uid);
  if (!ich) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich finde Ihren Zugang in dieser Praxis nicht." };
  const m = clonrMeinStand({ ich, kalender, stand });
  if (body.aktion === "clonr_videos") return clonrVideos(cid, body, d, { ich, standort, m });
  if (body.aktion === "clonr_stimme") {
    if (!m.avatar) return { ok: false, status: "rueckfrage", grund: "foto_fehlt", sagen: "Zuerst brauche ich Ihr Foto für ClonR. Soll ich die Kamera öffnen?" };
    return {
      ok: true, status: "ok", art: "clonr_stimme", vorhanden: m.stimmeFertig, card: profilKarte("clonr_stimme", { vorhanden: m.stimmeFertig }),
      sagen: `${PROFIL_ARTEN.clonr_stimme.sagen}${m.stimmeFertig ? " Die bisherige Stimme ersetze ich beim Speichern." : ""}`,
    };
  }
  if (body.aktion === "clonr_foto") {
    if (!m.kalender) return { ok: false, status: "fehler", grund: "kein_eigener_kalender", sagen: "Für ClonR brauchen Sie einen eigenen Kalender. Den legt ein Praxis-Admin an." };
    return {
      ok: true, status: "ok", art: "clonr_foto", vorhanden: !!m.avatar, card: profilKarte("clonr_foto", { vorhanden: !!m.avatar }),
      sagen: `${PROFIL_ARTEN.clonr_foto.sagen}${m.avatar ? " Das bisherige Foto ersetze ich beim Speichern." : ""}`,
    };
  }
  return { ok: true, status: "ok", clonr: { foto: !!m.avatar, stimme: m.stimmeFertig, videos: m.videos }, card: clonrKarte(m, { name: s(ich.lastName) }), sagen: clonrSagen(m) };
}

const FOTO_MAX = 3 * 1024 * 1024; // Zeichen der data-URL; das Handy verkleinert vorher auf 512 Pixel
const STIMME_MAX = 8 * 1024 * 1024;   // WAV mono 24 kHz: gut 60 Sekunden
const STIMME_MIN_S = 8;
/** Laenge einer PCM-WAV in Sekunden aus dem Kopf (data-Block / Byterate). Rein, damit testbar. */
export function wavSekunden(b) {
  if (!Buffer.isBuffer(b) || b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return 0;
  let i = 12, rate = 0;
  while (i + 8 <= b.length) {
    const id = b.toString("ascii", i, i + 4), n = b.readUInt32LE(i + 4);
    if (id === "fmt ") rate = b.readUInt32LE(i + 16);
    if (id === "data") return rate ? Math.min(n, b.length - i - 8) / rate : 0;
    i += 8 + n + (n % 2);
  }
  return 0;
}
const CLONR_FOTO_MAX = 6 * 1024 * 1024; // Hochformat bis 1600 Pixel, nicht quadratisch
const UNTERSCHRIFT_MIN = 7800;    // wie userPage.tsx: kuerzer ist kaum mehr als ein Strich
const UNTERSCHRIFT_MAX = 600 * 1024;

/** Speichern vom gekoppelten Handy. Prueft Art und Bild; schreibt nur beim Nutzer `uid`. */
export async function profilSpeichern(cid, uid, eingabe, deps) {
  const d = deps || (await firestoreDeps());
  const art = s(eingabe?.art);
  const bild = String(eingabe?.bild || "");
  if (!PROFIL_ARTEN[art]) return { ok: false, error: "art_unbekannt" };
  if (!s(uid)) return { ok: false, error: "kein_nutzer", message: "Dieses Handy ist keinem Pickadoc-Zugang zugeordnet." };
  const ich = (await d.mitarbeiter(cid)).find((u) => u.id === s(uid));
  if (!ich) return { ok: false, error: "kein_nutzer", message: "Ihr Zugang ist in dieser Praxis nicht zu finden." };
  if (art === "clonr_stimme") {
    const vorn = "data:audio/wav;base64,";
    if (!bild.startsWith(vorn) || bild.length > STIMME_MAX) return { ok: false, error: "audio_ungueltig", message: "Die Aufnahme konnte nicht gelesen werden. Bitte noch einmal." };
    const puffer = Buffer.from(bild.slice(vorn.length), "base64");
    const sekunden = wavSekunden(puffer);
    if (sekunden < STIMME_MIN_S) return { ok: false, error: "zu_kurz", message: `Die Aufnahme ist zu kurz. Bitte mindestens ${STIMME_MIN_S} Sekunden sprechen.` };
    const standort = await hauptStandort(cid, d);
    if (!standort) return { ok: false, error: "kein_standort", message: "Für diese Praxis gibt es noch keinen Standort." };
    const [kalender, stand] = await Promise.all([d.kalender(cid, standort.id), d.clonrStand(cid, standort.id)]);
    const m = clonrMeinStand({ ich, kalender, stand });
    const name = [ich.title, ich.firstName, ich.lastName].map(s).filter(Boolean).join(" ") || "Behandler";
    await d.clonrStimmeSpeichern(cid, { voiceId: m.stimme?.id || "", uid, name, puffer });
    return { ok: true, art, sekunden: Math.round(sekunden), card: profilKarte(art, { gespeichert: true }) };
  }
  if (art === "clonr_foto") {
    const vorn = "data:image/jpeg;base64,";
    if (!bild.startsWith(vorn) || bild.length > CLONR_FOTO_MAX) return { ok: false, error: "bild_ungueltig", message: "Das Foto konnte nicht gelesen werden. Bitte noch einmal." };
    const standort = await hauptStandort(cid, d);
    if (!standort) return { ok: false, error: "kein_standort", message: "Für diese Praxis gibt es noch keinen Standort." };
    const [kalender, stand] = await Promise.all([d.kalender(cid, standort.id), d.clonrStand(cid, standort.id)]);
    const m = clonrMeinStand({ ich, kalender, stand });
    if (!m.kalender) return { ok: false, error: "kein_kalender", message: "Für ClonR brauchen Sie einen eigenen Kalender." };
    const name = [ich.title, ich.firstName, ich.lastName].map(s).filter(Boolean).join(" ") || "Behandler";
    await d.clonrAvatarSpeichern(cid, { avatarId: m.avatar?.sourceType === "photo" ? m.avatar.id : "", uid, kalender: m.kalender, name, puffer: Buffer.from(bild.slice(vorn.length), "base64") });
    return { ok: true, art, card: profilKarte(art, { gespeichert: true }) };
  }
  if (art === "foto") {
    const vorn = "data:image/jpeg;base64,";
    if (!bild.startsWith(vorn) || bild.length > FOTO_MAX) return { ok: false, error: "bild_ungueltig", message: "Das Foto konnte nicht gelesen werden. Bitte noch einmal." };
    const url = await d.fotoHochladen(cid, uid, Buffer.from(bild.slice(vorn.length), "base64"));
    await d.nutzerAendern(cid, uid, { avatarUrl: url });
    await d.kalenderBildSetzen(cid, uid, url);
    return { ok: true, art, card: profilKarte(art, { gespeichert: true }) };
  }
  if (!bild.startsWith("data:image/png;base64,") || bild.length > UNTERSCHRIFT_MAX) return { ok: false, error: "bild_ungueltig", message: "Die Unterschrift konnte nicht gelesen werden. Bitte noch einmal." };
  if (bild.length <= UNTERSCHRIFT_MIN) return { ok: false, error: "zu_kurz", message: "Die Unterschrift ist zu kurz. Bitte etwas größer unterschreiben." };
  await d.nutzerAendern(cid, uid, { signature: bild });
  return { ok: true, art, card: profilKarte(art, { gespeichert: true }) };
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
  if (teile[0] === "sprechzeiten" && teile[1]) {
    // Die Kennung kommt vom Aufrufer zurueck; der alte Stand liegt bei uns und trifft nur diesen Kalender.
    const sich = await d.sicherungLesen(cid, teile[1]);
    if (!sich || sich.art !== "sprechzeiten" || !(Date.now() - Number(sich.amMs) <= ZURUECK_MS)) return { ok: false };
    const patch = { availabilitySlots: Array.isArray(sich.availabilitySlots) ? sich.availabilitySlots : [] };
    if (sich.arbeitszeitenNeu) patch.openingHours = sich.openingHours || { enabled: false };
    await d.kalenderAendern(cid, sich.locationId, sich.kalenderId, patch);
    await d.sicherungLoeschen(cid, teile[1]).catch(() => {});
    return { ok: true };
  }
  if (teile[0] === "benachrichtigungen" && teile[1]) {
    const sich = await d.sicherungLesen(cid, teile[1]);
    if (!sich || sich.art !== "benachrichtigungen" || !(Date.now() - Number(sich.amMs) <= ZURUECK_MS)) return { ok: false };
    const patch = {};
    for (const [k, v] of Object.entries(sich.vorher || {})) patch[k] = v === null ? BN_VORGABE[k] ?? null : v;
    await d.standortSetzen(cid, sich.locationId, { notificationsSettings: patch });
    await d.sicherungLoeschen(cid, teile[1]).catch(() => {});
    return { ok: true };
  }
  if (teile[0] === "besuchsgruende" && teile[1]) {
    const sich = await d.sicherungLesen(cid, teile[1]);
    if (!sich || sich.art !== "besuchsgruende" || !(Date.now() - Number(sich.amMs) <= ZURUECK_MS)) return { ok: false };
    for (const [id, patch] of Object.entries(sich.vorher || {})) await d.besuchsgrundAendern(cid, sich.locationId, id, patch);
    for (const k of Array.isArray(sich.kalender) ? sich.kalender : []) await d.kalenderAendern(cid, sich.locationId, k.id, { availabilitySlots: k.availabilitySlots });
    await d.sicherungLoeschen(cid, teile[1]).catch(() => {});
    return { ok: true };
  }
  if (teile[0] === "zimmer" && teile[1]) {
    const sich = await d.sicherungLesen(cid, teile[1]);
    if (!sich || sich.art !== "zimmer" || !(Date.now() - Number(sich.amMs) <= ZURUECK_MS)) return { ok: false };
    await d.nutzerAendern(cid, sich.userId, { roomIds: Array.isArray(sich.roomIds) ? sich.roomIds : [] });
    for (const rid of Array.isArray(sich.angelegt) ? sich.angelegt : []) await d.zimmerLoeschen(cid, sich.locationId, rid);
    await d.sicherungLoeschen(cid, teile[1]).catch(() => {});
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

export const EINRICHTUNG_AKTIONEN = ["stand", "praxis", "fachgruppe", "mitarbeiter", "sprechzeiten", "zimmer", "foto", "unterschrift", "besuchsgruende", "benachrichtigungen", "modul", "clonr", "clonr_foto", "clonr_stimme", "clonr_videos"];
/** Persoenliche Ebene: jeder fuer sich selbst, ohne Admin-Recht, aber nur mit bekanntem Sprecher. */
const PERSOENLICH = new Set(["sprechzeiten", "zimmer", "foto", "unterschrift", "clonr", "clonr_foto", "clonr_stimme", "clonr_videos"]);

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
  const liest = s(aktion) === "stand" || s(aktion) === "modul";
  const fuerMich = PERSOENLICH.has(s(aktion));
  const nameVon = (n) => (n ? [n.title, n.firstName, n.lastName].map(s).filter(Boolean).join(" ") : "");
  if (a.kind === "user") {
    if (fuerMich && !s(a.userId)) return { ok: false, grund: "sprecher_unbekannt" };
    if (!liest && !fuerMich && !a.isAdmin && !a.superUser) return { ok: false, grund: "nur_admin" };
    return { ok: true, userId: s(a.userId), sprecherName: nameVon(nutzer) };
  }
  let ichLokal = false;
  if (a.kind === "service") ichLokal = true;
  else if ((a.kind === "anon" || a.kind === "public") && herkunft === "lokal") ichLokal = true;
  if (!ichLokal) return { ok: false, grund: "anmeldung_noetig" };
  const uid = s(operator?.userId);
  if (fuerMich) {
    // Nur mit bekanntem Sprecher, der wirklich Nutzer dieser Praxis ist; Admin braucht es nicht.
    if (!uid || !nutzer) return { ok: false, grund: "sprecher_unbekannt" };
    return { ok: true, userId: uid, sprecherName: nameVon(nutzer) || kurz(operator?.name, 80) };
  }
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
  if (aktion === "modul") return modul(cid, b, d);
  if (aktion.startsWith("clonr")) return clonrMein(cid, b, d);
  if (aktion === "fachgruppe") return fachgruppe(cid, b, d);
  if (aktion === "sprechzeiten") return sprechzeiten(cid, b, d, { mitUndo: undo });
  if (aktion === "zimmer") return zimmer(cid, b, d, { mitUndo: undo });
  if (aktion === "besuchsgruende") return besuchsgruende(cid, b, d, { mitUndo: undo });
  if (aktion === "benachrichtigungen") return benachrichtigungen(cid, b, d, { mitUndo: undo });
  if (aktion === "foto" || aktion === "unterschrift") return aufsHandy(cid, b, d, aktion);
  if (aktion === "praxis") {
    const r = await praxis(cid, b, d, { mitUndo: undo });
    if (r.status === "ok") await praxisVonMerken(cid, b, d);
    return r;
  }
  return mitarbeiter(cid, b, d, { mitUndo: undo });
}
