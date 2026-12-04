// Praxis-Einrichtung mit Clara: Teil "profil" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { s } from "./basis.js";
import { zugangFehlt } from "./melden.js";

// ── Foto und Unterschrift (persoenlich, 04.12.2026) ──────────────────────────
// Clara oeffnet auf dem Handy die Kamera bzw. ein Unterschriftfeld (Karte mit offen=true, call.html).
// Das Handy speichert selbst ueber /clara/devices/profil, immer fuer den Nutzer, mit dem es gekoppelt ist.

export const PROFIL_ARTEN = {
  foto: { kind: "profil_foto", titel: "Ihr Foto", feld: "avatarUrl",
    sagen: "Ich öffne auf Ihrem Handy die Kamera. Am besten mit ruhigem Hintergrund und gutem Licht.",
    tippen: "Antippen, um das Foto aufzunehmen" },
  clonr_stimme: { kind: "clonr_stimme", titel: "Stimme für ClonR", feld: "",
    sagen: "Ich öffne auf Ihrem Handy die Aufnahme. Dort steht ein kurzer Text. Tippen Sie auf das runde Feld, lesen Sie den ganzen Text ruhig und deutlich vor, am besten in einem stillen Raum, und tippen Sie zum Beenden noch einmal. Solange höre ich nicht zu. Danach können Sie reinhören und speichern.",
    tippen: "Antippen, um die Aufnahme zu öffnen" },
  clonr_foto: { kind: "clonr_foto", titel: "Foto für ClonR", feld: "",
    sagen: "Ich öffne auf Ihrem Handy Kamera oder Galerie. Für ClonR am besten frontal, Schultern sichtbar, ruhiger Hintergrund. Es darf auch dasselbe Foto wie Ihr Profilfoto sein, dann laden Sie es hier einfach noch einmal hoch.",
    tippen: "Antippen, um das Foto aufzunehmen" },
  unterschrift: { kind: "unterschrift", titel: "Ihre Unterschrift", feld: "signature",
    sagen: "Ich öffne auf Ihrem Handy das Unterschriftfeld. Unterschreiben Sie einfach mit dem Finger.",
    tippen: "Antippen, um zu unterschreiben" },
};

export function profilKarte(art, { vorhanden = false, gespeichert = false } = {}) {
  const a = PROFIL_ARTEN[art];
  return {
    kind: a.kind, tag: "Einrichtung", title: a.titel, heading: "Persönlich",
    offen: !gespeichert,
    items: [gespeichert
      ? { level: "ok", text: "Gespeichert" }
      : { level: vorhanden ? "info" : "warn", text: vorhanden ? "Vorhanden, wird beim Speichern ersetzt" : "Noch nicht hinterlegt" }],
    footer: gespeichert ? "" : a.tippen,
  };
}

export async function aufsHandy(cid, body, d, art) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. Bitte das Gerät mit Ihrem Zugang koppeln." };
  const ich = (await d.mitarbeiter(cid)).find((u) => u.id === uid);
  if (!ich) return zugangFehlt(cid, uid, d);
  const vorhanden = !!s(ich[PROFIL_ARTEN[art].feld]);
  return {
    ok: true, status: "ok", art, vorhanden,
    card: profilKarte(art, { vorhanden }),
    sagen: `${PROFIL_ARTEN[art].sagen}${vorhanden ? " Das bisherige ersetze ich beim Speichern." : ""}`,
  };
}

export const FOTO_MAX = 3 * 1024 * 1024; // Zeichen der data-URL; das Handy verkleinert vorher auf 512 Pixel
export const STIMME_MAX = 8 * 1024 * 1024;   // WAV mono 24 kHz: gut 60 Sekunden
export const STIMME_MIN_S = 8;
/** Laenge einer PCM-WAV in Sekunden aus dem Kopf (data-Block / Byterate). Rein, damit testbar. */
export function wavSekunden(b) {
  if (!Buffer.isBuffer(b) || b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return 0;
  let i = 12, rate = 0;
  while (i + 8 <= b.length) {
    const id = b.toString("ascii", i, i + 4), n = b.readUInt32LE(i + 4);
    if (id === "fmt ") rate = b.readUInt32LE(i + 16);
    if (id === "data") return rate ? Math.min(n, b.length - i - 8) / rate : 0;
    i += 8 + n + (n % 2);
  }
  return 0;
}
export const CLONR_FOTO_MAX = 6 * 1024 * 1024; // Hochformat bis 1600 Pixel, nicht quadratisch
export const UNTERSCHRIFT_MIN = 7800;    // wie userPage.tsx: kuerzer ist kaum mehr als ein Strich
export const UNTERSCHRIFT_MAX = 600 * 1024;
