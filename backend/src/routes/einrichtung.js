// Praxis-Einrichtung mit Clara (04.12.2026): ein Werkzeug fuer Sprache und Chat, Logik in clara/einrichtung.js.
//
//   POST /tools/einrichtung  { aktion: "stand" | "praxis" | "fachgruppe" | "mitarbeiter", felder?, fachgruppe?, person?, bestaetigt?, userId?, sprecherName? }
//   -> { ok, status, sagen, ... }   status: ok | vorschau | rueckfrage | fehler
//
// Nur mit Anmeldung: der Dienstschluessel (Sprach-Worker) oder ein angemeldeter Praxis-Admin.
// Neue Route, keine bestehende veraendert.
import express from "express";
import { einrichtung } from "../clara/einrichtung.js";
import { emitCommand } from "../clara/sessions.js";
import { plattformNutzer } from "../clara/devices.js";
import { log } from "../log.js";
import { nurAngemeldet, resolveClientId } from "./_shared.js";

const router = express.Router();

router.post("/tools/einrichtung", async (req, res) => {
  if (!nurAngemeldet(req, res)) return;
  const a = req.auth || {};
  // Den Stand darf jeder Angemeldete der Praxis abfragen (zweiter Behandler sieht seinen Teil);
  // Praxis-Ebene schreiben nur Admins.
  if (a.kind === "user" && !a.isAdmin && !a.superUser && String(req.body?.aktion || "") !== "stand") {
    return res.status(403).json({ ok: false, status: "fehler", grund: "nur_admin", sagen: "Die Einrichtung darf nur ein Praxis-Admin ändern." });
  }
  const clientId = resolveClientId(req);
  if (!clientId) return res.status(400).json({ ok: false, status: "fehler", grund: "keine_praxis", sagen: "Ich weiß nicht, welche Praxis gemeint ist." });
  try {
    const body = { ...(req.body || {}) };
    // Am PC angemeldet: der Sprecher ist der angemeldete Nutzer (nicht, was im Body steht).
    if (a.kind === "user" && a.userId) {
      body.userId = a.userId;
      const n = await plattformNutzer(clientId, a.userId).catch(() => null);
      body.sprecherName = n ? [n.title, n.firstName, n.lastName].filter(Boolean).join(" ") : "";
    }
    const out = await einrichtung(clientId, body);
    // PC und Flipscreen zeigen mit (claraPage/calendarPage folgen der Live-Sitzung).
    await emitCommand(clientId, {
      type: "einrichtung",
      aktion: String(body.aktion || ""),
      status: out.status,
      offen: out.offen || null,
      person: out.person ? { name: [out.person.titel, out.person.vorname, out.person.nachname].filter(Boolean).join(" "), rolle: out.person.rolle } : null,
    }).catch(() => {});
    log.info?.(`[einrichtung] ${clientId} ${body.aktion || "-"} -> ${out.status}`);
    res.json({ clientId, ...out });
  } catch (e) {
    log.error?.(`[einrichtung] ${clientId}: ${e?.message || e}`);
    res.status(500).json({ ok: false, status: "fehler", grund: "intern", sagen: "Das hat gerade nicht geklappt. Bitte versuchen Sie es gleich noch einmal." });
  }
});

export default router;
