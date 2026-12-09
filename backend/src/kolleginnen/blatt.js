// Blatt einer KI-Kollegin (09.12.2026): das kurze Gedaechtnis eines Gespraechs,
// je Praxis. Eine Kollegin (Sophie, Diana, Vera ...) schreibt ihr Blatt, wenn
// sie etwas angefangen hat, und findet es wieder, wenn derselbe Sprecher kurz
// danach weitermacht ("offenes"). Kein Patientendatenspeicher: Eintraege
// verfallen nach 2 Stunden.
//
// Speicher: Map im Prozess plus eine kleine JSON-Datei unter backend/data
// (wie brave-zaehler.json; data/ ist in .gitignore), damit ein Neustart ein
// laufendes Gespraech nicht vergisst.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

export const STANDARD_DATEI = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "data", "kollegin-blaetter.json");
export const MAX_BLATT_BYTES = 64 * 1024;
export const OFFEN_FENSTER_S = 30 * 60;
export const AUFBEWAHREN_S = 2 * 60 * 60;

const klein = (s) => String(s ?? "").trim().toLowerCase();

export class BlattZuGross extends Error {
  constructor(bytes) {
    super(`Blatt zu gross (${bytes} Bytes, erlaubt ${MAX_BLATT_BYTES})`);
    this.bytes = bytes;
  }
}

// datei: null = nur im Speicher (Tests). jetzt: Millisekunden (Tests stellen die Uhr).
export function erzeugeBlattSpeicher({ datei = STANDARD_DATEI, jetzt = () => Date.now() } = {}) {
  const eintraege = new Map(); // `${clientId}\u0000${kennung}` -> blatt
  let geladen = false;

  const schluessel = (clientId, kennung) => `${clientId}\u0000${kennung}`;
  const jetztS = () => Math.floor(jetzt() / 1000);

  function laden() {
    if (geladen) return;
    geladen = true;
    if (!datei) return;
    try {
      const roh = JSON.parse(fs.readFileSync(datei, "utf8"));
      for (const b of Array.isArray(roh?.blaetter) ? roh.blaetter : []) {
        if (b && b.praxis && b.kennung) eintraege.set(schluessel(b.praxis, b.kennung), b);
      }
    } catch { /* keine oder kaputte Datei: leer anfangen */ }
  }

  function speichern() {
    if (!datei) return;
    try {
      fs.mkdirSync(path.dirname(datei), { recursive: true });
      const tmp = `${datei}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ blaetter: [...eintraege.values()] }));
      fs.renameSync(tmp, datei);
    } catch { /* bleibt im Speicher */ }
  }

  function aufraeumen() {
    const grenze = jetztS() - AUFBEWAHREN_S;
    let weg = 0;
    for (const [k, b] of eintraege) {
      if (!(Number(b.wann) >= grenze)) { eintraege.delete(k); weg++; }
    }
    return weg;
  }

  function vorbereiten() {
    laden();
    if (aufraeumen()) speichern();
  }

  return {
    lesen(clientId, kennung) {
      vorbereiten();
      return eintraege.get(schluessel(clientId, String(kennung || "").trim())) || null;
    },

    // Legt an oder ersetzt. praxis ist immer der aufgeloeste Mandant, nie der Body.
    schreiben(clientId, blatt, { kollegin, sprecher } = {}) {
      vorbereiten();
      const roh = blatt && typeof blatt === "object" && !Array.isArray(blatt) ? blatt : {};
      const kennung = String(roh.kennung || "").trim() || randomUUID();
      const neu = {
        ...roh,
        kennung,
        kollegin: String(roh.kollegin ?? kollegin ?? "").trim(),
        praxis: clientId,
        sprecher: String(roh.sprecher ?? sprecher ?? "").trim(),
        abgeschlossen: roh.abgeschlossen === true,
        wann: jetztS(),
      };
      const bytes = Buffer.byteLength(JSON.stringify(neu), "utf8");
      if (bytes > MAX_BLATT_BYTES) throw new BlattZuGross(bytes);
      eintraege.set(schluessel(clientId, kennung), neu);
      speichern();
      return neu;
    },

    // Neuestes nicht abgeschlossenes Blatt dieser Kollegin fuer diesen Sprecher, juenger als 30 Minuten.
    offenes(clientId, kollegin, sprecher) {
      vorbereiten();
      const grenze = jetztS() - OFFEN_FENSTER_S;
      let bestes = null;
      for (const b of eintraege.values()) {
        if (b.praxis !== clientId || b.abgeschlossen) continue;
        if (klein(b.kollegin) !== klein(kollegin) || klein(b.sprecher) !== klein(sprecher)) continue;
        if (!(Number(b.wann) > grenze)) continue;
        if (!bestes || Number(b.wann) > Number(bestes.wann)) bestes = b;
      }
      return bestes;
    },

    abschliessen(clientId, kennung) {
      vorbereiten();
      const k = schluessel(clientId, String(kennung || "").trim());
      const b = eintraege.get(k);
      if (!b) return null;
      const neu = { ...b, abgeschlossen: true, wann: jetztS() };
      eintraege.set(k, neu);
      speichern();
      return neu;
    },
  };
}
