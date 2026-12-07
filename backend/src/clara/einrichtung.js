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

import { team } from "./einrichtung/team.js";
import { mitWissen } from "./einrichtung/wissen.js";
import { EINRICHTUNG_KENNUNG, ZURUECK_MS, hauptStandort, kurz, s } from "./einrichtung/basis.js";
import { BN_VORGABE, benachrichtigungen } from "./einrichtung/benachrichtigungen.js";
import { besuchsgruende } from "./einrichtung/besuchsgruende.js";
import { clonrMein, clonrMeinStand } from "./einrichtung/clonr.js";
import { stand } from "./einrichtung/cockpit.js";
import { firestoreDeps } from "./einrichtung/deps.js";
import { nichtGebucht } from "./einrichtung/freischaltung.js";
import { modulBestellen } from "./einrichtung/bestellen.js";
import { kolleginAbbestellen, kolleginFreischalten, kolleginnenStand } from "./einrichtung/kolleginnen.js";
import { bestellStand } from "./einrichtung/bestellstand.js";
import { creditsBestellen, creditsStandSagen } from "./einrichtung/credits.js";
import { erstGrundlagen, modul } from "./einrichtung/module.js";
import { fachgruppe, mitarbeiter, praxis, praxisRoh, praxisVonMerken } from "./einrichtung/praxis.js";
import { CLONR_FOTO_MAX, FOTO_MAX, PROFIL_ARTEN, STIMME_MAX, STIMME_MIN_S, UNTERSCHRIFT_MAX, UNTERSCHRIFT_MIN, aufsHandy, profilKarte, wavSekunden } from "./einrichtung/profil.js";
import { sprechzeiten } from "./einrichtung/sprechzeiten.js";
import { zimmer } from "./einrichtung/zimmer.js";
export * from "./einrichtung/basis.js";
export * from "./einrichtung/benachrichtigungen.js";
export * from "./einrichtung/bestellen.js";
export * from "./einrichtung/besuchsgruende.js";
export * from "./einrichtung/clonr.js";
export * from "./einrichtung/cockpit.js";
export * from "./einrichtung/deps.js";
export * from "./einrichtung/freischaltung.js";
export * from "./einrichtung/kolleginnen.js";
export * from "./einrichtung/credits.js";
export * from "./einrichtung/bestellblatt.js";
export * from "./einrichtung/bestellstand.js";
export * from "./einrichtung/melden.js";
export * from "./einrichtung/module.js";
export * from "./einrichtung/wissen.js";
export * from "./einrichtung/team.js";
export * from "./einrichtung/praxis.js";
export * from "./einrichtung/profil.js";
export * from "./einrichtung/sprechzeiten.js";
export * from "./einrichtung/zimmer.js";

/** Speichern vom gekoppelten Handy. Prueft Art und Bild; schreibt nur beim Nutzer `uid`. */
export async function profilSpeichern(cid, uid, eingabe, deps) {
  const d = deps || (await firestoreDeps());
  const art = s(eingabe?.art);
  const bild = String(eingabe?.bild || "");
  if (!PROFIL_ARTEN[art]) return { ok: false, error: "art_unbekannt" };
  if (!s(uid)) return { ok: false, error: "kein_nutzer", message: "Dieses Handy ist keinem Pickadoc-Zugang zugeordnet." };
  const ich = (await d.mitarbeiter(cid)).find((u) => u.id === s(uid));
  if (!ich) return { ok: false, error: "kein_nutzer", message: "Dein Zugang ist in dieser Praxis nicht zu finden." };
  const aus = art.startsWith("clonr") ? await nichtGebucht(cid, "clonr", d) : null;
  if (aus) return { ok: false, error: "nicht_gebucht", message: aus.sagen };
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
    if (!m.kalender) return { ok: false, error: "kein_kalender", message: "Für ClonR brauchst du einen eigenen Kalender." };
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

export const EINRICHTUNG_AKTIONEN = ["stand", "praxis", "fachgruppe", "mitarbeiter", "sprechzeiten", "zimmer", "foto", "unterschrift", "besuchsgruende", "benachrichtigungen", "modul", "modul_bestellen", "kolleginnen", "kollegin_freischalten", "kollegin_abbestellen", "bestellung_stand", "credits", "credits_bestellen", "clonr", "clonr_foto", "clonr_stimme", "clonr_videos", "team"];
/** Persoenliche Ebene: jeder fuer sich selbst, ohne Admin-Recht, aber nur mit bekanntem Sprecher. */
export const PERSOENLICH = new Set(["sprechzeiten", "zimmer", "foto", "unterschrift", "clonr", "clonr_foto", "clonr_stimme", "clonr_videos"]);

/** Kosten Geld oder nennen Betraege: nur Admin oder wer die Kontogewalt hat, immer mit bekanntem Sprecher. */
export const GELD_AKTIONEN = new Set(["modul_bestellen", "kollegin_freischalten", "kollegin_abbestellen", "bestellung_stand", "credits_bestellen"]);
// Michael 06.12.2026, 19:50 ("nur admin"): bestellen und freischalten darf nur ein Admin. Den Bestell-Stand mit
// Betraegen hoert ausserdem, wer die Kontogewalt hat (zahlender Kunde der Praxis).
export const KONTOGEWALT_AKTIONEN = new Set(["bestellung_stand"]);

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
export function pruefeAufrufer({ auth, herkunft, aktion, operator = null, nutzer = null, kontogewalt = false }) {
  const a = auth || {};
  const liest = s(aktion) === "stand" || s(aktion) === "modul" || s(aktion) === "team" || s(aktion) === "kolleginnen" || s(aktion) === "credits";
  const fuerMich = PERSOENLICH.has(s(aktion));
  const nameVon = (n) => (n ? [n.title, n.firstName, n.lastName].map(s).filter(Boolean).join(" ") : "");
  // Bestellen und Kolleginnen freischalten kosten Geld: nur ein bekannter Sprecher mit Admin-Recht
  // (wie der Knopf in der App, kolleginnenService.ts darfFreischalten).
  // Michael 06.12.2026: freischalten "nur admin"; `kontogewalt` (zahlender Kunde) zaehlt nur fuer KONTOGEWALT_AKTIONEN.
  if (GELD_AKTIONEN.has(s(aktion))) {
    const uid = a.kind === "user" ? s(a.userId) : s(operator?.userId);
    const admin = (a.kind === "user" ? (a.isAdmin || a.superUser) : nutzer?.isAdmin === true) || (kontogewalt === true && !!uid && KONTOGEWALT_AKTIONEN.has(s(aktion)));
    if (!uid || (a.kind !== "user" && !nutzer)) return { ok: false, grund: "sprecher_unbekannt" };
    if (!admin) return { ok: false, grund: "nur_admin" };
    if (a.kind !== "user" && !["service", "anon", "public"].includes(a.kind)) return { ok: false, grund: "anmeldung_noetig" };
    if ((a.kind === "anon" || a.kind === "public") && herkunft !== "lokal") return { ok: false, grund: "anmeldung_noetig" };
    return { ok: true, userId: uid, sprecherName: nameVon(nutzer) || kurz(operator?.name, 80) };
  }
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

/** Einstieg: jede Antwort traegt das Wissen zur Aktion (wofuer, wie) als context fuer Clara (wissen.js). */
export async function einrichtung(cid, body, opts = {}) {
  return mitWissen(s(body?.aktion), await einrichtungAusfuehren(cid, body, opts));
}

async function einrichtungAusfuehren(cid, body, { deps, mitUndo } = {}) {
  const b = body && typeof body === "object" ? body : {};
  const aktion = s(b.aktion);
  if (!EINRICHTUNG_AKTIONEN.includes(aktion)) {
    return { ok: false, status: "fehler", grund: "aktion_unbekannt", sagen: "Das kann ich bei der Einrichtung noch nicht." };
  }
  const d = deps || (await firestoreDeps());
  const undo = mitUndo || (await import("./rueckgaengig.js")).mitUndo;
  if (aktion === "stand") return stand(cid, b, d);
  if (aktion === "modul") return modul(cid, b, d);
  if (aktion === "team") return team(cid, b, d);
  if (aktion === "kolleginnen") return kolleginnenStand(cid, b, d);
  if (aktion === "kollegin_freischalten") return kolleginFreischalten(cid, b, d);
  if (aktion === "kollegin_abbestellen") return kolleginAbbestellen(cid, b, d);
  if (aktion === "bestellung_stand") return bestellStand(cid, b, d);
  if (aktion === "credits") return creditsStandSagen(cid, b, d);
  if (aktion === "credits_bestellen") return creditsBestellen(cid, b, d);
  if (aktion === "modul_bestellen") {
    return modulBestellen(cid, b, d, {
      weiter: s(b.modul) === "clonr" ? async () => (await erstGrundlagen(cid, b, d, "clonr")) || clonrMein(cid, { ...b, aktion: "clonr" }, d) : null,
      // Bestellt wird die Kollegin, zu der das Modul gehoert: Bestellblatt mit Unterschrift, nichts wird hier frei.
      kollegin: (id) => kolleginFreischalten(cid, { ...b, kollegin: id, weitere: [] }, d),
    });
  }
  const aus = await nichtGebucht(cid, aktion, d);
  if (aus) return aus;
  if (aktion === "clonr") return (await erstGrundlagen(cid, b, d, "clonr")) || clonrMein(cid, b, d);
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
