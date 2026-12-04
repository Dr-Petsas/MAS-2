// Praxis-Einrichtung mit Clara (04.12.2026): ein Werkzeug fuer Sprache und Chat, Logik in clara/einrichtung.js.
//
//   POST /tools/einrichtung  { aktion: "stand" | "praxis" | "fachgruppe" | "mitarbeiter" | "sprechzeiten" | "zimmer" | "foto" | "unterschrift" | "besuchsgruende" | "benachrichtigungen" | "modul" | "clonr" | "clonr_foto" | "clonr_stimme" | "clonr_videos", modul?, gruende?, sprachen?, felder?, fachgruppe?, person?, zeiten?, pausen?, zimmer?, aenderungen?, einstellungen?, bestaetigt?, userId?, sprecherName? }
//   -> { ok, status, sagen, ... }   status: ok | vorschau | rueckfrage | fehler
//
// Wer darf: angemeldeter Praxis-Admin, der Dienstschluessel, oder Clara V8 auf diesem Rechner mit dem Sprecher
// am gekoppelten Geraet (pruefeAufrufer). Den Stand darf jeder Angemeldete abfragen.
// Neue Route, keine bestehende veraendert.
import express from "express";
import { einrichtung, pruefeAufrufer } from "../clara/einrichtung.js";
import { emitCommand, getOperator } from "../clara/sessions.js";
import { herkunft } from "../zugang.js";
import { plattformNutzer } from "../clara/devices.js";
import { log } from "../log.js";
import { resolveClientId } from "./_shared.js";

const router = express.Router();

router.post("/tools/einrichtung", async (req, res) => {
  const a = req.auth || {};
  const clientId = resolveClientId(req);
  if (!clientId) return res.status(400).json({ ok: false, status: "fehler", grund: "keine_praxis", sagen: "Ich weiß nicht, welche Praxis gemeint ist.", message: "Ich weiß nicht, welche Praxis gemeint ist." });
  try {
    const body = { ...(req.body || {}) };
    // Wer spricht? Am PC der angemeldete Nutzer (nicht, was im Body steht); bei Clara V8 auf diesem Rechner
    // der Sprecher am gekoppelten Geraet.
    let operator = null;
    if (a.kind !== "user") {
      operator = String(body.userId || "").trim()
        ? { userId: String(body.userId).trim(), name: String(body.sprecherName || "") }
        : await getOperator(clientId).catch(() => null);
    }
    const nutzerId = a.kind === "user" ? a.userId : operator?.userId;
    const nutzer = nutzerId ? await plattformNutzer(clientId, nutzerId).catch(() => null) : null;
    const recht = pruefeAufrufer({ auth: a, herkunft: herkunft(req), aktion: body.aktion, operator, nutzer });
    if (!recht.ok) {
      const sagen = recht.grund === "nur_admin" ? "Die Einrichtung darf nur ein Praxis-Admin ändern."
        : recht.grund === "sprecher_unbekannt" ? "Dieses Handy ist noch keinem Pickadoc-Zugang zugeordnet, deshalb weiß ich nicht, für wen ich das einrichte. Bitte das Handy einmal neu mit Ihrem Zugang koppeln."
          : "Das geht nur mit Anmeldung.";
      return res.status(recht.grund === "anmeldung_noetig" ? 401 : 403).json({ ok: false, status: "fehler", grund: recht.grund, sagen, message: sagen });
    }
    body.userId = recht.userId;
    body.sprecherName = recht.sprecherName;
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
    // message: dieselbe Antwort fuer Clara V8 (liest message/spoken), sagen bleibt.
    res.json({ clientId, ...out, message: out.sagen || "" });
  } catch (e) {
    log.error?.(`[einrichtung] ${clientId}: ${e?.message || e}`);
    res.status(500).json({ ok: false, status: "fehler", grund: "intern", sagen: "Das hat gerade nicht geklappt. Bitte versuchen Sie es gleich noch einmal.", message: "Das hat gerade nicht geklappt. Bitte versuchen Sie es gleich noch einmal." });
  }
});

export default router;
