// Praxis-Einrichtung mit Clara: Teil "team" (Michael 04.12.2026: "Sie konnte nicht alle Daten aus den Einstellungen
// abrufen, z. B. welche Zimmer mein Kollege Patrikis hat. Clara soll wirklich alle Infos lesen und mitteilen koennen.")
// Nur lesen: je Mitarbeiter Rolle, Zugang, Kalender, Zimmer, Sprechzeiten, Foto/Unterschrift hinterlegt.
// Die Person nennt das Sprachmodell (Feld person); hier wird nur der Name gegen die Mitarbeiter abgeglichen.
import { s, hauptStandort, meineKalender } from "./basis.js";
import { uhrSagen, WOCHENTAGE } from "./sprechzeiten.js";

// Wie docgendaweb public/locales/de.json models.users
const ROLLEN = { superuser: "Super User", doctor: "Ärztin/Arzt", assistant: "Assistent/in", hotline: "Hotline", secretary: "Sekretär/in", administrativeAgent: "Verwaltungsangestellte/r", manager: "Praxismanager/in", technician: "Techniker/in" };
const TITEL = new Set(["dr", "prof", "med", "dent", "msc", "m", "sc", "univ", "pd", "herr", "frau", "doktor", "kollege", "kollegin"]);

const norm = (x) => s(x).toLowerCase().replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
const woerter = (x) => norm(x).split(" ").filter((w) => w && !TITEL.has(w));
export const anzeigeName = (u) => [u.title, u.firstName, u.lastName].map(s).filter(Boolean).join(" ") || s(u.email) || "ohne Namen";

/** Mitarbeiter zum genannten Namen: alle genannten Woerter muessen im Vor- oder Nachnamen stehen. */
export function personFinden(mitarbeiter, name) {
  const ziel = woerter(name);
  if (!ziel.length) return [];
  return mitarbeiter.filter((u) => {
    const hat = woerter([u.firstName, u.lastName].join(" "));
    return ziel.every((w) => hat.includes(w));
  });
}

function sprechzeitenText(kalender) {
  const je = {};
  for (const k of kalender) {
    for (const sl of Array.isArray(k.availabilitySlots) ? k.availabilitySlots : []) {
      if (!sl?.isRepeating || !sl.startTime || !sl.endTime) continue;
      const tag = new Date(`${s(sl.startDate)}T12:00:00Z`);
      const w = WOCHENTAGE.find((x) => x.js === tag.getUTCDay());
      if (!w) continue;
      (je[w.key] = je[w.key] || []).push([sl.startTime.hour * 60 + (sl.startTime.minute || 0), `${uhrSagen(sl.startTime)} bis ${uhrSagen(sl.endTime)} Uhr`]);
    }
  }
  const teile = WOCHENTAGE.filter((w) => je[w.key]).map((w) => `${w.label} ${je[w.key].sort((a, b) => a[0] - b[0]).map((x) => x[1]).join(" und ")}`);
  return teile.join(", ");
}

/** Steckbrief einer Person aus den Einstellungen (rein, testbar). */
export function steckbrief(u, { kalender = [], zimmer = [] } = {}) {
  const ihre = meineKalender(kalender, u);
  const raeume = zimmer.filter((z) => Array.isArray(u.roomIds) && u.roomIds.includes(z.id)).map((z) => z.name);
  return {
    id: u.id, name: anzeigeName(u), rolle: ROLLEN[s(u.role)] || s(u.role) || "ohne Rolle", email: s(u.email),
    kalender: ihre.map((k) => s(k.name) || "ohne Namen"), zimmer: raeume, sprechzeiten: sprechzeitenText(ihre),
    foto: !!s(u.avatarUrl), unterschrift: !!s(u.signature),
  };
}

export function steckbriefSatz(p) {
  const teile = [`${p.name}, ${p.rolle}.`];
  teile.push(p.zimmer.length ? `Zimmer: ${p.zimmer.join(", ")}.` : "Keine Zimmer zugeordnet.");
  if (p.kalender.length) teile.push(p.sprechzeiten ? `Sprechzeiten: ${p.sprechzeiten}.` : "Im Kalender sind noch keine Sprechzeiten eingetragen.");
  else teile.push("Kein eigener Kalender.");
  const hat = [p.foto ? "Foto" : "", p.unterschrift ? "Unterschrift" : ""].filter(Boolean);
  const fehlt = [p.foto ? "" : "Foto", p.unterschrift ? "" : "Unterschrift"].filter(Boolean);
  if (hat.length) teile.push(`${hat.join(" und ")} ${hat.length > 1 ? "sind" : "ist"} hinterlegt.`);
  if (fehlt.length) teile.push(`${fehlt.join(" und ")} ${fehlt.length > 1 ? "fehlen" : "fehlt"} noch.`);
  return teile.join(" ");
}

function teamKarteLesen(liste, titel) {
  return {
    kind: "einrichtung", tag: "Team", title: titel,
    gruppen: [{ titel: "Einstellungen", punkte: liste.map((p) => ({
      punkt: "team", titel: p.name, erledigt: true,
      wert: [p.rolle, p.zimmer.length ? p.zimmer.join(", ") : "keine Zimmer"].join(" · "),
      sagen: `Was ist bei ${p.name} eingestellt?`,
    })) }],
    footer: "Ändern: Clara sagen oder am PC unter Einstellungen",
  };
}

export async function team(cid, body, d) {
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const [mitarbeiter, kalender, zimmer] = await Promise.all([d.mitarbeiter(cid), d.kalender(cid, standort.id), d.zimmer(cid, standort.id)]);
  const alle = mitarbeiter.map((u) => steckbrief(u, { kalender, zimmer })).sort((a, b) => a.name.localeCompare(b.name, "de"));
  const name = s(body.person?.name || body.person || body.name);
  const ich = s(body.userId);
  if (name) {
    const treffer = personFinden(mitarbeiter, name);
    if (treffer.length === 1) {
      const p = alle.find((x) => x.id === treffer[0].id);
      return { ok: true, status: "ok", person: p, card: teamKarteLesen([p], p.name), sagen: steckbriefSatz(p) };
    }
    if (treffer.length > 1) {
      return { ok: false, status: "rueckfrage", grund: "mehrdeutig", namen: treffer.map(anzeigeName), sagen: `Da passen mehrere: ${treffer.map(anzeigeName).join(", ")}. Wen meinst du?` };
    }
    return { ok: false, status: "rueckfrage", grund: "nicht_gefunden", sagen: `${name} finde ich nicht im Team. Im Team sind: ${alle.map((p) => p.name).join(", ")}.` };
  }
  // Ueberblick: wer hat welche Zimmer. Details je Person auf Nachfrage.
  const zeilen = alle.map((p) => `${p.name}${p.id === ich ? " (du)" : ""}: ${p.zimmer.length ? p.zimmer.join(", ") : "keine Zimmer"}`);
  return {
    ok: true, status: "ok", team: alle, card: teamKarteLesen(alle, "Euer Team"),
    sagen: `Im Team sind ${alle.length} Personen. Zimmer: ${zeilen.join("; ")}. Zu jeder Person kann ich dir auch Sprechzeiten, Kalender, Foto und Unterschrift sagen.`,
    context: alle.map((p) => `${steckbriefSatz(p)}${p.email ? ` E-Mail: ${p.email}.` : ""}`).join("\n"),
  };
}
