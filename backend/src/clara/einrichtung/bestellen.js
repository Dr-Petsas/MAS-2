// Praxis-Einrichtung mit Clara: Teil "bestellen" (Michael 04.12.2026: "Nicht 'wenn Sie es wollen, hilft Ihnen das
// Pickadoc-Team weiter'. Soll ich das Modul fuer Sie bestellen? Es kostet ... und ist gleich eingerichtet, dann
// koennten Sie heute noch Videos erstellen.")
// Michael 06.12.2026: "Das Ja am Telefon reicht nicht", die Bestellung muss schriftlich mit Unterschrift vorliegen.
// Deshalb bestellt dieser Teil nichts mehr selbst: ein bestellbares Modul gehoert zu einer KI-Kollegin (ClonR zu Vera),
// und bestellt wird sie ueber kolleginnen.js: Preis und Frage, nach dem Ja das Bestellblatt aufs Handy, frei erst mit
// der Finger-Unterschrift. Einstieg und Ueberblick: ../einrichtung.js
import { s } from "./basis.js";

/**
 * Preise wie auf der Homepage pickadoc.ai (site/index.html: PR.vera = 99 EUR, preis(): je weiterem Arzt +25 %).
 * Nur Module, die Clara danach sofort selbst einrichtet, bestellt sie auch selbst. Alles andere bleibt beim Team.
 * `kollegin`: die KI-Kollegin, zu der das Modul gehoert; bestellt und abgerechnet wird sie (gleicher Preis).
 */
export const BESTELLBAR = {
  clonr: { titel: "ClonR", kollegin: "vera", kolleginName: "Vera", basisEur: 99, danach: "dann kannst du heute noch deine Videos erstellen" },
};

export function modulPreis(app, aerzte = 1) {
  const m = BESTELLBAR[app];
  if (!m) return null;
  const n = Math.max(1, Number(aerzte) || 1);
  return Math.round(m.basisEur * (1 + 0.25 * (n - 1)) * 100) / 100;
}

export const euro = (x) => `${Number.isInteger(x) ? x : x.toFixed(2).replace(".", ",")} €`;

/** Satz, wenn ein Modul nicht gebucht ist: bestellbar -> Angebot mit Preis, sonst das Team (null). */
export function angebotSatz(app, behandler, titel) {
  const preis = modulPreis(app, behandler);
  if (preis == null) return null;
  const m = BESTELLBAR[app];
  const bei = behandler > 1 ? ` bei ${behandler} Behandlern` : "";
  return `${titel || m.titel} ist für eure Praxis noch nicht gebucht. Es kostet ${euro(preis)} netto im Monat${bei}. `
    + `Soll ich dir die Bestellung zum Unterschreiben aufs Handy legen? Mit deiner Unterschrift ist es sofort freigeschaltet; ${m.danach}.`;
}

/**
 * aktion "modul_bestellen". Bestellt wird die Kollegin, zu der das Modul gehoert, auf dem Weg aller Bestellungen
 * (`kollegin` = kolleginFreischalten aus kolleginnen.js, von ../einrichtung.js hereingereicht): ohne Ja Preis und Frage,
 * mit Ja liegt das Bestellblatt auf dem Handy. Freigeschaltet wird erst mit der Unterschrift, nie hier.
 * Ist das Modul schon gebucht, geht es gleich mit `weiter` in die Einrichtung. Nur Admin mit bekanntem Sprecher (pruefeAufrufer).
 */
export async function modulBestellen(cid, body, d, { weiter, kollegin } = {}) {
  const app = s(body.modul).toLowerCase() === "telefon" ? "callr" : s(body.modul).toLowerCase();
  const m = BESTELLBAR[app];
  if (!m || !kollegin) return { ok: false, status: "fehler", grund: "nicht_bestellbar", sagen: "Dieses Modul kann ich nicht selbst bestellen. Das Pickadoc-Team richtet es gern mit dir ein." };
  const gebucht = d.gebucht ? await d.gebucht(cid, "").catch(() => null) : null;
  if (gebucht?.[app]) return weiter ? weiter() : { ok: true, status: "ok", sagen: `${m.titel} ist schon gebucht.` };
  const r = await kollegin(m.kollegin);
  if (r?.schonDa) return weiter ? weiter() : { ok: true, status: "ok", sagen: `${m.titel} ist schon gebucht.` };
  // In der Vorschau einmal sagen, warum von der Kollegin die Rede ist: gefragt war nach dem Modul.
  const vor = r?.status === "vorschau" && s(r.sagen) ? `${m.titel} gehört zu ${m.kolleginName}. ` : "";
  return { ...r, modul: app, ...(vor ? { sagen: `${vor}${r.sagen}` } : {}) };
}
