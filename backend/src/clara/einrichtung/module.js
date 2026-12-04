// Praxis-Einrichtung mit Clara: Teil "module" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { hauptStandort, s } from "./basis.js";
import { APP_NAME, MODUL_APP } from "./freischaltung.js";

// Zusatzmodule (nur Stand, eingerichtet wird am PC): zaehlen nicht in den Fortschritt, weil nicht jede Praxis sie hat.
export const MODULE = {
  dokumente: { titel: "SignR-Dokumente", feld: "dokumente", eins: "Dokument", viele: "Dokumente", ort: "in den Einstellungen unter Dokumente" },
  clonr: { titel: "ClonR", feld: "avatare", eins: "Avatar", viele: "Avatare", ort: "im Menü unter ClonR" },
  telefon: { titel: "Telefon-Agenten", feld: "agenten", eins: "Agent aktiv", viele: "Agenten aktiv", ort: "in den Einstellungen unter Telefon-Agenten" },
  selfcheckin: { titel: "Self-Check-in", feld: "terminals", eins: "Terminal", viele: "Terminals", ort: "in den Einstellungen unter Self-Check-in" },
};

export function modulPunkte(module, apps = null) {
  if (!module) return [];
  return Object.entries(MODULE).filter(([k, m]) => typeof module[m.feld] === "number" && apps?.[MODUL_APP[k]] !== false).map(([punkt, m]) => {
    const n = module[m.feld];
    return { punkt: `modul_${punkt}`, titel: m.titel, erledigt: n > 0, wert: n ? `${n} ${n === 1 ? m.eins : m.viele}` : "nicht eingerichtet",
      sagen: `Wie steht es um ${m.titel}?` };
  });
}

/** Lesend: Stand eines Zusatzmoduls und wo es am PC eingerichtet wird. */
export async function modul(cid, body, d) {
  const key = s(body.modul).toLowerCase().replace(/^modul_/, "").replace(/[^a-z]/g, "");
  const m = MODULE[key];
  if (!m) return { ok: false, status: "rueckfrage", grund: "modul_unbekannt", module: Object.keys(MODULE), sagen: `Welches Modul meinen Sie: ${Object.values(MODULE).map((x) => x.titel).join(", ")}?` };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  if (d.freigeschaltet && (await d.freigeschaltet(cid, MODUL_APP[key], standort.id).catch(() => true)) === false) {
    return { ok: true, status: "nicht_gebucht", modul: key, sagen: `${m.titel} ist für Ihre Praxis nicht gebucht. Wenn Sie es nutzen möchten, hilft Ihnen Ihr Pickadoc-Team gern weiter.` };
  }
  const stand = d.module ? await d.module(cid, standort.id).catch(() => null) : null;
  const n = stand?.[m.feld];
  if (typeof n !== "number") return { ok: true, status: "ok", modul: key, sagen: `${m.titel} kann ich gerade nicht nachsehen. Eingerichtet wird es am PC ${m.ort}.` };
  return {
    ok: true, status: "ok", modul: key, anzahl: n,
    sagen: n ? `${m.titel}: ${n} ${n === 1 ? m.eins : m.viele}. Ändern können Sie das am PC ${m.ort}.`
      : `${m.titel} ist noch nicht eingerichtet. Das geht am PC ${m.ort}; Ihr Pickadoc-Team hilft gern dabei.`,
  };
}
