// Praxis-Einrichtung mit Clara: Teil "basis" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js

export const EINRICHTUNG_KENNUNG = "Clara-Einrichtung";
export const ZURUECK_MS = 15 * 60 * 1000; // wie RUECKGAENGIG_MS

export const ROLLEN = {
  doctor: "Behandler",
  assistant: "Assistenz",
  secretary: "Empfang",
  manager: "Praxismanagement",
  administrativeAgent: "Verwaltung",
  technician: "Technik",
};
export const PRAXIS_FELDER = {
  name: "Praxisname",
  street: "Straße",
  postalCode: "Postleitzahl",
  city: "Ort",
  phoneNumber: "Telefon",
  email: "E-Mail",
};

export const s = (x) => (x == null ? "" : String(x).trim());
export const kurz = (x, n = 120) => s(x).replace(/\s+/g, " ").slice(0, n);
export const istJa = (x) => x === true || x === "true";
export const emailOk = (e) => {
  const t = s(e);
  const at = t.indexOf("@");
  return at > 0 && t.indexOf(".", at) > at + 1 && !t.includes(" ") && t.length <= 200;
};

export function rolleNormal(rolle) {
  const r = s(rolle);
  if (ROLLEN[r]) return r;
  const treffer = Object.entries(ROLLEN).find(([, label]) => label.toLowerCase() === r.toLowerCase());
  return treffer ? treffer[0] : "";
}

export function personName(p) {
  return [s(p.titel), s(p.vorname), s(p.nachname)].filter(Boolean).join(" ");
}

export async function hauptStandort(cid, d) {
  const alle = await d.standorte(cid);
  if (!alle.length) return null;
  return [...alle].sort((a, b) => s(a.name).localeCompare(s(b.name), "de"))[0];
}

export const hatZeiten = (k) => Array.isArray(k?.availabilitySlots) && k.availabilitySlots.length > 0;

/** Wochenstunden aus den Sprechzeit-Slots eines Kalenders (fuer das Cockpit). */
export function wochenMinuten(slots) {
  let m = 0;
  for (const x of Array.isArray(slots) ? slots : []) {
    const a = (Number(x?.startTime?.hour) || 0) * 60 + (Number(x?.startTime?.minute) || 0);
    const z = (Number(x?.endTime?.hour) || 0) * 60 + (Number(x?.endTime?.minute) || 0);
    if (z > a) m += z - a;
  }
  return m;
}

/**
 * Auswahl-Karte zum Antippen. Einfach: ein Tipp schickt `satz` mit {wahl}. Mehrfach: Kacheln umschalten,
 * "Fertig" schickt `satz` mit {liste}. Rein, damit testbar.
 */
export function auswahlKarte({ title, heading = "", optionen, satz, mehrfach = false, tag = "Einrichtung", footer = "" }) {
  return {
    kind: "auswahl", tag, title, heading, mehrfach: !!mehrfach, satz,
    optionen: optionen.map((o) => ({ text: s(o.text), ...(o.unter ? { unter: s(o.unter) } : {}), ...(o.gewaehlt ? { gewaehlt: true } : {}), ...(o.neu ? { neu: true } : {}) })),
    footer: footer || (mehrfach ? "Antippen zum Wählen, dann Fertig · oder Clara sagen" : "Antippen oder Clara sagen"),
  };
}

export function meineKalender(kalender, ich) {
  return kalender.filter((k) => s(k.userId) === s(ich.id) || (Array.isArray(ich.calendarIds) && ich.calendarIds.includes(k.id)));
}

// ── Behandlungszimmer (persoenlich, 04.12.2026) ─────────────────────────────
// Jeder Behandler waehlt seine Zimmer aus der Liste der Praxis. Was es noch nicht gibt, legt nur ein
// Praxis-Admin an. Clara versteht die Sprache und gibt die Namen; hier wird nur genau verglichen.

export const zimmerSchluessel = (x) => s(x).toLowerCase().split(" ").filter(Boolean).join(" ");

export const zeitMs = (x) => (x && typeof x.toMillis === "function" ? x.toMillis() : x instanceof Date ? x.getTime() : Number(new Date(x || 0)) || 0);

export function listeSatzDe(teile) {
  return teile.length < 2 ? teile.join("") : `${teile.slice(0, -1).join(", ")} und ${teile[teile.length - 1]}`;
}
