// Praxis-Einrichtung mit Clara: Teil "freischaltung" (Michael 04.12.2026: "Einrichtung modular halten").
// Jede Aktion gehoert zu einer App aus dem Billing (src/entitlements.js). Ist die App fuer die Praxis
// ausdruecklich aus, zeigt das Cockpit den Bereich nicht und Clara richtet ihn nicht ein.
// Wie ueberall bei Pickadoc: ohne ausdrueckliches "aus" ist eine App AN (keine zahlende Praxis wird ausgesperrt).
// Einstieg und Ueberblick: ../einrichtung.js

/** Aktion -> App-Id im Billing. Fehlt eine Aktion hier, gehoert sie zum Kern (Praxis, Team, Zimmer, Foto, Unterschrift). */
export const AKTION_APP = {
  fachgruppe: "calendr", sprechzeiten: "calendr", besuchsgruende: "calendr", benachrichtigungen: "calendr",
  clonr: "clonr", clonr_foto: "clonr", clonr_stimme: "clonr", clonr_videos: "clonr",
};

/** Zusatzmodul (module.js) -> App-Id. */
export const MODUL_APP = { dokumente: "signr", clonr: "clonr", telefon: "callr", selfcheckin: "selfcheckin" };

const gross = (x) => x.charAt(0).toUpperCase() + x.slice(1);
export const APP_NAME = { calendr: "CalendR", clonr: "ClonR", signr: "SignR", callr: "das Telefon-Modul", selfcheckin: "Self-Check-in" };

/** Freischaltung aller Apps, die die Einrichtung kennt. Ohne Lese-Moeglichkeit (Tests, Fehler): alles an. */
export async function appsLesen(cid, lid, d) {
  const ids = [...new Set([...Object.values(AKTION_APP), ...Object.values(MODUL_APP)])];
  if (!d?.freigeschaltet) return Object.fromEntries(ids.map((id) => [id, true]));
  const werte = await Promise.all(ids.map((id) => d.freigeschaltet(cid, id, lid).then((x) => x !== false).catch(() => true)));
  return Object.fromEntries(ids.map((id, i) => [id, werte[i]]));
}

/** Ist die App zur Aktion aus, die Antwort fuer Clara; sonst null. */
export async function nichtGebucht(cid, aktion, d, lid = "") {
  const app = AKTION_APP[aktion];
  if (!app || !d?.freigeschaltet) return null;
  const an = await d.freigeschaltet(cid, app, lid).then((x) => x !== false).catch(() => true);
  if (an) return null;
  return {
    ok: false, status: "nicht_gebucht", grund: "app_aus", app,
    sagen: `${gross(APP_NAME[app])} ist für Ihre Praxis nicht gebucht. Wenn Sie es nutzen möchten, hilft Ihnen Ihr Pickadoc-Team gern weiter.`,
  };
}
