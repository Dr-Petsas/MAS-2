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
    // Das fruehere modulBestellen (Ja am Telefon -> sofort billing.appOverrides) gibt es nicht mehr (Michael 06.12.2026:
    // "Das Ja am Telefon reicht nicht"). Bestellt wird nur noch ueber bestellungAnlegen/bestellungAbschliessen mit Unterschrift.
    // KI-Kolleginnen (kolleginnen.js, 06.12.2026): Billing-Dokument und alle Kalender aller Standorte fuer den Preis.
    async billingLesen(cid) {
      const x = await client(cid).collection("settings").doc("billing").get();
      return x.exists ? x.data() : null;
    },
    // Fachrichtung der Praxis (dieselbe Quelle wie Lena): Clara V8 spricht sonst jede Praxis als Zahnarztpraxis an.
    async fachrichtung(cid) {
      const { getClientSpecialty } = await import("../../lena/specialty.js");
      return getClientSpecialty(cid);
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
    /** Bestellungen bei Clara seit einem Zeitpunkt (wartend und unterschrieben), ohne das Bild der Unterschrift. */
    async bestellungenSeit(cid, seitMs) {
      const snap = await client(cid).collection("modulBestellungen").where("amMs", ">=", seitMs).get();
      return snap.docs.map((x) => { const { unterschrift, ...rest } = x.data() || {}; return { id: x.id, ...rest }; });
    },
    async bestellungAbschliessen(cid, id, x) {
      const probe = process.env.MAS_BESTELLEN_PROBE === "1";
      const { kolleginnenStatus, kolleginnenBestellMailTexte, bestellKarte } = await import("./kolleginnen.js");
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
      const fertig = { ...aus.b, id };
      await this.bestellBeleg(cid, id, fertig, x, {
        blatt: bestellKarte(fertig).blatt, texte: kolleginnenBestellMailTexte(fertig, { cid, unterschriebenAmMs: x.amMs }),
        probe, probeSatz: "PROBE: nichts freigeschaltet, nichts abrechnen.",
      });
      return { freigeschaltet };
    },
    // Abbestellen bei Clara (kolleginnen.js kolleginAbbestellen, 07.12.2026): setzt `bis` wie der Knopf im Superuser,
    // haelt den Vorgang in modulAbbestellungen fest und meldet ihn Pickadoc per Mail; Bestaetigung an die Person.
    // Probe (MAS_BESTELLEN_PROBE=1): nichts am Billing, Mails nur mit [TEST] an Pickadoc.
    async kolleginnenAbbestellen(cid, a) {
      const probe = process.env.MAS_BESTELLEN_PROBE === "1";
      const ref = client(cid).collection("settings").doc("billing");
      const amMs = Date.now();
      const abbestellt = await db.runTransaction(async (tx) => {
        const billing = (await tx.get(ref)).data() || {};
        const dran = (a.kolleginnen || []).filter((id) => billing.kolleginnen?.[id]?.aktiv === true && !billing.kolleginnen[id].bis);
        if (!probe && dran.length) tx.update(ref, Object.fromEntries(dran.map((id) => [`kolleginnen.${id}.bis`, a.bis])));
        return dran;
      });
      for (const k of gebuchtGemerkt.keys()) if (k.startsWith(`${cid}|`)) gebuchtGemerkt.delete(k);
      await client(cid).collection("modulAbbestellungen").add({ ...a, abbestellt, quelle: "clara", amMs, probe })
        .catch((e) => console.warn("[einrichtung] Abbestellung festhalten fehlgeschlagen:", e?.message || e));
      try {
        const { kolleginnenAbbestellMailTexte } = await import("./kolleginnen.js");
        const { listAccounts } = await import("../../mail/accounts.js");
        const { sendMail } = await import("../../mail/mailbox.js");
        const { DEMO_MANDANT } = await import("../../demo/tor.js");
        const konto = (await listAccounts(DEMO_MANDANT).catch(() => [])).find((k) => k.id);
        if (konto) {
          const { intern, kunde, betreff } = kolleginnenAbbestellMailTexte(a, { cid, abbestellt, amMs });
          const praxis = s(a.praxis) || cid;
          const pickadoc = (process.env.DEMO_LEAD_MAIL || "info@pickadoc.de").trim();
          const vor = probe ? "[TEST] " : "";
          await sendMail(DEMO_MANDANT, konto.id, { to: [pickadoc], subject: `${vor}Abbestellt: ${betreff} bei ${praxis}`, text: (probe ? "PROBE: nichts geändert.\n\n" : "") + intern });
          if (a.email) await sendMail(DEMO_MANDANT, konto.id, { to: [probe ? pickadoc : a.email], subject: `${vor}Deine Abbestellung: ${betreff}`, text: (probe ? `PROBE, ginge an ${a.email}:\n\n` : "") + kunde });
        }
      } catch (e) {
        console.warn("[einrichtung] Mail zur Abbestellung fehlgeschlagen:", e?.message || e);
      }
      return { abbestellt };
    },
    /** Rechnungs-Stammdaten der Plattform (settings/billing, wie customerBillingService.getIssuerConfig): Aussteller des Bestellblatts. */
    async ausstellerLesen() {
      const snap = await db.collection("settings").doc("billing").get();
      return snap.exists ? snap.data() : null;
    },
    // Der Beleg zur unterschriebenen Bestellung (Michael 06.12.2026: "wir müssen die Unterschrift irgendwo sichern, um
    // das belegen zu können"): das Bestellblatt als PDF mit Unterschrift, Zeit, Name, Praxis, Inhalt und Preis.
    //   Storage  clients/{cid}/bestellungen/{id}.pdf   (nur Server; die Praxis-App kann dort nicht schreiben)
    //   Bestellung (modulBestellungen/{id}).beleg      Pfad, Größe und SHA-256 des PDFs: jede spätere Änderung fiele auf
    //   Mail an Pickadoc mit PDF und Unterschrift im Anhang (zweite, unabhängige Ablage), PDF auch an den Besteller.
    // Die Unterschrift selbst und der Inhalt stehen schon aus der Transaktion an der Bestellung; schlägt hier etwas
    // fehl, bleibt die Bestellung gültig und der Fehler steht im Log.
    async bestellBeleg(cid, id, b, x, { blatt, texte, probe, probeSatz }) {
      let pdf = null, sha256 = "";
      try {
        const { bestellPdf } = await import("./bestellblatt.js");
        ({ pdf, sha256 } = await bestellPdf(blatt, { id, cid, bild: x.bild, amMs: x.amMs, von: s(b.von), probe }));
        const pfad = `clients/${cid}/bestellungen/${id}.pdf`;
        if (!probe) {
          await admin.storage().bucket().file(pfad).save(pdf, { contentType: "application/pdf", resumable: false, metadata: { metadata: { bestellId: id, sha256, unterschriebenAmMs: String(x.amMs) } } });
        }
        await client(cid).collection("modulBestellungen").doc(id).set({ beleg: { pfad: probe ? "" : pfad, sha256, bytes: pdf.length, amMs: x.amMs }, unterschriebenAufGeraet: s(x.geraet) }, { merge: true });
      } catch (e) {
        console.warn("[einrichtung] Bestell-Beleg (PDF) fehlgeschlagen:", e?.message || e);
      }
      try {
        const { listAccounts } = await import("../../mail/accounts.js");
        const { sendMail } = await import("../../mail/mailbox.js");
        const { DEMO_MANDANT } = await import("../../demo/tor.js");
        const konto = (await listAccounts(DEMO_MANDANT).catch(() => [])).find((k) => k.id);
        if (!konto) return;
        const { intern, kunde, betreff } = texte;
        const praxis = s(b.praxis) || cid;
        const pickadoc = (process.env.DEMO_LEAD_MAIL || "info@pickadoc.de").trim();
        const vor = probe ? "[TEST] " : "";
        const beleg = pdf ? [{ filename: `bestellung-${id}.pdf`, content: pdf.toString("base64") }] : [];
        const anhang = [...beleg, { filename: `unterschrift-${id}.png`, content: String(x.bild).slice("data:image/png;base64,".length) }];
        const pruef = sha256 ? `\n\nBeleg: bestellung-${id}.pdf, SHA-256 ${sha256}` : "";
        await sendMail(DEMO_MANDANT, konto.id, { to: [pickadoc], subject: `${vor}Bestellt mit Unterschrift: ${betreff} bei ${praxis}`, text: (probe ? `${probeSatz}\n\n` : "") + intern + pruef, attachments: anhang });
        if (b.email) await sendMail(DEMO_MANDANT, konto.id, { to: [probe ? pickadoc : b.email], subject: `${vor}Ihre Bestellung: ${betreff}`, text: (probe ? `PROBE, ginge an ${b.email}:\n\n` : "") + kunde, attachments: beleg });
      } catch (e) {
        console.warn("[einrichtung] Bestell-Mail fehlgeschlagen:", e?.message || e);
      }
    },
    // Video-Credits mit Finger-Unterschrift (credits.js, Michael 06.12.2026: "ja Video-Credits bestellen sollte auch
    // gehen"). Nach der Unterschrift in EINER Transaktion:
    //   creditKaeufe/{bestellId}    zaehlt sofort zum Vorrat. Dieselbe Sammlung schreibt die Plattform nach einer
    //                               bezahlten Credit-Rechnung (creditKauf.ts onCreditRechnungBezahlt); App und
    //                               Monatslauf zaehlen alle Eintraege mit paidAt (creditsService.getPurchasedUntil).
    //   zusatzAntraege/{bestellId}  angenommene einmalige Rechnungsposition, "vorgemerkt": der Monatslauf der Plattform
    //                               setzt sie genau einmal auf die naechste Monatsrechnung (customerBillingService.ts
    //                               zusatzPositionen) und beendet sie danach. Sichtbar im Superuser, Wunschfunktionen.
    // Beides zusammen oder gar nicht: ohne die Rechnungsposition waeren die Credits verschenkt.
    // Notaus/Probe: MAS_BESTELLEN_PROBE=1 (nichts gutschreiben, nichts vormerken, Mails nur mit [TEST] an Pickadoc).
    async creditBestellungAbschliessen(cid, id, x) {
      const probe = process.env.MAS_BESTELLEN_PROBE === "1";
      const { creditBestellMailTexte, creditBezeichnung, creditBestellKarte } = await import("./credits.js");
      const bref = client(cid).collection("modulBestellungen").doc(id);
      const ref = client(cid).collection("settings").doc("billing");
      const kref = client(cid).collection("creditKaeufe").doc(id);
      const zref = client(cid).collection("zusatzAntraege").doc(id);
      const aus = await db.runTransaction(async (tx) => {
        const b = (await tx.get(bref)).data();
        const billing = (await tx.get(ref)).data() || {};
        if (!b) throw new Error("bestellung_fehlt");
        if (b.status !== "wartet") return { b, doppelt: true };
        if (billing.gesperrt === true) throw new Error("praxis_gesperrt");
        const credits = Math.max(0, Math.round(Number(b.credits) || 0));
        const preis = Math.round((Number(b.preis) || 0) * 100) / 100;
        if (!credits || !preis) throw new Error("bestellung_fehlt");
        if (!probe) {
          const jetzt = new Date(x.amMs);
          const text = creditBezeichnung(credits);
          tx.set(kref, { credits, paidAt: jetzt, createdAt: jetzt, matchedBy: "clara-unterschrift", bestellId: id, amountNet: preis, gebuchtVon: s(b.userId) });
          tx.set(zref, {
            id, clientId: cid, locationId: "", praxisName: s(b.praxis), titel: text,
            beschreibung: `Über Clara bestellt und auf dem Handy unterschrieben von ${s(b.von) || "unbekannt"} am ${x.tag}. Bestellung ${id}.`,
            nutzen: "", kontaktEmail: s(b.email), gestelltVon: { uid: s(b.userId), email: s(b.email) },
            status: "angenommen", erstelltAm: jetzt, aktualisiertAm: jetzt, quelle: "clara",
            antwort: { stellungnahme: "Video-Credits, bestellt über Clara mit Unterschrift.", umsetzbar: true, betragNetto: preis, abrechnungsart: "einmalig", von: "clara", am: jetzt },
            entscheidung: { art: "angenommen", bemerkung: "Finger-Unterschrift auf dem Handy", von: s(b.userId), am: jetzt },
            rechnungsposition: { status: "vorgemerkt", bezeichnung: text.slice(0, 120), betragNetto: preis, abrechnungsart: "einmalig", vorgemerktAm: jetzt },
          });
        }
        tx.set(bref, { status: "unterschrieben", unterschrift: x.bild, unterschriebenAmMs: x.amMs, unterschriebenVon: b.userId, gutgeschrieben: probe ? 0 : credits }, { merge: true });
        return { b, credits, doppelt: false };
      });
      if (aus.doppelt) return { credits: 0 };
      const fertig = { ...aus.b, id };
      await this.bestellBeleg(cid, id, fertig, x, {
        blatt: creditBestellKarte(fertig).blatt, texte: creditBestellMailTexte(fertig, { cid, unterschriebenAmMs: x.amMs }),
        probe, probeSatz: "PROBE: nichts gutgeschrieben, nichts abrechnen.",
      });
      return { credits: aus.credits };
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
    // Credits wie die Plattform seit 12/2026 (creditsService.ts, creditPolicy.ts buildMonthlyCreditSummary): 250
    // Frei-Credits einmalig je Praxis + bezahlte Pakete (creditKaeufe) - Verbrauch seit 01.12.2026 vor diesem Monat,
    // dazu Superuser-Gutschriften (creditGrants) nur fuer diesen Monat. Verbrauch = fertige Videos.
    async creditsStand(cid) {
      const { creditRegeln, creditVorrat, CREDITS_EINMALIG_AB_MS } = await import("./credits.js");
      const jetzt = new Date();
      const t = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit" }).format(jetzt).slice(0, 7);
      const [jahr, monat] = t.split("-").map(Number);
      const start = Date.UTC(jahr, monat - 1, 1) - 2 * 3600000, ende = new Date(Date.UTC(jahr, monat, 1));
      const ms = (x) => (x && typeof x.toDate === "function" ? x.toDate().getTime() : x ? new Date(x).getTime() || 0 : 0);
      const [gs, vids, grants, kaeufe] = await Promise.all([
        db.collection("settings").doc("global").get(),
        client(cid).collection("clonRVideos").where("createdAt", ">=", new Date(Math.min(start, CREDITS_EINMALIG_AB_MS))).where("createdAt", "<", ende).get(),
        client(cid).collection("creditGrants").where("month", "==", t).get(),
        client(cid).collection("creditKaeufe").where("paidAt", "<", ende).get(),
      ]);
      const regeln = creditRegeln(gs.data());
      const fertig = vids.docs.map((x) => x.data() || {}).filter((v) => v.status === "finished").map((v) => ({ am: ms(v.createdAt), credits: Math.max(0, Number(v.credits) || 0) }));
      const verbraucht = fertig.filter((v) => v.am >= start).reduce((n, v) => n + v.credits, 0);
      const vorher = fertig.filter((v) => v.am >= CREDITS_EINMALIG_AB_MS && v.am < start).reduce((n, v) => n + v.credits, 0);
      const gekauft = kaeufe.docs.reduce((n, x) => n + Math.max(0, Number(x.data()?.credits) || 0), 0);
      const gutschrift = grants.docs.reduce((n, x) => n + Math.max(0, Number(x.data()?.credits) || 0), 0);
      const v = creditVorrat({ freiEinmalig: regeln.freiEinmalig, gekauft, vorher, gutschrift, verbraucht });
      return { uebrig: v.uebrig, freiUebrig: v.uebrig, verbraucht, gekauft, euroJeCredit: regeln.euroJeCredit, jeVierSek: regeln.jeVierSek };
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
