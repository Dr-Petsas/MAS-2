// Praxis-Einrichtung mit Clara: Teil "kolleginnen" (Michael 06.12.2026: "Clara modular nach den Bestellungen".
// Eine Praxis bucht beliebige KI-Kolleginnen. Fragt jemand Clara nach etwas einer nicht gebuchten Kollegin, sagt Clara,
// dass sie das ohne diese Kollegin nicht kann, bietet die Freischaltung an und leitet sie auf ein klares Ja ein.)
//
// Andocken statt zweiter Bestell-Logik: Katalog, Preise und "wer ist im Team" sind eine Abschrift von
// docgendaweb/shared/src/models/billing/kolleginnenKatalog.ts (pickadoc-platform, origin/main 06.12.2026), das
// Freischalten schreibt genau das, was der Knopf in der App schreibt (functions/src/services/kolleginnenService.ts,
// kolleginFreischalten): clients/{id}/settings/billing.kolleginnen.<id> = { aktiv, seit, quelle, gebuchtVon }.
// Abgerechnet wird dann vom Monatslauf der Plattform (anteilig ab heute, nach dem 20. Rest frei, kein Rabatt).
// Aendert sich der Katalog dort, muss diese Abschrift mitgezogen werden (Test: kolleginnen.test.mjs).
// Einstieg und Ueberblick: ../einrichtung.js
import { istJa, s } from "./basis.js";
import { euro } from "./bestellen.js";

/** Preise = pickadoc.ai, Stand 06.12.2026 (kolleginnenKatalog.ts KOLLEGINNEN). Netto je Monat fuer 1 Behandler. */
export const KOLLEGINNEN = {
  clara: { name: "Clara", aufgabe: "Kalender", rolle: "Ersthelferin · steuert Pickadoc per Sprache", module: ["CalendR", "SignR"], grundpreis: 199, seite: "https://pickadoc.ai/ki-team/clara.html", masModul: "supervisor" },
  bianca: { name: "Bianca", aufgabe: "Telefon", rolle: "Eingehende Anrufe und Termine", module: ["CallR"], grundpreis: 149, seite: "https://pickadoc.ai/ki-team/bianca.html" },
  lisa: { name: "Lisa", aufgabe: "Recall", rolle: "Ausgehende Anrufe, Recall und Lückenfüller", module: ["CallR", "CampaignR", "FillR"], grundpreis: 169, seite: "https://pickadoc.ai/ki-team/lisa.html" },
  nadine: { name: "Nadine", aufgabe: "Post", rolle: "Post", module: ["MailR"], grundpreis: 99, seite: "https://pickadoc.ai/ki-team/nadine.html", masModul: "post" },
  lena: { name: "Lena", aufgabe: "Doku", rolle: "Dokumentation im Sprechzimmer", module: ["ScribR"], grundpreis: 149, seite: "https://pickadoc.ai/ki-team/lena.html", masModul: "doku" },
  sophie: { name: "Sophie", aufgabe: "Abrechnung", rolle: "Heil- und Kostenpläne und Kürzungen", module: ["PlanR", "ReplyR"], grundpreis: 299, seite: "https://pickadoc.ai/ki-team/sophie.html", masModul: "abrechnung" },
  julia: { name: "Julia", aufgabe: "QM", rolle: "Qualitätsmanagement", module: ["OrdnR"], grundpreis: 99, seite: "https://pickadoc.ai/ki-team/julia.html", masModul: "qm" },
  marie: { name: "Marie", aufgabe: "Personal", rolle: "Dienstplan, Urlaub und Arbeitszeit", module: ["TimR"], grundpreis: 99, seite: "https://pickadoc.ai/ki-team/marie.html", masModul: "aze" },
  vera: { name: "Vera", aufgabe: "Videos", rolle: "Behandler-Avatare und Videos", module: ["ClonR"], grundpreis: 99, seite: "https://pickadoc.ai/ki-team/vera.html" },
  diana: { name: "Diana", aufgabe: "Marketing", rolle: "Bewertungen und Social Media", module: ["PromotR", "ReputR"], grundpreis: 169, seite: "https://pickadoc.ai/ki-team/diana.html", masModul: "videos" },
};
export const KOLLEGIN_IDS = Object.keys(KOLLEGINNEN);
export const CLARA_JE_WEITEREM_BEHANDLER = 129;
export const AUFSCHLAG_JE_WEITEREM_BEHANDLER = 0.25;
export const NACHBUCHEN_ANTEILIG_BIS_TAG = 20;
/** Apps, die eine gebuchte Kollegin oeffnet (entitlementsResolver.ts KOLLEGIN_APPS). */
export const KOLLEGIN_APPS = { clara: ["calendr", "signr"], vera: ["clonr"], bianca: ["callr"], lisa: ["callr", "campaignr"] };

const r2 = (n) => Math.round(n * 100) / 100;
export const istKolleginId = (x) => typeof x === "string" && KOLLEGIN_IDS.includes(x);

export function kolleginPreis(id, behandler) {
  const L = Math.max(1, Math.floor(Number(behandler) || 1));
  if (id === "clara") return r2(KOLLEGINNEN.clara.grundpreis + CLARA_JE_WEITEREM_BEHANDLER * (L - 1));
  return r2(KOLLEGINNEN[id].grundpreis * (1 + AUFSCHLAG_JE_WEITEREM_BEHANDLER * (L - 1)));
}

/** Behandler fuer den Preis: nicht geloescht, nicht deaktiviert, nicht intern, nicht ausgenommen. Mindestens 1. */
export function zaehleBehandler(kalender, ausgenommen = []) {
  const aus = new Set((ausgenommen || []).filter(Boolean));
  const n = (kalender || []).filter((c) => c && !c.isDeleted && !c.internal && c.license !== "disabled" && !(c.id && aus.has(c.id))).length;
  return Math.max(1, n);
}

export const tarifVon = (billing) => (billing?.tarif === "kolleginnen" ? "kolleginnen" : "bestand");

function leseBuchungen(billing) {
  const out = {};
  const roh = billing?.kolleginnen;
  if (!roh || typeof roh !== "object") return out;
  for (const [id, b] of Object.entries(roh)) {
    if (!istKolleginId(id) || !b || typeof b !== "object") continue;
    out[id] = { aktiv: b.aktiv === true, seit: typeof b.seit === "string" ? b.seit : undefined, bis: typeof b.bis === "string" ? b.bis : undefined, quelle: typeof b.quelle === "string" ? b.quelle : undefined };
  }
  return out;
}

/** Bestandstarif: was die alten Paketfelder ergeben (kolleginnenAusAltenFeldern). */
export function kolleginnenAusAltenFeldern(billing, kalender = []) {
  const an = new Set();
  if (!billing) return an;
  const calOv = billing.calendarAppOverrides || {};
  const coreCals = (kalender || []).filter((c) => c && !c.isDeleted && !c.internal && (c.license === "premium" || c.license === "custom"));
  const appAn = (calId, app) => !calId || calOv?.[calId]?.[app] !== false;
  if (coreCals.some((c) => appAn(c.id, "calendr") || appAn(c.id, "signr"))) an.add("clara");
  if (coreCals.some((c) => appAn(c.id, "clonr"))) an.add("vera");
  const loc = Object.values(billing.locationPackages || {});
  const tier = billing.subscriptions?.crew?.tier;
  const frontdesk = loc.some((l) => l?.frontdesk?.enabled === true) || tier === "telefon" || tier === "premium";
  const mas = loc.some((l) => l?.mas?.enabled === true) || tier === "premium";
  const pa = billing.practiceApps || {};
  if (frontdesk || mas) {
    if (pa.bianca !== false) an.add("bianca");
    if (pa.lisa !== false) an.add("lisa");
  }
  if (mas) {
    const mm = billing.masModules || {};
    for (const k of KOLLEGIN_IDS) {
      const key = KOLLEGINNEN[k].masModul;
      if (key && mm[key] !== false) an.add(k);
    }
  }
  return an;
}

export function heuteIso(jetzt = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(jetzt);
}

/** Wer ist heute im Team? Bestandstarif: alte Felder ODER eigene Buchung. Kolleginnen-Tarif: nur Buchungen. */
export function kolleginnenStatus(billing, kalender = [], jetzt = new Date()) {
  const tag = heuteIso(jetzt);
  const buchungen = leseBuchungen(billing);
  const alt = tarifVon(billing) === "bestand" ? kolleginnenAusAltenFeldern(billing, kalender) : new Set();
  const laeuft = (b) => !!b && b.aktiv && !(b.seit && tag < b.seit) && !(b.bis && tag > b.bis);
  const out = {};
  for (const id of KOLLEGIN_IDS) {
    const b = buchungen[id];
    if (laeuft(b)) out[id] = { gebucht: true, quelle: b.quelle || "superuser" };
    else if (alt.has(id)) out[id] = { gebucht: true, quelle: "bestand" };
    else out[id] = { gebucht: false, quelle: null };
  }
  return out;
}

/**
 * Sperrt Clara Faehigkeiten nicht gebuchter Kolleginnen? Michael 02.12.2026 (E): Bestandspraxen merken nichts.
 * Deshalb nur im Kolleginnen-Tarif, und fuer eine Testpraxis per MAS_KOLLEGINNEN_SPERRE=<clientId,...>.
 * MAS_KOLLEGINNEN_SPERRE=aus schaltet die Sperre ueberall ab (Not-Aus).
 */
export function sperreAktiv(cid, billing, env = process.env) {
  const schalter = s(env.MAS_KOLLEGINNEN_SPERRE);
  if (schalter === "aus") return false;
  if (schalter.split(",").map(s).filter(Boolean).includes(s(cid))) return true;
  return tarifVon(billing) === "kolleginnen";
}

const behandlerText = (n) => `${n} ${n === 1 ? "Behandler" : "Behandler"}`;

/** Wie die Plattform beim Nachbuchen rechnet: bis zum 20. anteilig ab heute, danach ist der Rest des Monats frei. */
export function abrechnungSatz(tag) {
  return Number(s(tag).slice(8, 10)) <= NACHBUCHEN_ANTEILIG_BIS_TAG
    ? "Berechnet wird anteilig ab heute mit der nächsten Monatsrechnung."
    : "Der Rest dieses Monats ist frei, berechnet wird ab dem nächsten Monat mit der Monatsrechnung.";
}

/** Karte fuer den Flipscreen (Handy-App, karten.js-Schema): reine Daten, gerendert von renderOverviewCard. */
export function kolleginKarte(id, { preis, behandler, tag, stand = "angebot", admin = true }) {
  const k = KOLLEGINNEN[id];
  const items = [
    { level: "info", icon: "euro", text: `${euro(preis)} netto im Monat für ${behandlerText(behandler)}` },
    { level: "info", icon: "calendar", text: abrechnungSatz(tag) },
    { level: "info", icon: "doc", text: "Bezahlung über die Monatsrechnung, kein Rabatt beim Nachbuchen" },
    { level: "info", icon: "person", text: `Mehr über ${k.name}`, href: k.seite },
  ];
  if (stand === "frei") {
    return {
      kind: "kollegin", kollegin: id, stand, tag: "Neu im Team", title: `${k.name} · ${k.aufgabe}`, subtitle: k.rolle,
      heading: "Freigeschaltet",
      items: [{ level: "ok", icon: "check", text: `${k.name} ist ab sofort in eurem Team` }, ...items.slice(0, 2),
        { level: "info", icon: "mail", text: "Bestätigung kommt per E-Mail" }],
      footer: "Freigeschaltet per Clara",
    };
  }
  return {
    kind: "kollegin", kollegin: id, stand, tag: "Noch nicht im Team", title: `${k.name} · ${k.aufgabe}`, subtitle: k.rolle,
    heading: "Freischalten", items,
    footer: admin ? "Sag „Ja“, dann schalte ich sie frei" : "Freischalten kann ein Admin oder wer die Rechnungen bezahlt",
  };
}

async function lage(cid, d) {
  const [billing, kalender] = await Promise.all([d.billingLesen(cid), d.alleKalender(cid)]);
  const status = kolleginnenStatus(billing, kalender);
  const behandler = zaehleBehandler(kalender, billing?.behandlerAusgenommen || []);
  return { billing: billing || {}, kalender, status, behandler };
}

/**
 * aktion "kolleginnen": wer ist im Team, wer nicht, mit Preis. Clara V8 liest es beim Gespraechsbeginn und sperrt danach
 * Faehigkeiten nicht gebuchter Kolleginnen (nur wenn `sperre`). Lesen darf jeder.
 */
export async function kolleginnenStand(cid, body, d) {
  const { billing, status, behandler } = await lage(cid, d);
  const sperre = sperreAktiv(cid, billing);
  const team = Object.fromEntries(KOLLEGIN_IDS.map((id) => [id, status[id].gebucht]));
  const liste = KOLLEGIN_IDS.map((id) => ({ id, name: KOLLEGINNEN[id].name, aufgabe: KOLLEGINNEN[id].aufgabe, rolle: KOLLEGINNEN[id].rolle, gebucht: team[id], preis: kolleginPreis(id, behandler) }));
  const dabei = liste.filter((k) => k.gebucht).map((k) => k.name);
  const fehlt = liste.filter((k) => !k.gebucht).map((k) => `${k.name} (${k.aufgabe})`);
  const sagen = `Im Team sind ${dabei.join(", ") || "noch keine Kolleginnen"}.${fehlt.length ? ` Noch nicht dabei: ${fehlt.join(", ")}.` : ""}`;
  return { ok: true, status: "ok", sperre, tarif: tarifVon(billing), behandler, team, kolleginnen: liste, gesperrt: billing.gesperrt === true, sagen };
}

/**
 * aktion "kollegin_freischalten": ohne Ja Preis, Abrechnung und Frage (Vorschau mit Karte), mit Ja freigeschaltet wie
 * der Knopf in der App. Nur Admin mit bekanntem Sprecher (pruefeAufrufer, wie modul_bestellen).
 */
export async function kolleginFreischalten(cid, body, d) {
  const id = s(body.kollegin).toLowerCase();
  if (!istKolleginId(id)) {
    return { ok: false, status: "fehler", grund: "kollegin_unbekannt", sagen: `Diese Kollegin kenne ich nicht. Bei Pickadoc gibt es ${KOLLEGIN_IDS.map((x) => KOLLEGINNEN[x].name).join(", ")}.` };
  }
  const k = KOLLEGINNEN[id];
  const { billing, status, behandler } = await lage(cid, d);
  if (billing.gesperrt === true) return { ok: false, status: "fehler", grund: "praxis_gesperrt", sagen: "Die Praxis ist gerade gesperrt, deshalb kann ich niemanden freischalten. Bitte meldet euch bei Pickadoc." };
  if (status[id].gebucht) return { ok: true, status: "ok", kollegin: id, schonDa: true, sagen: `${k.name} ist schon in eurem Team.` };
  const tag = heuteIso();
  const preis = kolleginPreis(id, behandler);
  if (!istJa(body.bestaetigt)) {
    return {
      ok: true, status: "vorschau", kollegin: id, preisMonat: preis, behandler, erledigt: false,
      sagen: `${k.name} kostet für eure Praxis ${euro(preis)} netto im Monat bei ${behandlerText(behandler)}. `
        + `Sie ist sofort im Team. ${abrechnungSatz(tag)} Soll ich ${k.name} verbindlich freischalten?`,
      card: kolleginKarte(id, { preis, behandler, tag }),
    };
  }
  const alle = d.mitarbeiter ? await d.mitarbeiter(cid).catch(() => []) : [];
  const ich = alle.find((u) => u.id === s(body.userId)) || null;
  const von = ich ? [ich.title, ich.firstName, ich.lastName].map(s).filter(Boolean).join(" ") : s(body.sprecherName);
  const r = await d.kolleginFreischalten(cid, { id, name: k.name, aufgabe: k.aufgabe, tag, preis, behandler, userId: s(body.userId), von, email: s(ich?.email) });
  if (r && r.schonDa) return { ok: true, status: "ok", kollegin: id, schonDa: true, sagen: `${k.name} ist schon in eurem Team.` };
  return {
    ok: true, status: "ok", kollegin: id, freigeschaltet: true, erledigt: true, preisMonat: preis, behandler,
    sagen: `Erledigt: ${k.name} ist ab sofort in eurem Team. ${abrechnungSatz(tag)} Die Bestätigung kommt per E-Mail.`,
    card: kolleginKarte(id, { preis, behandler, tag, stand: "frei" }),
  };
}

/** Mailtexte zur Freischaltung: wie die App an Pickadoc, dazu die Bestaetigung an den Besteller. */
export function freischaltMailTexte({ praxis, name, aufgabe, tag, preis, behandler, von, email, cid }) {
  const anteilig = Number(s(tag).slice(8, 10)) <= NACHBUCHEN_ANTEILIG_BIS_TAG ? "anteilig ab heute" : "Rest des Monats frei";
  const intern = `${praxis} hat ${name} (${aufgabe}) am ${tag} per Clara freigeschaltet. `
    + `${Number(preis).toLocaleString("de-DE", { minimumFractionDigits: 2 })} € netto im Monat für ${behandler} Behandler, ${anteilig}. `
    + `Bestellt von ${von || "unbekannt"}${email ? ` <${email}>` : ""}. Praxis-ID ${cid}.`;
  const kunde = [
    von ? `Hallo ${von},` : "Hallo,",
    "",
    `vielen Dank für Ihre Bestellung. ${name} (${aufgabe}) ist für ${praxis} ab sofort freigeschaltet.`,
    `Preis: ${euro(preis)} netto im Monat für ${behandler} Behandler.`,
    abrechnungSatz(tag),
    "",
    "Ihr Pickadoc-Team",
  ].join("\n");
  return { intern, kunde };
}
