// Praxis-Einrichtung mit Clara: Teil "melden" (Michael 04.12.2026: "das mit IT klaeren waere mega, wenn sie das mit
// einer E-Mail an info@ verknuepft und wir das mitkriegen"). Haengt die Einrichtung an etwas, das Clara nicht selbst
// loesen kann (Zugang fehlt oder ist deaktiviert, kein Standort, interner Fehler), geht eine Mail an das Pickadoc-Team,
// und Clara sagt das ehrlich. Hoechstens eine Mail je Praxis und Grund pro Stunde.
// Einstieg und Ueberblick: ../einrichtung.js
import { s } from "./basis.js";

/** Gruende, die das Team klaeren muss. */
export const MELDEN_GRUENDE = {
  sprecher_unbekannt: "Handy keinem Zugang zugeordnet",
  zugang_deaktiviert: "Zugang des Sprechers ist deaktiviert",
  kein_standort: "Praxis hat keinen Standort",
  intern: "Interner Fehler in der Einrichtung",
};
export const GEMELDET_SATZ = "Ich habe das an das Pickadoc-Team gemeldet, die kümmern sich darum.";

const zuletzt = new Map();
const SPERRE_MS = 60 * 60 * 1000;

/** Ob fuer diese Praxis und diesen Grund jetzt gemeldet wird (Sperre gegen Mail-Flut). Rein bis auf die Uhr. */
export function sollMelden(cid, grund, jetzt = Date.now()) {
  if (!MELDEN_GRUENDE[grund]) return false;
  const k = `${cid}|${grund}`;
  if (zuletzt.has(k) && jetzt - zuletzt.get(k) < SPERRE_MS) return false;
  zuletzt.set(k, jetzt);
  return true;
}

export function meldeText({ cid, praxis, grund, aktion, sprecher, userId, geraet, wann, detail }) {
  return [
    `Clara braucht Hilfe bei der Einrichtung: ${MELDEN_GRUENDE[grund] || grund}`,
    "",
    `Praxis:    ${praxis || "-"} (${cid})`,
    `Sprecher:  ${sprecher || "unbekannt"}${userId ? ` (Nutzer ${userId})` : ""}`,
    `Gerät:     ${geraet || "-"}`,
    `Aktion:    ${aktion || "-"}`,
    `Zeitpunkt: ${wann}`,
    detail ? `Detail:    ${detail}` : "",
    "",
    "Clara hat dem Arzt gesagt, dass das Pickadoc-Team sich darum kümmert.",
  ].filter((z) => z !== "").join("\n");
}

/** Mail ans Team ueber das Nadine-Postfach (wie Demo-Leads). Fehler werden nur geloggt. */
export async function teamMelden(info) {
  try {
    const { listAccounts } = await import("../../mail/accounts.js");
    const { sendMail } = await import("../../mail/mailbox.js");
    const { DEMO_MANDANT } = await import("../../demo/tor.js");
    const konto = (await listAccounts(DEMO_MANDANT).catch(() => [])).find((k) => k.id);
    if (!konto) return false;
    const an = (process.env.DEMO_LEAD_MAIL || "info@pickadoc.de").trim();
    const wann = new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" });
    await sendMail(DEMO_MANDANT, konto.id, {
      to: [an],
      subject: `Clara braucht Hilfe: ${MELDEN_GRUENDE[info.grund] || info.grund} (${s(info.praxis) || info.cid})`,
      text: meldeText({ ...info, wann }),
    });
    return true;
  } catch (e) {
    console.warn("[einrichtung] Meldung ans Team fehlgeschlagen:", e?.message || e);
    return false;
  }
}

/** Sprecher ist bekannt, aber nicht unter den aktiven Mitarbeitern: deaktiviert oder fehlt ganz. */
export async function zugangFehlt(cid, uid, d) {
  const roh = d.nutzerLesen ? await d.nutzerLesen(cid, uid).catch(() => null) : null;
  if (roh && roh.isEnabled === false) {
    return { ok: false, status: "fehler", grund: "zugang_deaktiviert", sagen: "Dein Zugang ist in dieser Praxis deaktiviert, deshalb kann ich das gerade nicht für dich einrichten." };
  }
  return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich finde deinen Zugang in dieser Praxis nicht." };
}
