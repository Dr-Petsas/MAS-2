// Praxis-Einrichtung mit Clara: Teil "bestellstand" (Michael 06.12.2026: "der gesamte Bestellprozess bis zur Freigabe
// soll von Clara ueberwacht und gesteuert werden. Sie soll auch das Konto bei Echtzeitzahlungen ueberpruefen koennen").
//
// Andocken statt neu bauen: Rechnungen, Zahlungsabgleich und Freischaltung nach Zahlung macht die Plattform
// (pickadoc-platform functions: bestellung.ts, creditKauf.ts, banking.ts, bankUeberwachung.ts). Clara LIEST hier nur,
// was die Plattform dazu festhaelt, und sagt es an:
//   customerInvoices (clientId)      offene und bezahlte Rechnungen der Praxis (Bestellung, Credits, Monatsrechnung)
//   settings/banking.ueberwachung    wann die Bank-Ueberwachung das Konto zuletzt geprueft hat
//   settings/billing.kolleginnen     wer seit wann im Team ist
//   modulBestellungen (letzte 30 Tage) Bestellungen bei Clara: wartet noch auf die Finger-Unterschrift, oder ist
//                                    unterschrieben (Kolleginnen, Video-Credits)
// Kein Bankabruf von hier, kein Kontostand, keine Umsaetze: nur "Rechnung als bezahlt erkannt" (wie
// zahlungStatusFuerPraxis: "Nur Bankdaten, nie ein Kontostand"). Betraege hoert nur, wer freischalten darf.
// Einstieg und Ueberblick: ../einrichtung.js
import { s } from "./basis.js";
import { euro } from "./bestellen.js";
import { BESTELLUNG_GILT_MS, KOLLEGINNEN, KOLLEGIN_IDS } from "./kolleginnen.js";

const TZ = "Europe/Berlin";
const tagDe = (ms) => (ms ? new Date(ms).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: TZ }) : "");
const uhrDe = (ms) => (ms ? new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: TZ }) : "");
const isoDe = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(s(iso)) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.` : "");
const WOFUER = { bestellung: "eure Bestellung", creditKauf: "Video-Credits", billingRun: "die Monatsrechnung", hardwareForm: "Hardware" };
const NEU_TAGE = 30;
// So lange nach der Unterschrift bestaetigt Clara die Bestellung ausdruecklich ("Willkommen im Team").
const FRISCH_MS = 30 * 60 * 1000;
const und = (namen) => (namen.length > 1 ? `${namen.slice(0, -1).join(", ")} und ${namen[namen.length - 1]}` : namen[0] || "");
const zahl = (n) => Number(n).toLocaleString("de-DE");

/** Rein, damit testbar: aus den gelesenen Daten Stand, Satz und Karte. */
export function bestellStandAus({ rechnungen = [], bank = null, billing = null, bestellungen = [], jetzt = Date.now() }) {
  const offen = rechnungen.filter((r) => r.status !== "paid" && r.status !== "cancelled" && r.status !== "storniert")
    .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  const bezahlt = rechnungen.filter((r) => r.status === "paid" && r.paidAtMs && jetzt - r.paidAtMs < NEU_TAGE * 86400000)
    .sort((a, b) => b.paidAtMs - a.paidAtMs);
  const heute = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(jetzt));
  const grenze = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(jetzt - NEU_TAGE * 86400000));
  const neu = KOLLEGIN_IDS.map((id) => ({ id, b: billing?.kolleginnen?.[id] }))
    .filter((x) => x.b && x.b.aktiv === true && s(x.b.seit) >= grenze && s(x.b.seit) <= heute && ["clara", "app"].includes(s(x.b.quelle)))
    .map((x) => ({ id: x.id, name: KOLLEGINNEN[x.id].name, seit: s(x.b.seit), quelle: s(x.b.quelle) }));

  // Bank-Ueberwachung: laeuft nur, solange eine Bestellung auf Zahlung wartet (bankUeberwachung.ts).
  const ue = bank || {};
  const geprueft = ue.an && ue.status === "ok" && ue.letzterAbrufMs ? `Das Konto wurde zuletzt am ${tagDe(ue.letzterAbrufMs)} um ${uhrDe(ue.letzterAbrufMs)} Uhr geprüft.` : "";
  const pausiert = ue.an === false || ["tan_noetig", "pin_falsch", "gestoert"].includes(s(ue.status));

  const saetze = [];
  const items = [];
  // Eben unterschrieben (Michael 06.12.2026: "es fehlt noch eine Bestaetigung der Bestellung ... im Gespraech"): Clara
  // bestaetigt es als Erstes. Im Probelauf (probe steht an der Bestellung) ist nichts freigeschaltet: das sagt sie dann.
  const frisch = bestellungen.filter((b) => b && ["kolleginnen", "credits", "abbestellung"].includes(b.art) && b.status === "unterschrieben" && jetzt - (Number(b.unterschriebenAmMs) || 0) < FRISCH_MS)
    .sort((a, b) => (b.unterschriebenAmMs || 0) - (a.unterschriebenAmMs || 0)).slice(0, 1);
  const begruesst = new Set();
  for (const b of frisch) {
    if (b.art === "abbestellung") {
      // Abbestellung (kolleginnen.js, 07.12.2026): zum Monatsende, bis dahin laeuft alles weiter.
      const weg = und([...(b.abbestellen || []), ...(b.wunsch || [])].map((p) => s(p.name)).filter(Boolean));
      if (!weg) continue;
      const zum = isoDe(b.bis);
      if (b.probe === true) {
        saetze.push(`Deine Unterschrift ist angekommen. Das war ein Probelauf: ${weg} ist nicht abbestellt.`);
        items.push({ level: "warn", icon: "clock", text: `Probelauf: Abbestellung ${weg} unterschrieben, nichts geändert` });
      } else {
        const nurWunsch = !(b.abbestellen || []).length;
        saetze.push(nurWunsch
          ? `Deine Unterschrift ist da. Den Wunsch, ${weg} zum ${zum} zu beenden, hat Pickadoc bekommen und bestätigt ihn euch.`
          : `Deine Unterschrift ist da. ${weg} ist zum ${zum} abbestellt, bis dahin bleibt alles wie gewohnt. Pickadoc weiß Bescheid, die Bestätigung kommt per E-Mail.`);
        items.push({ level: "ok", icon: "check", text: `Abbestellt zum ${zum}: ${weg}, unterschrieben um ${uhrDe(b.unterschriebenAmMs)} Uhr` });
      }
      continue;
    }
    if (b.art === "credits") {
      if (b.probe !== true) continue; // echt: der Satz "gutgeschrieben" kommt unten
      saetze.push("Deine Unterschrift ist angekommen. Das war ein Probelauf: Die Video-Credits sind nicht gutgeschrieben, und es wird nichts berechnet.");
      items.push({ level: "warn", icon: "clock", text: `Probelauf: ${zahl(b.credits)} Video-Credits unterschrieben, nichts gutgeschrieben` });
      continue;
    }
    const posten = (b.kolleginnen || []).filter((p) => s(p.name));
    const namen = und(posten.map((p) => s(p.name)));
    if (!namen) continue;
    const mehrere = posten.length > 1;
    if (b.probe === true) {
      saetze.push(`Deine Unterschrift ist angekommen. Das war ein Probelauf: ${namen} ${mehrere ? "sind" : "ist"} nicht freigeschaltet, und es wird nichts berechnet.`);
      items.push({ level: "warn", icon: "clock", text: `Probelauf: Bestellung ${namen} unterschrieben, nichts freigeschaltet` });
    } else {
      saetze.push(`Geschafft, deine Unterschrift ist da. Willkommen im Team, ${namen}! ${mehrere ? "Sie sind" : "Sie ist"} ab sofort für euch da und ${mehrere ? "kommen" : "kommt"} auf die nächste Monatsrechnung. Die Bestätigung kommt per E-Mail.`);
      items.push({ level: "ok", icon: "check", text: `Neu im Team: ${namen}, unterschrieben um ${uhrDe(b.unterschriebenAmMs)} Uhr` });
      for (const p of posten) begruesst.add(s(p.id));
    }
  }
  // Bestellung bei Clara, die noch nicht unterschrieben ist: nichts freigeschaltet, nichts berechnet.
  const wartet = bestellungen.filter((b) => b && ["kolleginnen", "credits", "abbestellung"].includes(b.art) && b.status === "wartet" && jetzt - (Number(b.amMs) || 0) <= BESTELLUNG_GILT_MS);
  for (const b of wartet.slice(0, 2)) {
    if (b.art === "abbestellung") {
      const weg = und([...(b.abbestellen || []), ...(b.wunsch || [])].map((p) => s(p.name)).filter(Boolean));
      saetze.push(`Die Abbestellung für ${weg} wartet noch auf deine Unterschrift auf dem Handy. Erst damit ist abbestellt.`);
      items.push({ level: "warn", icon: "doc", text: `Abbestellung ${weg}: Unterschrift fehlt noch` });
      continue;
    }
    if (b.art === "credits") {
      const fuer = Number(b.preis) > 0 ? ` für ${euro(b.preis)} netto` : "";
      saetze.push(`Die Bestellung über ${zahl(b.credits)} Video-Credits${fuer} wartet noch auf deine Unterschrift auf dem Handy. Erst damit sind die Credits da.`);
      items.push({ level: "warn", icon: "doc", text: `Bestellung ${zahl(b.credits)} Video-Credits: Unterschrift fehlt noch` });
      continue;
    }
    const namen = (b.kolleginnen || []).map((p) => s(p.name)).filter(Boolean).join(" und ");
    const kostet = Number(b.summe) > 0 ? `, ${euro(b.summe)} netto im Monat,` : "";
    saetze.push(`Die Bestellung für ${namen}${kostet} wartet noch auf deine Unterschrift auf dem Handy. Erst damit ist freigeschaltet.`);
    items.push({ level: "warn", icon: "doc", text: `Bestellung ${namen}: Unterschrift fehlt noch` });
  }
  // Unterschriebene Credit-Bestellungen der letzten 30 Tage: gutgeschrieben, kommen auf die Monatsrechnung.
  const creditsNeu = bestellungen.filter((b) => b && b.art === "credits" && b.probe !== true && b.status === "unterschrieben" && jetzt - (Number(b.unterschriebenAmMs) || 0) < NEU_TAGE * 86400000)
    .sort((a, b) => (b.unterschriebenAmMs || 0) - (a.unterschriebenAmMs || 0));
  for (const r of offen.slice(0, 3)) {
    const was = WOFUER[r.source] || "eine Rechnung";
    const zuNiedrig = r.zuNiedrig === true;
    saetze.push(zuNiedrig
      ? `Für ${was} ist die Rechnung ${r.invoiceNumber} über ${euro(r.amountGross)} offen. Eingegangen ist bisher nur ${euro(r.eingegangen)}, der Rest fehlt noch.`
      : `Für ${was} ist die Rechnung ${r.invoiceNumber} über ${euro(r.amountGross)}${r.createdAtMs ? ` vom ${tagDe(r.createdAtMs)}` : ""} offen. Der Zahlungseingang ist noch nicht da.`);
    items.push({ level: "ok", icon: "check", text: `Bestellt: ${was.replace(/^eure /, "")}` });
    items.push({ level: r.emailSentAtMs ? "ok" : "warn", icon: "mail", text: r.emailSentAtMs ? `Rechnung ${r.invoiceNumber} verschickt am ${tagDe(r.emailSentAtMs)}` : `Rechnung ${r.invoiceNumber} erstellt, Mail noch nicht verschickt` });
    items.push({ level: "warn", icon: "euro", text: zuNiedrig ? `Zahlung: ${euro(r.eingegangen)} von ${euro(r.amountGross)} eingegangen` : `Zahlung: ${euro(r.amountGross)} noch offen` });
    if (r.source === "bestellung" || r.source === "creditKauf") items.push({ level: "info", icon: "clock", text: r.source === "creditKauf" ? "Credits: sobald die Zahlung erkannt ist" : "Freischaltung: sobald die Zahlung erkannt ist" });
  }
  if (offen.length) {
    if (geprueft) saetze.push(geprueft);
    else if (pausiert) saetze.push("Die automatische Kontoprüfung läuft gerade nicht, das Pickadoc-Team prüft den Eingang von Hand.");
    saetze.push("Mit einer Echtzeitüberweisung und der Rechnungsnummer als Verwendungszweck geht es am schnellsten; die Bankdaten stehen auf der Rechnung.");
  }
  for (const r of bezahlt.slice(0, 2)) {
    saetze.push(`Die Rechnung ${r.invoiceNumber} über ${euro(r.amountGross)} ist am ${tagDe(r.paidAtMs)} als bezahlt erkannt.`);
    items.push({ level: "ok", icon: "euro", text: `Bezahlt: ${r.invoiceNumber}, ${euro(r.amountGross)}, am ${tagDe(r.paidAtMs)}` });
  }
  for (const k of neu) {
    if (begruesst.has(k.id)) continue; // eben schon begruesst
    saetze.push(`${k.name} ist seit dem ${isoDe(k.seit)} im Team und kommt auf die nächste Monatsrechnung.`);
    items.push({ level: "ok", icon: "person", text: `${k.name}: freigeschaltet am ${isoDe(k.seit)}, über die Monatsrechnung` });
  }
  for (const b of creditsNeu.slice(0, 2)) {
    saetze.push(`${zahl(b.credits)} Video-Credits sind seit dem ${tagDe(b.unterschriebenAmMs)} gutgeschrieben und kommen mit ${euro(b.preis)} netto auf die nächste Monatsrechnung.`);
    items.push({ level: "ok", icon: "euro", text: `${zahl(b.credits)} Video-Credits: gutgeschrieben am ${tagDe(b.unterschriebenAmMs)}, über die Monatsrechnung` });
  }
  if (!saetze.length) saetze.push("Es ist keine Bestellung offen und keine Rechnung unbezahlt.");
  const card = {
    kind: "bestellung", tag: offen.length ? "Wartet auf Zahlung" : wartet.length ? "Wartet auf Unterschrift" : "Alles erledigt", title: "Bestellungen und Rechnungen",
    subtitle: offen.length ? `${offen.length === 1 ? "Eine Rechnung" : `${offen.length} Rechnungen`} offen` : wartet.length ? "Unterschrift fehlt noch" : "Nichts offen",
    heading: "Stand", items: items.length ? items : [{ level: "ok", icon: "check", text: "Keine offene Bestellung, keine offene Rechnung" }],
    footer: geprueft ? `Konto zuletzt geprüft ${uhrDe(ue.letzterAbrufMs)} Uhr` : "",
  };
  return { offen, bezahlt, neu, wartet, creditsNeu, frisch, sagen: saetze.join(" "), card };
}

/** aktion "bestellung_stand": was ist bestellt, welche Rechnung ist offen, ist die Zahlung erkannt, was ist frei. */
export async function bestellStand(cid, body, d) {
  const [rechnungen, bank, billing, bestellungen] = await Promise.all([
    d.rechnungenLesen(cid),
    d.bankUeberwachungLesen ? d.bankUeberwachungLesen().catch(() => null) : null,
    d.billingLesen(cid),
    d.bestellungenSeit ? d.bestellungenSeit(cid, Date.now() - NEU_TAGE * 86400000).catch(() => []) : [],
  ]);
  const r = bestellStandAus({ rechnungen, bank, billing, bestellungen });
  return { ok: true, status: "ok", offen: r.offen.length, bezahlt: r.bezahlt.length, wartetAufUnterschrift: r.wartet.length, neuImTeam: r.neu.map((k) => k.id), creditsNeu: r.creditsNeu.reduce((n, b) => n + (Number(b.credits) || 0), 0), ebenUnterschrieben: r.frisch.length, sagen: r.sagen, card: r.card };
}
