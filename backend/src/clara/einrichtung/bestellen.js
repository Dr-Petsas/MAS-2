// Praxis-Einrichtung mit Clara: Teil "bestellen" (Michael 04.12.2026: "Nicht 'wenn Sie es wollen, hilft Ihnen das
// Pickadoc-Team weiter'. Soll ich das Modul fuer Sie bestellen? Es kostet ... und ist gleich eingerichtet, dann
// koennten Sie heute noch Videos erstellen. Und dann E-Mail an, wenn der Kunde Ja sagt.")
// Ablauf: Clara nennt Preis und fragt; erst nach Ja wird bestellt: Modul sofort frei (billing.appOverrides),
// Bestellung gemerkt (clients/{id}/modulBestellungen), Mail an Pickadoc zur Abrechnung und Bestaetigung an den Besteller.
// Einstieg und Ueberblick: ../einrichtung.js
import { istJa, s } from "./basis.js";

/**
 * Preise wie auf der Homepage pickadoc.ai (site/index.html: PR.vera = 99 EUR, preis(): je weiterem Arzt +25 %).
 * Nur Module, die Clara danach sofort selbst einrichtet, bestellt sie auch selbst. Alles andere bleibt beim Team.
 */
export const BESTELLBAR = {
  clonr: { titel: "ClonR", basisEur: 99, danach: "dann können Sie heute noch Ihre Videos erstellen" },
};

export function modulPreis(app, aerzte = 1) {
  const m = BESTELLBAR[app];
  if (!m) return null;
  const n = Math.max(1, Number(aerzte) || 1);
  return Math.round(m.basisEur * (1 + 0.25 * (n - 1)) * 100) / 100;
}

export const euro = (x) => `${Number.isInteger(x) ? x : x.toFixed(2).replace(".", ",")} €`;

/** Satz, wenn ein Modul nicht gebucht ist: bestellbar -> Angebot mit Preis, sonst das Team. */
export function angebotSatz(app, aerzte, titel) {
  const preis = modulPreis(app, aerzte);
  if (preis == null) return null;
  const m = BESTELLBAR[app];
  const je = aerzte > 1 ? ` für Ihre ${aerzte} Ärzte` : "";
  return `${titel || m.titel} ist für Ihre Praxis noch nicht gebucht. Soll ich es für Sie bestellen? Es kostet ${euro(preis)} im Monat${je} `
    + `und ist sofort freigeschaltet; ${m.danach}.`;
}

/** Bestellen: ohne Ja nur Preis und Frage, mit Ja bestellt und freigeschaltet. Nur Admin mit bekanntem Sprecher (pruefeAufrufer). */
export async function modulBestellen(cid, body, d, { weiter } = {}) {
  const app = s(body.modul).toLowerCase() === "telefon" ? "callr" : s(body.modul).toLowerCase();
  const m = BESTELLBAR[app];
  if (!m) return { ok: false, status: "fehler", grund: "nicht_bestellbar", sagen: "Dieses Modul kann ich nicht selbst bestellen. Ihr Pickadoc-Team richtet es gern mit Ihnen ein." };
  const gebucht = d.gebucht ? await d.gebucht(cid, "").catch(() => null) : null;
  if (gebucht?.[app]) return weiter ? weiter() : { ok: true, status: "ok", sagen: `${m.titel} ist schon gebucht.` };
  const alle = await d.mitarbeiter(cid);
  const aerzte = alle.filter((u) => s(u.role) === "doctor").length || 1;
  const preis = modulPreis(app, aerzte);
  if (!istJa(body.bestaetigt)) {
    return {
      ok: true, status: "vorschau", modul: app, preisMonat: preis, aerzte,
      sagen: `${m.titel} für Ihre Praxis: ${euro(preis)} im Monat${aerzte > 1 ? ` für ${aerzte} Ärzte` : ""}. Es ist sofort freigeschaltet. Soll ich es verbindlich bestellen?`,
    };
  }
  const ich = alle.find((u) => u.id === s(body.userId)) || null;
  const von = ich ? [ich.title, ich.firstName, ich.lastName].map(s).filter(Boolean).join(" ") : "";
  await d.modulBestellen(cid, { app, titel: m.titel, preisMonat: preis, aerzte, userId: s(body.userId), von, email: s(ich?.email) });
  const satz = `Erledigt: ${m.titel} ist bestellt und freigeschaltet. Die Bestätigung kommt per E-Mail.`;
  if (!weiter) return { ok: true, status: "ok", modul: app, sagen: satz };
  const r = await weiter();
  return { ...r, bestellt: app, sagen: `${satz} ${s(r?.sagen)}`.trim() };
}

export function bestellMailTexte({ praxis, titel, preisMonat, aerzte, von, email, wann }) {
  const intern = [
    `Praxis:     ${praxis}`,
    `Modul:      ${titel}`,
    `Preis:      ${euro(preisMonat)} im Monat (${aerzte} ${aerzte === 1 ? "Arzt" : "Ärzte"}, Homepage-Preis)`,
    `Bestellt:   ${von || "unbekannt"}${email ? ` <${email}>` : ""}, per Sprache bei Clara`,
    `Zeitpunkt:  ${wann}`,
    "",
    "Das Modul ist bereits freigeschaltet (billing.appOverrides). Bitte in die Abrechnung übernehmen.",
  ].join("\n");
  const kunde = [
    von ? `Hallo ${von},` : "Hallo,",
    "",
    `vielen Dank für Ihre Bestellung. ${titel} ist für ${praxis} ab sofort freigeschaltet.`,
    `Preis: ${euro(preisMonat)} im Monat.`,
    "",
    "Clara richtet es gern gleich mit Ihnen ein.",
    "",
    "Ihr Pickadoc-Team",
  ].join("\n");
  return { intern, kunde };
}
