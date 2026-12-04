// Praxis-Einrichtung mit Clara: Teil "benachrichtigungen" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { hauptStandort, istJa, s } from "./basis.js";

// ── Benachrichtigungen (Praxis-Ebene, 04.12.2026) ────────────────────────────
// Wie notificationsPage.tsx: locations/{lid}.notificationsSettings. Fehlende Felder haben die Vorgaben des Modells.

export const ERINNERUNG_STUNDEN = [1, 2, 4, 12, 24, 48];
export const BN_VORGABE = {
  confirmationSmsEnabled: true, firstReminderEnabled: true, firstReminderHoursBefore: 24, secondReminderEnabled: false, secondReminderHoursBefore: 2,
  recallSmsEnabled: true, successorSmsEnabled: true, ratingEmailEnabled: true, ratingSmsEnabled: true, useCustomSenderName: false, customSenderName: "",
  reminderSmsEnabled: true,
};
// Clara-Feld -> Firestore-Feld
export const BN_FELDER = {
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

export const stundenText = (h) => (h === 1 ? "1 Stunde vorher" : `${h} Stunden vorher`);

export function benachrichtigungenKarte(stand, patch = {}, { vorschau = false, praxisName = "" } = {}) {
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

export async function benachrichtigungen(cid, body, d, { mitUndo }) {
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
