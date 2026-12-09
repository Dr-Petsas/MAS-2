// KI-Kolleginnen (09.12.2026, Zweig feat/kolleginnen-dev): drei neue, rein
// zusaetzliche Sprach-Tools. Mandant und Clara-Berechtigung wie bei den
// Nachbarn in tools.js (resolveClientId + assertAppEnabled "clara").
//   POST /tools/kollegin-blatt  Gedaechtnis ("Blatt") einer Kollegin je Praxis
//   POST /tools/diana-lage      Dianas Radar/Funde/Umgebung/Beitraege, nur lesen
//   POST /tools/vera-videos     Veras ClonR-Videos der Praxis, nur lesen
// Die Abhaengigkeiten (Firestore, Berechtigung, Mandant) werden erst beim
// ersten Aufruf geladen; Tests bauen den Router mit Faelschungen.
import express from "express";
import { erzeugeBlattSpeicher, BlattZuGross, MAX_BLATT_BYTES } from "../kolleginnen/blatt.js";
import { dianaLage, ARTEN } from "../kolleginnen/dianaLage.js";
import { veraVideos } from "../kolleginnen/veraVideos.js";

const AKTIONEN = ["lesen", "schreiben", "offenes", "abschliessen"];

let echteAbh = null;
async function ladeEchteAbhaengigkeiten() {
  if (!echteAbh) {
    const [{ db }, { assertAppEnabled }, { resolveClientId }] = await Promise.all([
      import("../firebase.js"), import("../entitlements.js"), import("./_shared.js"),
    ]);
    echteAbh = { db, assertAppEnabled, resolveClientId };
  }
  return echteAbh;
}

// abh: () => Promise<{ db, assertAppEnabled, resolveClientId }>; blaetter: erzeugeBlattSpeicher(...)
export function baueKolleginnenRouter({ abh = ladeEchteAbhaengigkeiten, blaetter = erzeugeBlattSpeicher() } = {}) {
  const router = express.Router();

  // Gemeinsamer Anfang: Mandant aufloesen, Clara-Berechtigung pruefen. Antwortet selbst bei Fehlern.
  async function mandant(req, res) {
    const { db, assertAppEnabled, resolveClientId } = await abh();
    const clientId = String(resolveClientId(req) || "").trim();
    if (!clientId) {
      res.status(400).json({ ok: false, error: "clientId_fehlt", message: "Ich weiß nicht, für welche Praxis." });
      return null;
    }
    if (!(await assertAppEnabled(clientId, "clara"))) {
      res.status(403).json({ error: "clara_not_entitled", clientId });
      return null;
    }
    return { db, clientId };
  }

  router.post("/tools/kollegin-blatt", async (req, res) => {
    try {
      const m = await mandant(req, res);
      if (!m) return;
      const { clientId } = m;
      const b = req.body || {};
      const aktion = String(b.aktion || "").trim();
      if (!AKTIONEN.includes(aktion)) {
        return res.status(400).json({ ok: false, error: "aktion_unbekannt", message: `Aktion bitte: ${AKTIONEN.join(", ")}.` });
      }
      const kennung = String(b.kennung ?? b.blatt?.kennung ?? "").trim();
      const kollegin = String(b.kollegin ?? b.blatt?.kollegin ?? "").trim();
      const sprecher = String(b.sprecher ?? b.blatt?.sprecher ?? "").trim();

      if (aktion === "schreiben") {
        if (!b.blatt || typeof b.blatt !== "object" || Array.isArray(b.blatt)) {
          return res.status(400).json({ ok: false, error: "blatt_fehlt", message: "Es fehlt das Blatt." });
        }
        const blatt = blaetter.schreiben(clientId, { ...b.blatt, ...(kennung ? { kennung } : {}) }, { kollegin, sprecher });
        return res.json({ ok: true, message: "Ich habe es mir notiert.", blatt });
      }
      if (aktion === "offenes") {
        if (!kollegin) return res.status(400).json({ ok: false, error: "kollegin_fehlt", message: "Es fehlt, welche Kollegin." });
        const blatt = blaetter.offenes(clientId, kollegin, sprecher);
        return res.json({ ok: true, message: blatt ? "Es gibt noch etwas Offenes." : "Es ist nichts offen.", blatt });
      }
      if (!kennung) return res.status(400).json({ ok: false, error: "kennung_fehlt", message: "Es fehlt die Kennung des Blatts." });
      if (aktion === "lesen") {
        const blatt = blaetter.lesen(clientId, kennung);
        return res.json({ ok: true, message: blatt ? "Ich habe das Blatt." : "Dazu habe ich nichts notiert.", blatt });
      }
      const blatt = blaetter.abschliessen(clientId, kennung);
      return res.json({ ok: true, message: blatt ? "Erledigt, ich habe es abgeschlossen." : "Dazu habe ich nichts notiert.", blatt });
    } catch (e) {
      if (e instanceof BlattZuGross) {
        return res.status(413).json({ ok: false, error: "blatt_zu_gross", grenze: MAX_BLATT_BYTES, message: "Das ist zu viel auf einmal." });
      }
      res.status(400).json({ ok: false, error: String(e?.message || e) });
    }
  });

  router.post("/tools/diana-lage", async (req, res) => {
    try {
      const m = await mandant(req, res);
      if (!m) return;
      const art = String(req.body?.art || "").trim().toLowerCase();
      if (!ARTEN.includes(art)) {
        return res.status(400).json({ ok: false, error: "art_unbekannt", message: `Bitte eine Art wählen: ${ARTEN.join(", ")}.` });
      }
      const { message, daten } = await dianaLage(m.db, m.clientId, art);
      return res.json({ ok: true, art, message, daten });
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e?.message || e), message: "Ich komme gerade nicht an Dianas Daten." });
    }
  });

  router.post("/tools/vera-videos", async (req, res) => {
    try {
      const m = await mandant(req, res);
      if (!m) return;
      const { message, videos } = await veraVideos(m.db, m.clientId);
      return res.json({ ok: true, message, videos });
    } catch (e) {
      res.status(500).json({ ok: false, error: String(e?.message || e), message: "Ich komme gerade nicht an Veras Videos." });
    }
  });

  return router;
}

export default baueKolleginnenRouter();
