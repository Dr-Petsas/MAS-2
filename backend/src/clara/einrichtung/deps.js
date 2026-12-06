// Praxis-Einrichtung mit Clara: Teil "deps" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { hauptStandort, s } from "./basis.js";

const gebuchtGemerkt = new Map();

/** Firestore-Zugriffe. In Tests durch eine Attrappe ersetzt. */
export async function firestoreDeps() {
  const { default: admin } = await import("../../firebase.js");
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
    // Was die Praxis gebucht hat, gerechnet wie auf der Plattform (freischaltung.js). Kurz gemerkt,
    // weil Cockpit und Aktion es im selben Gespraech mehrfach brauchen; ein umgelegter Schalter wirkt nach 30 s.
    async gebucht(cid, lid) {
      const schluessel = `${cid}|${lid || ""}`;
      const alt = gebuchtGemerkt.get(schluessel);
      if (alt && Date.now() - alt.wann < 30000) return alt.wert;
      const { gebuchtAus } = await import("./freischaltung.js");
      const standort = (lid && (await this.standorte(cid)).find((x) => x.id === lid)) || (await hauptStandort(cid, this));
      const [billing, clientDoc, kalender] = await Promise.all([
        client(cid).collection("settings").doc("billing").get().then((x) => (x.exists ? x.data() : null)),
        client(cid).get().then((x) => (x.exists ? x.data() : null)),
        standort ? this.kalender(cid, standort.id) : [],
      ]);
      const wert = gebuchtAus({ billing, kalender, client: clientDoc, standort, locationId: standort?.id || "" });
      gebuchtGemerkt.set(schluessel, { wann: Date.now(), wert });
      return wert;
    },
    // Modul bestellen (bestellen.js), erst nach Ja des Admins: sofort frei, gemerkt, Mail an Pickadoc und Besteller.
    // Scharf seit Michaels Wort 04.12.2026 22:21 ("Du kannst das scharf schalten").
    // Notaus/Probe: MAS_BESTELLEN_PROBE=1 (nichts freischalten, Mails nur mit [TEST] an Pickadoc).
    async modulBestellen(cid, b) {
      const probe = process.env.MAS_BESTELLEN_PROBE === "1";
      if (!probe) await client(cid).collection("settings").doc("billing").set({ appOverrides: { [b.app]: true } }, { merge: true });
      for (const k of gebuchtGemerkt.keys()) if (k.startsWith(`${cid}|`)) gebuchtGemerkt.delete(k);
      const amMs = Date.now();
      await client(cid).collection("modulBestellungen").add({ ...b, quelle: "clara", amMs, probe });
      try {
        const { bestellMailTexte } = await import("./bestellen.js");
        const { listAccounts } = await import("../../mail/accounts.js");
        const { sendMail } = await import("../../mail/mailbox.js");
        const { DEMO_MANDANT } = await import("../../demo/tor.js");
        const konto = (await listAccounts(DEMO_MANDANT).catch(() => [])).find((k) => k.id);
        if (!konto) return;
        const standort = await hauptStandort(cid, this);
        const praxis = s(standort?.name) || cid;
        const wann = new Date(amMs).toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
        const { intern, kunde } = bestellMailTexte({ praxis, wann, ...b });
        const pickadoc = (process.env.DEMO_LEAD_MAIL || "info@pickadoc.de").trim();
        const vor = probe ? "[TEST] " : "";
        await sendMail(DEMO_MANDANT, konto.id, { to: [pickadoc], subject: `${vor}Bestellung per Clara: ${b.titel} für ${praxis}`, text: (probe ? "PROBE: nichts freigeschaltet, nichts abrechnen.\n\n" : "") + intern });
        if (b.email) await sendMail(DEMO_MANDANT, konto.id, { to: [probe ? pickadoc : b.email], subject: `${vor}Ihre Bestellung: ${b.titel} ist freigeschaltet`, text: (probe ? `PROBE, ginge an ${b.email}:\n\n` : "") + kunde });
      } catch (e) {
        console.warn("[einrichtung] Bestellmail fehlgeschlagen:", e?.message || e);
      }
    },
    // KI-Kolleginnen (kolleginnen.js, 06.12.2026): Billing-Dokument und alle Kalender aller Standorte fuer den Preis.
    async billingLesen(cid) {
      const x = await client(cid).collection("settings").doc("billing").get();
      return x.exists ? x.data() : null;
    },
    async alleKalender(cid) {
      const locs = await client(cid).collection("locations").get();
      const out = [];
      for (const l of locs.docs) {
        const cals = await l.ref.collection("calendars").get();
        for (const c of cals.docs) {
          const d = c.data() || {};
          out.push({ id: c.id, internal: d.internal === true, isDeleted: d.isDeleted === true, license: d.license });
        }
      }
      return out;
    },
    // Bestellung von Kolleginnen mit Finger-Unterschrift (kolleginnen.js, Michael 06.12.2026 abends: "sie muss das
    // schriftlich haben, mit Unterschrift auf dem Flipscreen ... dann kommt das auf die Rechnung").
    //   bestellungAnlegen       nach dem Ja bei Clara: das Bestellblatt, status "wartet". Noch nichts freigeschaltet.
    //   bestellungAbschliessen  nach der Unterschrift am Handy: Unterschrift zur Bestellung, und in derselben
    //                           Transaktion genau das, was der Knopf in der App schreibt (pickadoc-platform
    //                           kolleginnenService.ts kolleginFreischalten), nur mit quelle "clara". Damit rechnet
    //                           der Monatslauf der Plattform ab. Mail an Pickadoc mit der Unterschrift, Bestaetigung
    //                           an den Besteller.
    // Notaus/Probe: MAS_BESTELLEN_PROBE=1 (nichts freischalten, Mails nur mit [TEST] an Pickadoc).
    async bestellungAnlegen(cid, b) {
      const probe = process.env.MAS_BESTELLEN_PROBE === "1";
      const ref = await client(cid).collection("modulBestellungen").add({ ...b, quelle: "clara", amMs: Date.now(), probe });
      return ref.id;
    },
    async bestellungLesen(cid, id) {
      const snap = await client(cid).collection("modulBestellungen").doc(id).get();
      return snap.exists ? { id: snap.id, ...snap.data() } : null;
    },
    async bestellungenWartend(cid) {
      const snap = await client(cid).collection("modulBestellungen").where("status", "==", "wartet").get();
      return snap.docs.map((x) => ({ id: x.id, ...x.data() }));
    },
    async bestellungAbschliessen(cid, id, x) {
      const probe = process.env.MAS_BESTELLEN_PROBE === "1";
      const { kolleginnenStatus, kolleginnenBestellMailTexte } = await import("./kolleginnen.js");
      const bref = client(cid).collection("modulBestellungen").doc(id);
      const ref = client(cid).collection("settings").doc("billing");
      const kalender = await this.alleKalender(cid);
      const aus = await db.runTransaction(async (tx) => {
        const b = (await tx.get(bref)).data();
        const billing = (await tx.get(ref)).data() || {};
        if (!b) throw new Error("bestellung_fehlt");
        if (b.status !== "wartet") return { b, neu: [], doppelt: true };
        if (billing.gesperrt === true) throw new Error("praxis_gesperrt");
        const status = kolleginnenStatus(billing, kalender);
        const neu = (b.kolleginnen || []).filter((p) => !status[p.id]?.gebucht);
        if (!probe && neu.length) {
          tx.set(ref, { kolleginnen: Object.fromEntries(neu.map((p) => [p.id, { aktiv: true, seit: x.tag, quelle: "clara", gebuchtVon: b.userId }])) }, { merge: true });
        }
        tx.set(bref, { status: "unterschrieben", unterschrift: x.bild, unterschriebenAmMs: x.amMs, unterschriebenVon: b.userId, freigeschaltet: neu.map((p) => p.id), freigeschaltetAb: x.tag }, { merge: true });
        return { b, neu, doppelt: false };
      });
      for (const k of gebuchtGemerkt.keys()) if (k.startsWith(`${cid}|`)) gebuchtGemerkt.delete(k);
      const freigeschaltet = aus.neu.map((p) => p.id);
      if (aus.doppelt) return { freigeschaltet };
      try {
        const { listAccounts } = await import("../../mail/accounts.js");
        const { sendMail } = await import("../../mail/mailbox.js");
        const { DEMO_MANDANT } = await import("../../demo/tor.js");
        const konto = (await listAccounts(DEMO_MANDANT).catch(() => [])).find((k) => k.id);
        if (!konto) return { freigeschaltet };
        const { intern, kunde, betreff } = kolleginnenBestellMailTexte({ ...aus.b, id }, { cid, unterschriebenAmMs: x.amMs });
        const praxis = s(aus.b.praxis) || cid;
        const pickadoc = (process.env.DEMO_LEAD_MAIL || "info@pickadoc.de").trim();
        const vor = probe ? "[TEST] " : "";
        const anhang = [{ filename: `unterschrift-${id}.png`, content: String(x.bild).slice("data:image/png;base64,".length) }];
        await sendMail(DEMO_MANDANT, konto.id, { to: [pickadoc], subject: `${vor}Bestellt mit Unterschrift: ${betreff} bei ${praxis}`, text: (probe ? "PROBE: nichts freigeschaltet, nichts abrechnen.\n\n" : "") + intern, attachments: anhang });
        if (aus.b.email) await sendMail(DEMO_MANDANT, konto.id, { to: [probe ? pickadoc : aus.b.email], subject: `${vor}Ihre Bestellung: ${betreff}`, text: (probe ? `PROBE, ginge an ${aus.b.email}:\n\n` : "") + kunde });
      } catch (e) {
        console.warn("[einrichtung] Bestell-Mail fehlgeschlagen:", e?.message || e);
      }
      return { freigeschaltet };
    },
    // Bestell-Stand (bestellstand.js, 06.12.2026): nur lesen, was die Plattform zu Rechnungen und Zahlung festhaelt.
    async rechnungenLesen(cid) {
      const ms = (x) => (x && typeof x.toDate === "function" ? x.toDate().getTime() : x ? new Date(x).getTime() || 0 : 0);
      const snap = await db.collection("customerInvoices").where("clientId", "==", cid).get();
      const liste = snap.docs.map((x) => {
        const v = x.data() || {};
        return {
          id: x.id, invoiceNumber: s(v.invoiceNumber), amountGross: Number(v.amountGross) || 0, status: s(v.status), source: s(v.source),
          createdAtMs: ms(v.createdAt), paidAtMs: ms(v.paidAt), emailSentAtMs: ms(v.emailSentAt), bestellungId: s(v.bestellungId),
          zuNiedrig: v.creditKauf?.status === "betrag_zu_niedrig", eingegangen: Number(v.creditKauf?.eingegangen) || 0,
        };
      }).sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 30);
      for (const r of liste) {
        if (r.status === "paid" || !r.bestellungId) continue;
        const b = (await db.collection("bestellungen").doc(r.bestellungId).get()).data() || {};
        if (b.status === "betrag_zu_niedrig") { r.zuNiedrig = true; r.eingegangen = Number(b.eingegangen) || 0; }
      }
      return liste;
    },
    async bankUeberwachungLesen() {
      const ue = ((await db.doc("settings/banking").get()).data() || {}).ueberwachung || {};
      const t = ue.letzterAbruf;
      return { an: ue.an === true, status: s(ue.status), letzterAbrufMs: t && typeof t.toDate === "function" ? t.toDate().getTime() : t ? new Date(t).getTime() || 0 : 0 };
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
