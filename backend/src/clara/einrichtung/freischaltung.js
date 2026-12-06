// Praxis-Einrichtung mit Clara: Teil "freischaltung" (Michael 04.12.2026: "Einrichtung modular halten",
// "Clara muss wissen, was gebucht wird. Nachbuchende muessen erkannt werden ab Freistellung des Moduls").
// Was gebucht ist, rechnet Clara genau wie die Plattform (docgendaweb/shared/src/models/billing/entitlementsResolver.ts,
// resolvePickadocAccess, plus Testabo aus trialService.ts): Billing-Pakete, Behandler-Lizenzen, Superuser-Schalter.
// Laesst sich nichts lesen, gilt alles als gebucht: niemand wird durch einen Lesefehler ausgesperrt.
// Einstieg und Ueberblick: ../einrichtung.js
import { KOLLEGIN_APPS, kolleginnenStatus } from "./kolleginnen.js";

/** Aktion -> App. Fehlt eine Aktion hier, gehoert sie zu den Grundlagen (Praxis, Team, Zimmer, Foto, Unterschrift). */
export const AKTION_APP = {
  sprechzeiten: "calendr", besuchsgruende: "calendr", benachrichtigungen: "calendr",
  clonr: "clonr", clonr_foto: "clonr", clonr_stimme: "clonr", clonr_videos: "clonr",
};

/** Zusatzmodul (module.js) -> App. */
export const MODUL_APP = { dokumente: "signr", clonr: "clonr", telefon: "callr", selfcheckin: "selfcheckin" };

export const APPS = ["calendr", "signr", "clonr", "callr", "campaignr", "selfcheckin"];
export const APP_NAME = { calendr: "CalendR", signr: "SignR", clonr: "ClonR", callr: "das Telefon-Modul", campaignr: "CampaignR", selfcheckin: "Self-Check-in" };
const gross = (x) => x.charAt(0).toUpperCase() + x.slice(1);
const alleAn = () => Object.fromEntries(APPS.map((a) => [a, true]));

function zeitMs(x) {
  if (!x) return NaN;
  if (typeof x.toDate === "function") return x.toDate().getTime();
  if (typeof x._seconds === "number") return x._seconds * 1000;
  if (typeof x.seconds === "number") return x.seconds * 1000;
  return new Date(x).getTime();
}

/**
 * Gebuchte Apps einer Praxis am Standort, wie die Plattform sie freischaltet. Rein, damit testbar.
 * billing = clients/{id}/settings/billing, kalender = Kalender des Standorts, client = clients/{id}.
 */
export function gebuchtAus({ billing = null, kalender = [], client = null, standort = null, locationId = "", jetzt = Date.now() }) {
  // Testabo (trialService.getTrialInfo): laeuft es, ist alles frei.
  if (client && client.trialReleased !== true) {
    const ende = zeitMs(client.trialEndsAt);
    if (Number.isFinite(ende) && jetzt <= ende) return alleAn();
  }
  const useBilling = !!(billing && billing.useEntitlements && billing.source !== "legacy");
  const aktiv = (kalender || []).filter((c) => !c.isDeleted && c.license !== "disabled");
  const lizenzLegacy = () => aktiv.filter((c) => !c.internal && ["premium", "custom", "basic"].includes(c.license)).map((c) => c.id).filter(Boolean);

  // Behandler-Lizenzen (resolveCoreAssignments)
  let zugeordnet = lizenzLegacy();
  const core = billing?.subscriptions?.core;
  if (useBilling && core) {
    const gepflegt = core.enabled || (core.licenseCount ?? 0) > 0 || (core.assignedCalendarIds ?? []).filter(Boolean).length > 0;
    if (gepflegt) {
      const gekauft = core.enabled ? Math.max(0, Number(core.licenseCount) || 0) : 0;
      zugeordnet = (core.assignedCalendarIds ?? []).filter(Boolean);
      if (!zugeordnet.length && gekauft > 0) zugeordnet = lizenzLegacy().slice(0, gekauft);
    }
  }
  const zuSet = new Set(zugeordnet);
  const coreKal = aktiv.filter((c) => !c.internal && c.id && zuSet.has(c.id));

  // Standort-Pakete (resolveLocationPackages)
  const loc = billing?.locationPackages?.[locationId] || {};
  const crew = billing?.subscriptions?.crew?.tier ?? "none";
  const sci = billing?.subscriptions?.selfcheckin;
  const frontdesk = loc.frontdesk?.enabled === true || crew === "telefon" || crew === "premium" || client?.features?.hasRecaller === true;
  const mas = loc.mas?.enabled === true || crew === "premium";
  const selfcheckin = loc.selfcheckin?.enabled === true || (sci?.enabled === true && (sci.stationCount ?? 0) > 0);

  const ueber = billing?.appOverrides || {};
  const kalUeber = billing?.calendarAppOverrides || {};
  const pa = billing?.practiceApps || {};
  const praxisAus = { callr: pa.bianca === false && pa.lisa === false, campaignr: pa.campaignr === false, selfcheckin: pa.selfcheckin === false };
  const apps = {};
  for (const app of APPS) {
    const brauchtCore = app === "signr" || app === "clonr";
    const mitApp = brauchtCore ? coreKal.filter((c) => kalUeber[c.id]?.[app] !== false) : coreKal;
    let an = app === "calendr" ? aktiv.length > 0
      : brauchtCore ? mitApp.length > 0
      : app === "selfcheckin" ? selfcheckin || frontdesk
      : frontdesk || mas;
    if (ueber[app] === true) an = true;
    else if (ueber[app] === false) an = false;
    else {
      if (brauchtCore && coreKal.length > 0 && mitApp.length === 0) an = false;
      if (an && praxisAus[app]) an = false;
    }
    apps[app] = an;
  }
  if (!useBilling && standort?.features?.hasDocuments !== false && !apps.signr && ueber.signr === undefined) {
    if (coreKal.length || aktiv.some((c) => !c.internal && c.license !== "free")) apps.signr = true;
  }
  // KI-Kolleginnen (06.12.2026, wie entitlementsResolver.ts): eigene Buchungen oeffnen zusaetzlich ihre Apps,
  // ein expliziter Superuser-Schalter (appOverrides false) hat Vorrang. Ohne Buchungen (Bestand) aendert sich nichts.
  if (billing && billing.gesperrt !== true) {
    const status = kolleginnenStatus(billing, kalender, new Date(jetzt));
    for (const [id, st] of Object.entries(status)) {
      if (!st.gebucht || st.quelle === "bestand") continue;
      for (const app of KOLLEGIN_APPS[id] || []) if (ueber[app] !== false) apps[app] = true;
    }
  }
  // Eine neue Praxis hat beim ersten Gespraech oft noch keinen Kalender: CalendR gehoert zum Grundpaket.
  if (!aktiv.length && ueber.calendr !== false) apps.calendr = true;
  return apps;
}

/** Gebuchte Apps aus den Daten (deps.gebucht). Ohne Lese-Moeglichkeit oder bei Fehler: alles gebucht. */
export async function appsLesen(cid, lid, d) {
  if (!d?.gebucht) return alleAn();
  try {
    const x = await d.gebucht(cid, lid);
    return { ...alleAn(), ...Object.fromEntries(Object.entries(x || {}).map(([k, v]) => [k, v !== false])) };
  } catch {
    return alleAn();
  }
}

export function nichtGebuchtSatz(app) {
  return `${gross(APP_NAME[app] || app)} ist für eure Praxis nicht gebucht. Wenn du es nutzen möchtest, hilft dir das Pickadoc-Team gern weiter.`;
}

/** Ist die App zur Aktion nicht gebucht, die Antwort fuer Clara; sonst null. */
export async function nichtGebucht(cid, aktion, d, lid = "") {
  const app = AKTION_APP[aktion] || (APPS.includes(aktion) ? aktion : "");
  if (!app || !d?.gebucht) return null;
  const apps = await appsLesen(cid, lid, d);
  if (apps[app]) return null;
  // Bestellbar (bestellen.js): Clara bietet es mit Preis an, statt aufs Team zu verweisen.
  const { angebotSatz } = await import("./bestellen.js");
  const aerzte = d.mitarbeiter ? (await d.mitarbeiter(cid).catch(() => [])).filter((u) => u.role === "doctor").length || 1 : 1;
  const angebot = angebotSatz(app, aerzte);
  return { ok: false, status: "nicht_gebucht", grund: "app_aus", app, bestellbar: !!angebot, sagen: angebot || nichtGebuchtSatz(app) };
}
