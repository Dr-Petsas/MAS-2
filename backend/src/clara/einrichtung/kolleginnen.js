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
import { hauptStandort, istJa, s } from "./basis.js";
import { UNTERSCHRIFT_MAX, UNTERSCHRIFT_MIN } from "./profil.js";
import { euro } from "./bestellen.js";
import { bestellRahmen, blattAus, zusageSatz } from "./bestellblatt.js";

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
export function sperreAktiv(cid, billing, env = process.env, jetzt = new Date()) {
  const schalter = s(env.MAS_KOLLEGINNEN_SPERRE);
  if (schalter === "aus") return false;
  if (schalter.split(",").map(s).filter(Boolean).includes(s(cid))) return true;
  if (probeOhne(cid, env, jetzt).size) return true;
  return tarifVon(billing) === "kolleginnen";
}

/**
 * Test-Schalter fuer eine Praxis, die schon alles gebucht hat (Michael 06.12.2026: er will die Bestellung in der eigenen
 * Praxis am Handy ausprobieren): MAS_KOLLEGINNEN_PROBE_OHNE="<clientId>:<kollegin>[+<kollegin>]@<Ende als ISO-Zeit>".
 * Bis zum Ende gilt die genannte Kollegin dort fuer Clara als nicht gebucht, und die Sperre greift in dieser Praxis.
 * Wirkt nur im Probe-Modus (MAS_BESTELLEN_PROBE=1, es wird nichts gebucht oder berechnet) und nur mit gueltigem Ende:
 * so kann der Schalter nicht versehentlich stehen bleiben. An den Buchungen der Praxis aendert er nichts.
 */
export function probeOhne(cid, env = process.env, jetzt = new Date()) {
  const leer = new Set();
  if (s(env.MAS_BESTELLEN_PROBE) !== "1") return leer;
  for (const eintrag of s(env.MAS_KOLLEGINNEN_PROBE_OHNE).split(";").map(s).filter(Boolean)) {
    const [vorn, ende] = eintrag.split("@").map(s);
    const trenn = vorn.indexOf(":");
    if (trenn < 1 || vorn.slice(0, trenn) !== s(cid)) continue;
    const bis = Date.parse(ende || "");
    if (!Number.isFinite(bis) || jetzt.getTime() >= bis) continue;
    return new Set(vorn.slice(trenn + 1).split("+").map(s).filter(istKolleginId));
  }
  return leer;
}

const behandlerText = (n) => `${n} ${n === 1 ? "Behandler" : "Behandler"}`;

/** Wie die Plattform beim Nachbuchen rechnet: bis zum 20. anteilig ab heute, danach ist der Rest des Monats frei. */
export function abrechnungSatz(tag) {
  return Number(s(tag).slice(8, 10)) <= NACHBUCHEN_ANTEILIG_BIS_TAG
    ? "Berechnet wird anteilig ab heute mit der nächsten Monatsrechnung."
    : "Der Rest dieses Monats ist frei, berechnet wird ab dem nächsten Monat mit der Monatsrechnung.";
}

/**
 * Kostenfreie Testphase einer Praxis (Michael 07.12.2026, Thaler: "6 monatliche kostenfreie MAS-Testphase ... aktivieren
 * und 6 Monate zum Preis von 0", "0 € nur für Neubuchungen ... bei Thaler auch nur", bis 31.05.2027, kostenpflichtig ab
 * 01.06.2027). Steht an der Praxis als settings/billing.kolleginnenTestphase = { bis: "JJJJ-MM-TT" }; ohne das Feld
 * gibt es keine Testphase. Sie gilt nur fuer Kolleginnen, die in dieser Zeit NEU bestellt werden: was die Praxis schon
 * hat, bleibt auf der Rechnung, wie es ist. Nach der Unterschrift bekommt die neue Kollegin festpreis 0 (das Feld kennt
 * die Abrechnung der Plattform) und festpreisBis = Ende der Testphase.
 * ACHTUNG: festpreisBis wertet die Plattform noch nicht aus. Bis das dort eingebaut ist, muss der Festpreis zum Ende
 * der Testphase im Superuser von Hand herausgenommen werden, sonst bleibt es bei 0 €.
 */
export function testphaseVon(billing, tag = heuteIso()) {
  const bis = s(billing?.kolleginnenTestphase?.bis);
  if (bis.length !== 10 || Number.isNaN(Date.parse(`${bis}T00:00:00Z`)) || s(tag) > bis) return null;
  const ab = new Date(Date.parse(`${bis}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return { bis, ab };
}
/** Satz zur Abrechnung in der Testphase, mit dem Preis danach. */
export function testphaseSatz(tp, summe) {
  return `In eurer kostenfreien Testphase bis zum ${datumDe(tp.bis)} wird dafür nichts berechnet. Ab dem ${datumDe(tp.ab)} sind es ${euro(summe)} netto im Monat.`;
}
/** Was nach der Unterschrift zusaetzlich an die Buchung kommt, wenn die Bestellung in der Testphase liegt; sonst nichts. */
export function testphaseBuchung(b, tag) {
  const bis = s(b?.testphaseBis);
  return bis && s(tag) <= bis ? { festpreis: 0, festpreisBehandler: Number(b.behandler) || 1, festpreisBis: bis } : {};
}
const tpAus = (b) => (s(b?.testphaseBis) ? testphaseVon({ kolleginnenTestphase: { bis: b.testphaseBis } }, s(b.tag) || undefined) : null);

const und = (liste) => (liste.length <= 1 ? liste.join("") : `${liste.slice(0, -1).join(", ")} und ${liste[liste.length - 1]}`);
const beiBehandlern = (n) => (n === 1 ? "1 Behandler" : `${n} Behandlern`);
const TZ = "Europe/Berlin";
const datumDe = (iso) => (s(iso).length >= 10 ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : "");
const uhrDe = (ms) => new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

/**
 * Posten einer Bestellung (Michael 06.12.2026: "sie muss Behandler zaehlen und Preise aufaddieren koennen"):
 * je Kollegin der Monatspreis fuer die Behandlerzahl der Praxis, dazu die Summe.
 */
export function bestellPosten(ids, behandler) {
  const posten = ids.map((id) => ({ id, name: KOLLEGINNEN[id].name, aufgabe: KOLLEGINNEN[id].aufgabe, preis: kolleginPreis(id, behandler) }));
  return { posten, summe: r2(posten.reduce((x, p) => x + p.preis, 0)) };
}

/** Rechnungsempfaenger wie die Plattform (customerBillingService.ts): abweichender Empfaenger vor den Praxisdaten. */
export function rechnungAnAus(billing, standort) {
  const rec = billing?.invoiceRecipient || {};
  return {
    name: s(rec.recipientName) || s(standort?.name),
    street: s(rec.street) || s(standort?.street),
    zipCity: s(rec.zipCity) || [standort?.postalCode, standort?.city].map(s).filter(Boolean).join(" "),
  };
}

const postenZeile = (p) => ({ level: "info", icon: "person", text: `${p.name} · ${p.aufgabe}: ${euro(p.preis)} netto im Monat` });
const summenText = (summe, behandler, mehrere) => `${mehrere ? "Zusammen " : ""}${euro(summe)} netto im Monat für ${behandlerText(behandler)}`;

/** Karte fuer den Flipscreen (Handy-App, karten.js-Schema): das Angebot, noch nichts bestellt. */
export function kolleginKarte(ids, { behandler, tag, admin = true, testphase = null }) {
  const { posten, summe } = bestellPosten(ids, behandler);
  const eine = posten.length === 1 ? KOLLEGINNEN[posten[0].id] : null;
  return {
    kind: "kollegin", kollegin: posten[0].id, stand: "angebot", tag: "Noch nicht im Team",
    title: eine ? `${eine.name} · ${eine.aufgabe}` : und(posten.map((p) => p.name)),
    subtitle: eine ? eine.rolle : `${posten.length} Kolleginnen`,
    heading: "Freischalten",
    items: [
      ...(eine ? [] : posten.map(postenZeile)),
      ...(testphase ? [{ level: "ok", icon: "euro", text: `Testphase: 0,00 € bis ${datumDe(testphase.bis)}` }] : []),
      { level: "info", icon: "euro", text: `${testphase ? `Ab ${datumDe(testphase.ab)}: ` : ""}${summenText(summe, behandler, !eine)}` },
      ...(testphase ? [] : [{ level: "info", icon: "calendar", text: abrechnungSatz(tag) }]),
      { level: "info", icon: "doc", text: testphase ? "Mit deiner Unterschrift auf dem Handy" : "Auf die Monatsrechnung, mit deiner Unterschrift auf dem Handy" },
      ...posten.map((p) => ({ level: "info", icon: "person", text: `Mehr über ${p.name}`, href: KOLLEGINNEN[p.id].seite })),
    ],
    footer: admin ? "Sag „Ja“, dann kommt die Bestellung zum Unterschreiben" : "Freischalten kann nur ein Admin eurer Praxis",
  };
}

/**
 * Das Bestellblatt auf dem Flipscreen (Michael 06.12.2026: "bei Ja kommt die Bestellung, der Preis, Datum, Name auf
 * den Flipscreen, Rechnung an Dr. xyz, und das muss mit einer Finger-Unterschrift bestaetigt werden").
 * offen=true oeffnet auf dem Handy das Unterschriftfeld (call.html pfOeffnen); `blatt` ist der Inhalt dafuer.
 * Nach der Unterschrift ersetzt das Handy die Karte durch die fertige (fertig=true).
 */
export function bestellKarte(b, { fertig = false } = {}) {
  const posten = b.kolleginnen || [];
  const mehrere = posten.length > 1;
  const an = [b.rechnungAn?.name, b.rechnungAn?.street, b.rechnungAn?.zipCity].map(s).filter(Boolean).join(", ");
  const tp = tpAus(b);
  const abrechnung = tp ? testphaseSatz(tp, b.summe) : abrechnungSatz(b.tag);
  const fest = [
    ...(tp ? [{ level: "ok", icon: "euro", text: `Testphase: 0,00 € bis ${datumDe(tp.bis)}` }] : []),
    ...posten.map(tp ? (p) => ({ level: "info", icon: "person", text: `${p.name} · ${p.aufgabe}: ab ${datumDe(tp.ab)} ${euro(p.preis)} netto im Monat` }) : postenZeile),
    ...(mehrere ? [{ level: "info", icon: "euro", text: summenText(b.summe, b.behandler, true) }] : [{ level: "info", icon: "euro", text: `Für ${behandlerText(b.behandler)}` }]),
    { level: "info", icon: "calendar", text: abrechnung },
    ...(an ? [{ level: "info", icon: "doc", text: `Rechnung an ${an}` }] : []),
  ];
  if (fertig) {
    const wann = b.unterschriebenAmMs ? ` am ${datumDe(heuteIso(new Date(b.unterschriebenAmMs)))} um ${uhrDe(b.unterschriebenAmMs)} Uhr` : "";
    // Probelauf (MAS_BESTELLEN_PROBE, steht an der Bestellung): die Karte darf nichts als freigeschaltet melden.
    const probe = b.probe === true;
    return {
      kind: "bestellung_unterschrift", bestellId: s(b.id), offen: false, tag: probe ? "Probelauf" : "Neu im Team", title: "Bestellung",
      subtitle: `vom ${datumDe(b.tag)}`, heading: probe ? "Unterschrieben (Probelauf)" : "Unterschrieben und freigeschaltet",
      items: [
        probe
          ? { level: "warn", icon: "clock", text: `Probelauf: ${und(posten.map((p) => p.name))} ${mehrere ? "sind" : "ist"} nicht freigeschaltet, es wird nichts berechnet` }
          : { level: "ok", icon: "check", text: `${und(posten.map((p) => p.name))} ${mehrere ? "sind" : "ist"} ab sofort in eurem Team` },
        { level: "ok", icon: "doc", text: `Unterschrieben${wann}${b.von ? ` von ${b.von}` : ""}` },
        ...fest,
        ...(probe ? [] : [{ level: "info", icon: "mail", text: "Bestätigung kommt per E-Mail" }]),
      ],
      footer: "Bestellt per Clara, mit Unterschrift",
    };
  }
  return {
    kind: "bestellung_unterschrift", bestellId: s(b.id), offen: true, tag: "Bitte unterschreiben", title: "Bestellung",
    subtitle: `vom ${datumDe(b.tag)}`, heading: "Verbindliche Bestellung",
    items: [...fest, ...(b.von ? [{ level: "info", icon: "person", text: `Bestellt von ${b.von}` }] : [])],
    footer: "Antippen, um mit dem Finger zu unterschreiben",
    blatt: blattAus(b, {
      posten: posten.map((p) => (tp
        ? { titel: `${p.name} · ${p.aufgabe}`, preis: euro(0), klein: `bis ${datumDe(tp.bis)}, danach ${euro(p.preis)} netto im Monat` }
        : { titel: `${p.name} · ${p.aufgabe}`, preis: euro(p.preis), klein: "netto im Monat" })),
      summe: tp
        ? { titel: `Ab ${datumDe(tp.ab)} für ${behandlerText(b.behandler)}`, preis: euro(b.summe), klein: "netto im Monat, zuzüglich Umsatzsteuer" }
        : { titel: `Summe für ${behandlerText(b.behandler)}`, preis: euro(b.summe), klein: "netto im Monat" },
      netto: tp ? 0 : b.summe, takt: "im Monat",
      bedingungen: [abrechnung],
      erfolg: `${und(posten.map((p) => p.name))} ${mehrere ? "sind" : "ist"} damit sofort freigeschaltet.`,
    }),
  };
}

/**
 * Was das Handy nach der Unterschrift feiert (Michael 06.12.2026: "es fehlt noch eine Bestaetigung der Bestellung ...
 * eine Animation wie auf der Homepage, wenn jemand ins Team kommt, aber im Flipscreen-Design"). Rein, damit testbar:
 * wer neu dazukommt, wer schon im Team ist (fuer den Kreis um Clara), und ob es nur ein Probelauf war.
 */
export function feierAus(b, status = {}) {
  const probe = b?.probe === true;
  if (s(b?.art) === "credits") return { art: "credits", probe, credits: Number(b.credits) || 0 };
  const neu = (b?.kolleginnen || []).filter((p) => istKolleginId(p?.id)).map((p) => ({ id: p.id, name: KOLLEGINNEN[p.id].name, rolle: KOLLEGINNEN[p.id].rolle }));
  if (!neu.length) return null;
  const neuIds = new Set(neu.map((k) => k.id));
  const team = KOLLEGIN_IDS.filter((id) => id !== "clara" && !neuIds.has(id) && status[id]?.gebucht).map((id) => ({ id, name: KOLLEGINNEN[id].name }));
  return { art: "kolleginnen", probe, neu, team };
}

async function lage(cid, d) {
  const [billing, kalender] = await Promise.all([d.billingLesen(cid), d.alleKalender(cid)]);
  const status = kolleginnenStatus(billing, kalender);
  for (const id of probeOhne(cid)) status[id] = { gebucht: false, quelle: null };
  const behandler = zaehleBehandler(kalender, billing?.behandlerAusgenommen || []);
  return { billing: billing || {}, kalender, status, behandler };
}

/**
 * Behandlerzahl fuer ein Preisangebot, gezaehlt wie auf dem Bestellblatt und der Rechnung. Laesst sich das gerade nicht
 * lesen, zaehlen die Aerzte der Praxis; verbindlich ist ohnehin erst der Preis in der Vorschau und auf dem Bestellblatt.
 */
export async function behandlerFuerPreis(cid, d) {
  try {
    return (await lage(cid, d)).behandler;
  } catch {
    const alle = d?.mitarbeiter ? await d.mitarbeiter(cid).catch(() => []) : [];
    return alle.filter((u) => s(u.role) === "doctor").length || 1;
  }
}

const FACH_NAMEN = { gynaekologie: "Gynäkologie", dermatologie: "Dermatologie", allgemeinmedizin: "Allgemeinmedizin", orthopaedie: "Orthopädie", paediatrie: "Kinderheilkunde" };

/**
 * Was fuer eine Praxis ist das? Michael 07.12.2026: Blessing (Hautarzt) und Ruether (Frauenaerztin) bekommen Clara;
 * ihr Grundtext sagt "Zahnarztpraxis". Clara V8 bekommt die Tatsache mit dem Team-Stand. Ohne Angabe: Zahnarztpraxis
 * (wie bisher, derselbe Default wie bei Lena). `name` nur fuer Nicht-Zahnarztpraxen.
 */
export function praxisart(fachrichtung) {
  const roh = s(fachrichtung);
  const klein = roh.toLowerCase();
  if (!klein || ["zahn", "dental", "kfo", "kiefer", "mkg", "oralchir", "parodont", "prophyl"].some((w) => klein.includes(w))) return { zahn: true };
  return { zahn: false, name: FACH_NAMEN[klein] || roh.charAt(0).toUpperCase() + roh.slice(1) };
}

/** Praxen, in denen die iPad-Apps gesperrte Kolleginnen ausgrauen: Thaler, Blessing. */
export const IPAD_SPERRE_PRAXEN = ["7tTnJZfJkb801r2rmYed", "UUJnPzoYPa4yYyzcaGlm"];

/**
 * Kolleginnen, deren Faehigkeiten Clara in dieser Praxis sperrt: Sperre aktiv (sperreAktiv) und nicht gebucht.
 * Dieselbe Regel wie fuer Clara, damit die iPad-App dasselbe zeigt (Michael 07.12.2026: "Kannst du Dokumente sperren
 * vorübergehend", Thaler und Blessing). Ohne Sperre: leere Liste, Bestandspraxen merken nichts.
 */
export async function gesperrteKolleginnen(cid, d, env = process.env) {
  // Michael 07.12.2026: "Beide aber nur Thaler und Blessing" (Rüther nicht). Liste per MAS_IPAD_SPERRE_PRAXEN
  // ueberschreibbar ("aus" = nirgends).
  const liste = s(env.MAS_IPAD_SPERRE_PRAXEN) || IPAD_SPERRE_PRAXEN.join(",");
  if (liste === "aus" || !liste.split(",").map(s).includes(s(cid))) return [];
  const { billing, status } = await lage(cid, d);
  if (!sperreAktiv(cid, billing)) return [];
  return KOLLEGIN_IDS.filter((id) => !status[id].gebucht);
}

/**
 * aktion "kolleginnen": wer ist im Team, wer nicht, mit Preis. Clara V8 liest es beim Gespraechsbeginn und sperrt danach
 * Faehigkeiten nicht gebuchter Kolleginnen (nur wenn `sperre`). Lesen darf jeder.
 */
export async function kolleginnenStand(cid, body, d) {
  const [{ billing, status, behandler }, fach] = await Promise.all([
    lage(cid, d),
    d.fachrichtung ? Promise.resolve().then(() => d.fachrichtung(cid)).catch(() => "") : "",
  ]);
  const sperre = sperreAktiv(cid, billing);
  const team = Object.fromEntries(KOLLEGIN_IDS.map((id) => [id, status[id].gebucht]));
  const liste = KOLLEGIN_IDS.map((id) => ({ id, name: KOLLEGINNEN[id].name, aufgabe: KOLLEGINNEN[id].aufgabe, rolle: KOLLEGINNEN[id].rolle, gebucht: team[id], preis: kolleginPreis(id, behandler) }));
  const dabei = liste.filter((k) => k.gebucht).map((k) => k.name);
  // Mit Preis: ohne ihn im Satz nannte das Modell am 06.12.2026 in der Probe einmal einen erfundenen ("299 Euro").
  const fehlt = liste.filter((k) => !k.gebucht).map((k) => `${k.name} (${k.aufgabe}, ${euro(k.preis)})`);
  // Preisfrage zu bestimmten Kolleginnen ("was kostet Marie"), ohne Bestellwunsch: nur Preis und ob sie dabei ist.
  const gefragt = kolleginIdsAus(body).filter(istKolleginId).map((id) => liste.find((k) => k.id === id));
  const sagen = gefragt.length
    ? gefragt.map((k) => `${k.name} kostet für eure Praxis ${euro(k.preis)} netto im Monat bei ${beiBehandlern(behandler)}. ${k.name} ist ${k.gebucht ? "schon" : "noch nicht"} in eurem Team.`).join(" ")
    : `Im Team sind ${dabei.join(", ") || "noch keine Kolleginnen"}.${fehlt.length ? ` Noch nicht dabei: ${fehlt.join(", ")}. Die Preise gelten netto im Monat bei ${beiBehandlern(behandler)}.` : ""}`;
  // Clara fragt nach einer Bestellung am Handy nach, ob noch eine Unterschrift aussteht (nur dann, kostet einen Lesezugriff).
  let wartet;
  if (body?.mitBestellungen === true && d.bestellungenSeit) {
    const jetzt = Date.now();
    const alle = await d.bestellungenSeit(cid, jetzt - BESTELLUNG_GILT_MS).catch(() => null);
    if (alle) wartet = alle.filter((b) => b && b.status === "wartet" && jetzt - (Number(b.amMs) || 0) <= BESTELLUNG_GILT_MS).length;
  }
  const tp = testphaseVon(billing);
  const tpSatz = tp ? ` Ihr seid bis zum ${datumDe(tp.bis)} in der kostenfreien Testphase: Kolleginnen, die ihr bis dahin neu bestellt, kosten so lange nichts, ab dem ${datumDe(tp.ab)} dann den normalen Preis.` : "";
  return { ok: true, status: "ok", sperre, tarif: tarifVon(billing), behandler, team, kolleginnen: liste, gesperrt: billing.gesperrt === true, praxisart: praxisart(fach), ...(tp ? { testphase: tp } : {}), ...(wartet === undefined ? {} : { wartet }), sagen: sagen + tpSatz };
}

/** Welche Kolleginnen meint die Bestellung? `kollegin` und dazu beliebig viele in `weitere`. */
export function kolleginIdsAus(body) {
  const roh = [body?.kollegin, ...(Array.isArray(body?.weitere) ? body.weitere : [])].map((x) => s(x).toLowerCase()).filter(Boolean);
  return [...new Set(roh)];
}

/** So lange kann eine Bestellung auf dem Handy unterschrieben werden; danach neu bei Clara bestellen. */
export const BESTELLUNG_GILT_MS = 30 * 60 * 1000;

/**
 * aktion "kollegin_freischalten" (Michael 06.12.2026, abends: "sie muss das schriftlich haben, am besten mit
 * Unterschrift auf dem Flipscreen"):
 *   ohne Ja  Preis je Kollegin fuer die Behandlerzahl, Summe, Abrechnung und die Frage (Vorschau mit Karte)
 *   mit Ja   NICHTS freigeschaltet: die Bestellung wird angelegt und liegt als Bestellblatt mit Unterschriftfeld
 *            auf dem Handy (status "unterschrift"). Freigeschaltet wird erst in bestellungUnterschreiben.
 * Nur Admin mit bekanntem Sprecher (pruefeAufrufer).
 */
export async function kolleginFreischalten(cid, body, d) {
  const ids = kolleginIdsAus(body);
  if (!ids.length || ids.some((id) => !istKolleginId(id))) {
    return { ok: false, status: "fehler", grund: "kollegin_unbekannt", sagen: `Diese Kollegin kenne ich nicht. Bei Pickadoc gibt es ${KOLLEGIN_IDS.map((x) => KOLLEGINNEN[x].name).join(", ")}.` };
  }
  const { billing, status, behandler } = await lage(cid, d);
  if (billing.gesperrt === true) return { ok: false, status: "fehler", grund: "praxis_gesperrt", sagen: "Die Praxis ist gerade gesperrt, deshalb kann ich niemanden freischalten. Bitte meldet euch bei Pickadoc." };
  const schon = ids.filter((id) => status[id].gebucht);
  const neu = ids.filter((id) => !status[id].gebucht);
  const schonSatz = schon.length ? `${und(schon.map((id) => KOLLEGINNEN[id].name))} ${schon.length > 1 ? "sind" : "ist"} schon in eurem Team.` : "";
  if (!neu.length) return { ok: true, status: "ok", kollegin: ids[0], schonDa: true, sagen: schonSatz };
  const tag = heuteIso();
  const { posten, summe } = bestellPosten(neu, behandler);
  const namen = und(posten.map((p) => p.name));
  const mehrere = posten.length > 1;
  const tp = testphaseVon(billing, tag);
  if (!istJa(body.bestaetigt)) {
    if (tp) {
      const danach = mehrere
        ? `${posten.map((p) => `${p.name} ${euro(p.preis)}`).join(", ")}, zusammen ${euro(summe)} netto im Monat bei ${beiBehandlern(behandler)}`
        : `${euro(summe)} netto im Monat bei ${beiBehandlern(behandler)}`;
      return {
        ok: true, status: "vorschau", kollegin: neu[0], kolleginnen: neu, preisMonat: summe, preisJetzt: 0, testphase: tp, behandler, erledigt: false,
        sagen: `${schonSatz ? `${schonSatz} ` : ""}Ihr seid in der kostenfreien Testphase: ${namen} ${mehrere ? "kosten" : "kostet"} euch bis zum ${datumDe(tp.bis)} nichts. `
          + `Ab dem ${datumDe(tp.ab)} ${mehrere ? "kosten sie" : "sind es"} ${danach}. ${zusageSatz()} `
          + `Soll ich dir die Bestellung für ${namen} zum Unterschreiben aufs Handy legen?`,
        card: kolleginKarte(neu, { behandler, tag, testphase: tp }),
      };
    }
    const preisSatz = mehrere
      ? `${posten.map((p) => `${p.name} kostet ${euro(p.preis)}`).join(", ")}, jeweils netto im Monat bei ${beiBehandlern(behandler)}. Zusammen sind das ${euro(summe)} netto im Monat.`
      : `${namen} kostet für eure Praxis ${euro(summe)} netto im Monat bei ${beiBehandlern(behandler)}.`;
    return {
      ok: true, status: "vorschau", kollegin: neu[0], kolleginnen: neu, preisMonat: summe, behandler, erledigt: false,
      sagen: `${schonSatz ? `${schonSatz} ` : ""}${preisSatz} ${abrechnungSatz(tag)} ${zusageSatz()} `
        + `Soll ich dir die Bestellung für ${namen} zum Unterschreiben aufs Handy legen?`,
      card: kolleginKarte(neu, { behandler, tag }),
    };
  }
  const uid = s(body.userId);
  const alle = d.mitarbeiter ? await d.mitarbeiter(cid).catch(() => []) : [];
  const ich = alle.find((u) => u.id === uid) || null;
  const von = ich ? [ich.title, ich.firstName, ich.lastName].map(s).filter(Boolean).join(" ") : s(body.sprecherName);
  const standort = d.standorte ? await hauptStandort(cid, d).catch(() => null) : null;
  const bestellung = {
    art: "kolleginnen", status: "wartet", kolleginnen: posten, summe, behandler, tag, userId: uid, von, email: s(ich?.email),
    rechnungAn: rechnungAnAus(billing, standort), praxis: s(standort?.name), ...(await bestellRahmen(d)),
    ...(tp ? { testphaseBis: tp.bis } : {}),
  };
  bestellung.id = await d.bestellungAnlegen(cid, bestellung);
  const an = s(bestellung.rechnungAn.name);
  if (tp) {
    return {
      ok: true, status: "unterschrift", kollegin: neu[0], kolleginnen: neu, bestellId: bestellung.id, erledigt: false, freigeschaltet: false,
      preisMonat: summe, preisJetzt: 0, testphase: tp, behandler,
      sagen: `Die Bestellung liegt jetzt auf deinem Handy: ${namen}, in der Testphase bis zum ${datumDe(tp.bis)} kostenfrei, ab dem ${datumDe(tp.ab)} ${mehrere ? "zusammen " : ""}${euro(summe)} netto im Monat${an ? `, Rechnung an ${an}` : ""}. `
        + `Bitte lies sie durch und unterschreib mit dem Finger. Erst mit deiner Unterschrift ${mehrere ? "sind" : "ist"} ${namen} freigeschaltet.`,
      card: bestellKarte(bestellung),
    };
  }
  return {
    ok: true, status: "unterschrift", kollegin: neu[0], kolleginnen: neu, bestellId: bestellung.id, erledigt: false, freigeschaltet: false,
    preisMonat: summe, behandler,
    sagen: `Die Bestellung liegt jetzt auf deinem Handy: ${namen} für ${mehrere ? "zusammen " : ""}${euro(summe)} netto im Monat${an ? `, Rechnung an ${an}` : ""}. `
      + `Bitte lies sie durch und unterschreib mit dem Finger. Erst mit deiner Unterschrift ${mehrere ? "sind" : "ist"} ${namen} freigeschaltet.`,
    card: bestellKarte(bestellung),
  };
}

const NEU_BESTELLEN = "Bitte bestell noch einmal bei Clara.";

/**
 * Arten von Bestellungen, die auf dem Handy unterschrieben werden. Jede Art bringt ihre Karte (Bestellblatt und
 * fertige Karte) und den Namen der Funktion in den deps mit, die nach der Unterschrift schreibt.
 * Weitere Arten melden sich selbst an (credits.js).
 */
const BESTELL_ARTEN = {};
export function bestellArt(name, { karte, abschliessen }) { BESTELL_ARTEN[name] = { karte, abschliessen }; }

/**
 * Die Finger-Unterschrift vom Handy (Route /clara/devices/profil, art "bestellung"): erst jetzt wird freigeschaltet.
 * Unterschreiben kann nur, wer die Bestellung bei Clara aufgegeben hat, und nur als Admin der Praxis. Die
 * Unterschrift wird mit der Bestellung gespeichert (clients/{id}/modulBestellungen), das Freischalten schreibt
 * dasselbe wie der Knopf in der App; damit kommt es auf die Monatsrechnung der Plattform.
 */
export async function bestellungUnterschreiben(cid, uid, eingabe, d, jetzt = Date.now()) {
  const bild = String(eingabe?.bild || "");
  const bestellId = s(eingabe?.bestellId);
  if (!s(uid)) return { ok: false, error: "kein_nutzer", message: "Dieses Handy ist keinem Pickadoc-Zugang zugeordnet." };
  if (!bestellId) return { ok: false, error: "bestellung_fehlt", message: `Diese Bestellung finde ich nicht mehr. ${NEU_BESTELLEN}` };
  if (!bild.startsWith("data:image/png;base64,") || bild.length > UNTERSCHRIFT_MAX) return { ok: false, error: "bild_ungueltig", message: "Die Unterschrift konnte nicht gelesen werden. Bitte noch einmal." };
  if (bild.length <= UNTERSCHRIFT_MIN) return { ok: false, error: "zu_kurz", message: "Die Unterschrift ist zu kurz. Bitte etwas größer unterschreiben." };
  const b = await d.bestellungLesen(cid, bestellId);
  const art = b ? BESTELL_ARTEN[s(b.art)] : null;
  if (!art) return { ok: false, error: "bestellung_fehlt", message: `Diese Bestellung finde ich nicht mehr. ${NEU_BESTELLEN}` };
  if (b.status === "unterschrieben") return { ok: true, art: "bestellung", schon: true, freigeschaltet: [], card: art.karte(b, { fertig: true }) };
  if (b.status !== "wartet" || jetzt - (Number(b.amMs) || 0) > BESTELLUNG_GILT_MS) return { ok: false, error: "abgelaufen", message: `Diese Bestellung ist abgelaufen. ${NEU_BESTELLEN}` };
  if (s(b.userId) !== s(uid)) return { ok: false, error: "nicht_besteller", message: "Unterschreiben muss, wer die Bestellung bei Clara aufgegeben hat." };
  const ich = (await d.mitarbeiter(cid)).find((u) => u.id === s(uid));
  if (!ich || ich.isAdmin !== true) return { ok: false, error: "nur_admin", message: "Unterschreiben kann nur ein Admin eurer Praxis." };
  let r;
  try {
    r = await d[art.abschliessen](cid, bestellId, { bild, amMs: jetzt, tag: heuteIso(new Date(jetzt)), geraet: s(eingabe?.geraet) });
  } catch (e) {
    if (s(e?.message) === "praxis_gesperrt") return { ok: false, error: "praxis_gesperrt", message: "Die Praxis ist gerade gesperrt. Bitte meldet euch bei Pickadoc." };
    throw e;
  }
  const fertig = { ...b, id: bestellId, status: "unterschrieben", unterschriebenAmMs: jetzt };
  // Fuer die Bestaetigung auf dem Handy: wer ist jetzt im Team. Schlaegt das Lesen fehl, bleibt die Bestellung gueltig.
  let feier = null;
  try { feier = feierAus(fertig, s(b.art) === "credits" ? {} : (await lage(cid, d)).status); } catch { feier = feierAus(fertig, {}); }
  return { ok: true, art: "bestellung", bestellId, freigeschaltet: r?.freigeschaltet || [], credits: r?.credits || 0, ...(r?.abbestellt ? { abbestellt: r.abbestellt } : {}), card: art.karte(fertig, { fertig: true }), ...(feier ? { feier } : {}) };
}
bestellArt("kolleginnen", { karte: bestellKarte, abschliessen: "bestellungAbschliessen" });

/** Mailtexte zur unterschriebenen Bestellung: an Pickadoc (mit Unterschrift im Anhang) und die Bestaetigung an den Besteller. */
export function kolleginnenBestellMailTexte(b, { cid = "", unterschriebenAmMs = 0 } = {}) {
  const posten = b.kolleginnen || [];
  const zahl = (n) => Number(n).toLocaleString("de-DE", { minimumFractionDigits: 2 });
  const an = [b.rechnungAn?.name, b.rechnungAn?.street, b.rechnungAn?.zipCity].map(s).filter(Boolean).join(", ");
  const wann = unterschriebenAmMs ? `${datumDe(heuteIso(new Date(unterschriebenAmMs)))} um ${uhrDe(unterschriebenAmMs)} Uhr` : datumDe(b.tag);
  const tp = tpAus(b);
  const zeilen = posten.map((p) => `- ${p.name} (${p.aufgabe}): ${zahl(p.preis)} € netto im Monat${tp ? ` ab ${datumDe(tp.ab)}` : ""}`);
  const kopf = [
    ...zeilen,
    `Summe: ${zahl(b.summe)} € netto im Monat für ${b.behandler} Behandler${tp ? ` ab ${datumDe(tp.ab)}` : ""}`,
    tp ? `Kostenfreie Testphase bis ${datumDe(tp.bis)}: bis dahin 0,00 €.` : abrechnungSatz(b.tag),
    an ? `Rechnung an: ${an}` : "",
  ].filter(Boolean);
  const praxis = s(b.praxis) || cid;
  const intern = [
    `${praxis} hat per Clara bestellt und auf dem Handy unterschrieben.`,
    "",
    ...kopf,
    "",
    `Bestellt und unterschrieben von ${b.von || "unbekannt"}${b.email ? ` <${b.email}>` : ""} am ${wann}.`,
    tp
      ? `Die Unterschrift hängt an. Freigeschaltet ist ab sofort, mit Festpreis 0 € im Superuser. ACHTUNG: Den Festpreis zum ${datumDe(tp.ab)} herausnehmen, sonst bleibt es bei 0 €.`
      : "Die Unterschrift hängt an. Freigeschaltet ist ab sofort, abgerechnet wird über den Monatslauf.",
    `Praxis-ID ${cid}, Bestellung ${s(b.id)}.`,
  ].join("\n");
  const namen = und(posten.map((p) => p.name));
  const kunde = [
    b.von ? `Hallo ${b.von},` : "Hallo,",
    "",
    `vielen Dank für Ihre Bestellung vom ${wann}. ${namen} ${posten.length > 1 ? "sind" : "ist"} für ${praxis} ab sofort freigeschaltet.`,
    "",
    ...kopf,
    "",
    "Ihr Pickadoc-Team",
  ].join("\n");
  return { intern, kunde, betreff: namen };
}

// --- Abbestellen (Michael 07.12.2026: "Clara muss auch abbestellen können und uns Mitteilung dazu geben") -----------
// Michael 07.12.2026: "Abbestellungen zum Monatsende", "Schriftlich. Mit flipscreen und Unterschrift", "Clara kann
// nicht abbestellt werden. Sie ist Grundausstattung".
// Andocken wie beim Freischalten: geschrieben wird genau das, was der Knopf "Abbestellen" im Superuser schreibt
// (pickadoc-platform kolleginnenPanel.tsx): settings/billing.kolleginnen.<id>.bis = letzter Tag des Monats. Die
// Kollegin laeuft bis dahin weiter, der laufende Monat wird voll berechnet (kolleginnenKatalog.ts anteilImMonat), und
// im Superuser steht "abbestellt zum ...". Zuruecknehmen geht dort mit einem Knopf.
//   ohne Ja  wer zu wann abbestellt wuerde, und die Frage
//   mit Ja   NICHTS abbestellt: das Abbestell-Blatt liegt mit Unterschriftfeld auf dem Handy (status "unterschrift").
//            Erst mit der Finger-Unterschrift (bestellungUnterschreiben, Art "abbestellung") wird `bis` gesetzt,
//            der Beleg als PDF abgelegt, Pickadoc bekommt eine Mail und die Person eine Bestaetigung.
// Nur Admin mit bekanntem Sprecher (GELD_AKTIONEN). Laeuft eine Kollegin noch ueber den alten Vertrag (Tarif
// "bestand"), gibt es kein Feld zum Beenden: dann steht sie als Wunsch auf dem Blatt, die Mail an Pickadoc sagt, dass
// von Hand beendet werden muss, und Clara sagt das so.

/** Letzter Tag des Monats zu einem Tag JJJJ-MM-TT. */
export function monatsendeIso(tag) {
  const jahr = Number(s(tag).slice(0, 4)), monat = Number(s(tag).slice(5, 7));
  const letzter = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  return `${s(tag).slice(0, 8)}${String(letzter).padStart(2, "0")}`;
}

const abPosten = (ids) => ids.map((id) => ({ id, name: KOLLEGINNEN[id].name, aufgabe: KOLLEGINNEN[id].aufgabe }));

/** Das Abbestell-Blatt auf dem Flipscreen und, nach der Unterschrift (fertig), die fertige Karte. */
export function abbestellKarte(b, { fertig = false } = {}) {
  const ab = b.abbestellen || [], wunsch = b.wunsch || [];
  const alle = [...ab, ...wunsch];
  const zum = datumDe(b.bis);
  const fest = [
    ...ab.map((p) => ({ level: "info", icon: "person", text: `${p.name} · ${p.aufgabe}: endet am ${zum}` })),
    ...wunsch.map((p) => ({ level: "info", icon: "person", text: `${p.name} · ${p.aufgabe}: Wunsch zum ${zum}, Pickadoc bestätigt` })),
    { level: "info", icon: "calendar", text: "Bis dahin bleibt alles wie gewohnt, der laufende Monat wird voll berechnet" },
  ];
  if (fertig) {
    const wann = b.unterschriebenAmMs ? ` am ${datumDe(heuteIso(new Date(b.unterschriebenAmMs)))} um ${uhrDe(b.unterschriebenAmMs)} Uhr` : "";
    const probe = b.probe === true;
    return {
      kind: "bestellung_unterschrift", zweck: "abbestellung", bestellId: s(b.id), offen: false, tag: probe ? "Probelauf" : "Abbestellt", title: "Abbestellung",
      subtitle: `vom ${datumDe(b.tag)}`, heading: probe ? "Unterschrieben (Probelauf)" : `Unterschrieben, endet am ${zum}`,
      items: [
        ...(probe ? [{ level: "warn", icon: "clock", text: "Probelauf: es wurde nichts abbestellt" }] : []),
        { level: "ok", icon: "doc", text: `Unterschrieben${wann}${b.von ? ` von ${b.von}` : ""}` },
        ...fest,
        ...(probe ? [] : [{ level: "info", icon: "mail", text: "Bestätigung kommt per E-Mail" }]),
      ],
      footer: "Abbestellt per Clara, mit Unterschrift",
    };
  }
  const blatt = blattAus({ ...b, garantie: "", widerruf: "" }, {
    posten: [
      ...ab.map((p) => ({ titel: `${p.name} · ${p.aufgabe}`, preis: `endet am ${zum}`, klein: "" })),
      ...wunsch.map((p) => ({ titel: `${p.name} · ${p.aufgabe}`, preis: `Wunsch zum ${zum}`, klein: "bisheriger Vertrag, Pickadoc bestätigt" })),
    ],
    bedingungen: ["Bis zum Enddatum bleibt alles wie gewohnt. Der laufende Monat wird noch voll berechnet."],
    erfolg: ab.length ? `${und(ab.map((p) => p.name))} ${ab.length > 1 ? "enden" : "endet"} damit am ${zum}.` : "",
  });
  return {
    kind: "bestellung_unterschrift", zweck: "abbestellung", bestellId: s(b.id), offen: true, tag: "Bitte unterschreiben", title: "Abbestellung",
    subtitle: `vom ${datumDe(b.tag)}`, heading: `Abbestellung zum ${zum}`,
    items: [...fest, ...(b.von ? [{ level: "info", icon: "person", text: `Abbestellt von ${b.von}` }] : [])],
    footer: "Antippen, um mit dem Finger zu unterschreiben",
    blatt: { ...blatt, titel: "Abbestellung", vonWort: "abbestellt von", hinweis: "Mit der Unterschrift wird verbindlich abbestellt.", namen: und(alle.map((p) => p.name)) },
  };
}
bestellArt("abbestellung", { karte: abbestellKarte, abschliessen: "abbestellungAbschliessen" });

export async function kolleginAbbestellen(cid, body, d) {
  const ids = kolleginIdsAus(body);
  if (!ids.length || ids.some((id) => !istKolleginId(id))) {
    return { ok: false, status: "fehler", grund: "kollegin_unbekannt", sagen: "Diese Kollegin kenne ich nicht. Sag mir bitte, wen du abbestellen möchtest." };
  }
  if (ids.includes("clara")) {
    return { ok: false, status: "fehler", grund: "clara_selbst", sagen: "Mich selbst kannst du nicht abbestellen, ich bin die Grundausstattung. Die anderen Kolleginnen bestelle ich dir gern ab." };
  }
  const { billing, status } = await lage(cid, d);
  const buchungen = leseBuchungen(billing);
  const name = (liste) => und(liste.map((id) => KOLLEGINNEN[id].name));
  const istSind = (liste) => (liste.length > 1 ? "sind" : "ist");
  const nichtDa = ids.filter((id) => !status[id].gebucht);
  const schonAb = ids.filter((id) => status[id].gebucht && status[id].quelle !== "bestand" && buchungen[id]?.bis);
  const alt = ids.filter((id) => status[id].gebucht && status[id].quelle === "bestand");
  const offen = ids.filter((id) => status[id].gebucht && status[id].quelle !== "bestand" && !buchungen[id]?.bis);
  const vorab = [
    nichtDa.length ? `${name(nichtDa)} ${istSind(nichtDa)} gar nicht in eurem Team.` : "",
    schonAb.length ? `${name(schonAb)} ${istSind(schonAb)} schon abbestellt, zum ${datumDe(buchungen[schonAb[0]].bis)}.` : "",
  ].filter(Boolean).join(" ");
  const gemeint = [...offen, ...alt];
  if (!gemeint.length) return { ok: true, status: "ok", kollegin: ids[0], nichtsZuTun: true, sagen: vorab };
  const tag = heuteIso();
  const bis = monatsendeIso(tag);
  if (!istJa(body.bestaetigt)) {
    const satz = offen.length
      ? `${name(offen)} ${offen.length > 1 ? "laufen" : "läuft"} dann noch bis zum ${datumDe(bis)}, dieser Monat wird noch voll berechnet. Danach kann ich das nicht mehr, was ${name(offen)} für euch ${offen.length > 1 ? "machen" : "macht"}.`
      : "";
    const altSatz = alt.length ? `${name(alt)} ${alt.length > 1 ? "laufen" : "läuft"} bei euch noch über den bisherigen Vertrag. Das beendet Pickadoc von Hand, ich gebe es mit deiner Unterschrift weiter.` : "";
    return {
      ok: true, status: "vorschau", kollegin: gemeint[0], kolleginnen: gemeint, bis, erledigt: false,
      sagen: [vorab, satz, altSatz, `Soll ich dir die Abbestellung für ${name(gemeint)} zum Unterschreiben aufs Handy legen?`].filter(Boolean).join(" "),
    };
  }
  const uid = s(body.userId);
  const alle = d.mitarbeiter ? await d.mitarbeiter(cid).catch(() => []) : [];
  const ich = alle.find((u) => u.id === uid) || null;
  const von = ich ? [ich.title, ich.firstName, ich.lastName].map(s).filter(Boolean).join(" ") : s(body.sprecherName);
  const standort = d.standorte ? await hauptStandort(cid, d).catch(() => null) : null;
  const rahmen = await bestellRahmen(d);
  const b = {
    art: "abbestellung", status: "wartet", abbestellen: abPosten(offen), wunsch: abPosten(alt), bis, tag, userId: uid, von, email: s(ich?.email),
    rechnungAn: rechnungAnAus(billing, standort), praxis: s(standort?.name), aussteller: rahmen.aussteller,
  };
  b.id = await d.bestellungAnlegen(cid, b);
  return {
    ok: true, status: "unterschrift", kollegin: gemeint[0], kolleginnen: gemeint, bestellId: b.id, bis, erledigt: false, abbestellt: false,
    sagen: `${vorab ? `${vorab} ` : ""}Die Abbestellung liegt jetzt auf deinem Handy: ${name(gemeint)} zum ${datumDe(bis)}. `
      + "Bitte lies sie durch und unterschreib mit dem Finger. Erst mit deiner Unterschrift ist abbestellt.",
    card: abbestellKarte(b),
  };
}

/** Mailtexte zur unterschriebenen Abbestellung: an Pickadoc und die Bestaetigung an die Person, die abbestellt hat. */
export function kolleginnenAbbestellMailTexte(b, { cid = "", abbestellt = null, unterschriebenAmMs = Date.now() } = {}) {
  const name = (liste) => und(liste.map((p) => s(p.name)));
  const praxis = s(b.praxis) || cid;
  const wann = `${datumDe(heuteIso(new Date(unterschriebenAmMs)))} um ${uhrDe(unterschriebenAmMs)} Uhr`;
  const ab = (b.abbestellen || []).filter((p) => !abbestellt || abbestellt.includes(p.id));
  const nicht = (b.abbestellen || []).filter((p) => abbestellt && !abbestellt.includes(p.id));
  const wunsch = b.wunsch || [];
  const ohneDoppelLeer = (zeilen) => zeilen.filter((z, i, alle) => z !== null && (z !== "" || alle[i - 1] !== "")).join("\n");
  const intern = ohneDoppelLeer([
    `${praxis} hat per Clara abbestellt und auf dem Handy unterschrieben.`,
    "",
    ab.length ? `Abbestellt zum ${datumDe(b.bis)}: ${name(ab)}. Im Superuser steht das Enddatum schon, der laufende Monat wird noch voll berechnet.` : null,
    wunsch.length ? `Bitte von Hand beenden (bisheriger Vertrag, an der Abrechnung ist nichts geändert): ${name(wunsch)} zum ${datumDe(b.bis)}.` : null,
    nicht.length ? `Nicht geändert, bitte prüfen (war beim Unterschreiben nicht mehr aktiv oder schon abbestellt): ${name(nicht)}.` : null,
    "",
    `Abbestellt und unterschrieben von ${b.von || "unbekannt"}${b.email ? ` <${b.email}>` : ""} am ${wann}.`,
    "Die Unterschrift hängt an.",
    `Praxis-ID ${cid}, Abbestellung ${s(b.id)}.`,
  ]);
  const kunde = ohneDoppelLeer([
    b.von ? `Hallo ${b.von},` : "Hallo,",
    "",
    ab.length ? `du hast am ${wann} bei Clara abbestellt und unterschrieben: ${name(ab)}, zum ${datumDe(b.bis)}. Bis dahin bleibt alles wie gewohnt, der laufende Monat wird noch voll berechnet.` : null,
    wunsch.length ? `Deinen Wunsch, ${name(wunsch)} zum ${datumDe(b.bis)} zu beenden, haben wir bekommen. Wir bestätigen dir das.` : null,
    "",
    "Wenn ihr es euch anders überlegt, reicht eine kurze Antwort auf diese Mail.",
    "",
    "Euer Pickadoc-Team",
  ]);
  const betreff = name([...(b.abbestellen || []), ...wunsch]);
  return { intern, kunde, betreff, betreffIntern: `Abbestellt mit Unterschrift: ${betreff} bei ${praxis}`, betreffKunde: `Deine Abbestellung: ${betreff}` };
}
