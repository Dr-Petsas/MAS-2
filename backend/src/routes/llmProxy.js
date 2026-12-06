// LLM-Zugang fuer die Cloud Functions (Auftrag Kiriakos, 06.12.2026).
//
//   POST https://mas.pickadoc-tunnel.com/llm/v1/chat/completions -> vLLM (Qwen auf pickadoc1)
//   POST https://mas.pickadoc-tunnel.com/llm/v1/embeddings       -> TEI (Vektoren auf pickadoc1)
//
// OpenAI-Format rein, Antwort unveraendert raus: auf der Gegenseite wechselt nur die Basisadresse.
//
// Regeln:
// - Zugang nur mit eigenem Schluessel LLM_SERVICE_TOKEN im Kopf X-Service-Token (konstante Zeit).
//   Ohne gesetzten Schluessel ist die Route zu (503). Authorization: Bearer wird bewusst NICHT benutzt.
// - Telefonie hat Vorrang: hoechstens 3 Anfragen gleichzeitig zu vLLM (vLLM hat 8 Plaetze fuer Clara,
//   Bianca und uns), dahinter eine Schlange mit hoechstens 20 Plaetzen und 60 s Wartezeit, sonst 429.
// - model wird immer ueberschrieben, max_tokens hoechstens 4096 (fehlt: 2048), Koerper hoechstens 256 KB,
//   Zeitlimit zu vLLM 120 s.
// - KEINE Inhalte ins Log (Behandlungsnotizen = Gesundheitsdaten). Nur Zeitpunkt, Dauer, Token-Zahlen,
//   Status und die Koepfe X-Pickadoc-Feature / X-Pickadoc-Client.
//
// VOR express.json mounten: der Koerper wird hier selbst gelesen (Groessengrenze, Streaming).

import http from "node:http";
import https from "node:https";
import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { log as standardLog } from "../log.js";

export const GRENZEN = {
  maxGleichzeitig: 3,
  schlangeMax: 20,
  warteMs: 60_000,
  koerperMaxBytes: 256 * 1024,
  zeitlimitMs: 120_000,
  maxTokensObergrenze: 4096,
  maxTokensStandard: 2048,
  retryAfterSek: 5,
};

const FEATURES = new Set(["support-tutor", "clonr-script", "demo-landingpage", "treatment-dictation"]);

function gleich(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) {
    // Laenge darf nicht frueh verraten werden: trotzdem einmal vergleichen.
    timingSafeEqual(bb, bb);
    return false;
  }
  return timingSafeEqual(ba, bb);
}

/** Einfache Ampel: n Plaetze, Schlange mit Obergrenze und Wartezeit. */
export function createAmpel({ plaetze, schlangeMax, warteMs }) {
  let belegt = 0;
  const schlange = [];
  function freigeben() {
    while (schlange.length) {
      const naechster = schlange.shift();
      if (naechster.erledigt) continue;
      naechster.erledigt = true;
      clearTimeout(naechster.timer);
      naechster.resolve(einmalFrei());
      return;
    }
    belegt -= 1;
  }
  function einmalFrei() {
    let frei = false;
    return () => {
      if (frei) return;
      frei = true;
      freigeben();
    };
  }
  return {
    /** Liefert eine Freigabe-Funktion oder null (Schlange voll / Wartezeit um). */
    holen() {
      if (belegt < plaetze) {
        belegt += 1;
        return Promise.resolve(einmalFrei());
      }
      if (schlange.length >= schlangeMax) return Promise.resolve(null);
      return new Promise((resolve) => {
        const eintrag = { resolve, erledigt: false, timer: null };
        eintrag.timer = setTimeout(() => {
          if (eintrag.erledigt) return;
          eintrag.erledigt = true;
          const i = schlange.indexOf(eintrag);
          if (i >= 0) schlange.splice(i, 1);
          resolve(null);
        }, warteMs);
        schlange.push(eintrag);
      });
    },
    stand() {
      return { belegt, wartend: schlange.length };
    },
  };
}

function koerperLesen(req, maxBytes) {
  return new Promise((resolve) => {
    const laenge = Number(req.headers["content-length"] || 0);
    if (laenge > maxBytes) {
      resolve({ zuGross: true });
      req.resume();
      return;
    }
    const teile = [];
    let groesse = 0;
    let fertig = false;
    req.on("data", (stueck) => {
      if (fertig) return;
      groesse += stueck.length;
      if (groesse > maxBytes) {
        fertig = true;
        resolve({ zuGross: true });
        req.resume();
        return;
      }
      teile.push(stueck);
    });
    req.on("end", () => {
      if (fertig) return;
      fertig = true;
      resolve({ daten: Buffer.concat(teile) });
    });
    req.on("error", () => {
      if (fertig) return;
      fertig = true;
      resolve({ abgebrochen: true });
    });
  });
}

/** Token-Zahlen aus einer OpenAI-Antwort (ohne Inhalt). */
function tokenZahlen(usage) {
  if (!usage || typeof usage !== "object") return {};
  const zahl = (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
  return {
    tokensEin: zahl(usage.prompt_tokens),
    tokensAus: zahl(usage.completion_tokens),
    tokensGesamt: zahl(usage.total_tokens),
  };
}

/** Bei Streams: die letzte usage-Angabe aus dem Ende des Datenstroms (nur Zahlen). */
function usageAusStreamEnde(ende) {
  const treffer = [...String(ende).matchAll(/"usage"\s*:\s*(\{[^{}]*\})/g)];
  if (!treffer.length) return {};
  try {
    return tokenZahlen(JSON.parse(treffer[treffer.length - 1][1]));
  } catch {
    return {};
  }
}

/**
 * Baut den Router. Alle Werte lassen sich fuer Tests uebergeben; im Betrieb kommen sie aus der .env.
 */
export function createLlmRouter(opts = {}) {
  const token = () => String(opts.token ?? process.env.LLM_SERVICE_TOKEN ?? "").trim();
  const chatBasis = String(opts.chatBasis ?? process.env.LLM_PROXY_CHAT_BASE ?? "http://100.77.30.98:8000/v1").replace(/\/+$/, "");
  const embedBasis = String(opts.embedBasis ?? process.env.LLM_PROXY_EMBED_BASE ?? "http://100.77.30.98:8218/v1").replace(/\/+$/, "");
  const chatModell = String(opts.chatModell ?? process.env.LLM_PROXY_CHAT_MODEL ?? "qwen3.6:35b-a3b");
  const g = { ...GRENZEN, ...(opts.grenzen || {}) };
  const log = opts.log || standardLog;

  const ampelChat = createAmpel({ plaetze: g.maxGleichzeitig, schlangeMax: g.schlangeMax, warteMs: g.warteMs });
  // Vektoren laufen auf der CPU (TEI), nicht auf vLLM: eigene Ampel, gleiche Regeln.
  const ampelEmbed = createAmpel({ plaetze: g.maxGleichzeitig, schlangeMax: g.schlangeMax, warteMs: g.warteMs });

  const router = Router();

  function behandeln(art) {
    const ampel = art === "chat" ? ampelChat : ampelEmbed;
    const ziel = art === "chat" ? `${chatBasis}/chat/completions` : `${embedBasis}/embeddings`;

    return async function llmRoute(req, res) {
      const start = Date.now();
      const feature = String(req.header("X-Pickadoc-Feature") || "").trim().slice(0, 40);
      const client = String(req.header("X-Pickadoc-Client") || "").trim().slice(0, 64);
      const eintrag = {
        route: art,
        feature: feature ? (FEATURES.has(feature) ? feature : "unbekannt") : undefined,
        client: /^[A-Za-z0-9_-]+$/.test(client) ? client : undefined,
      };
      const ende = (status, extra = {}) => {
        log.info("llm_proxy", { ...eintrag, status, ms: Date.now() - start, ...extra });
      };
      const fehler = (status, code, extraHeader) => {
        if (extraHeader) res.set(extraHeader);
        res.status(status).json({ error: { message: code, type: code, code } });
        ende(status, { grund: code });
      };

      // 1) Schluessel
      const soll = token();
      if (!soll) {
        req.resume();
        return fehler(503, "llm_service_token_not_configured");
      }
      const ist = String(req.header("X-Service-Token") || "").trim();
      if (!ist || !gleich(ist, soll)) {
        req.resume();
        return fehler(401, "unauthorized");
      }

      // 2) Koerper (hoechstens 256 KB)
      const gelesen = await koerperLesen(req, g.koerperMaxBytes);
      if (gelesen.abgebrochen) return ende(499, { grund: "client_abbruch" });
      if (gelesen.zuGross) return fehler(413, "payload_too_large");
      let body;
      try {
        body = JSON.parse(gelesen.daten.toString("utf8") || "{}");
      } catch {
        return fehler(400, "invalid_json");
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) return fehler(400, "invalid_json");

      // 3) Grenzen erzwingen
      let stream = false;
      if (art === "chat") {
        body.model = chatModell;
        let mt = Number(body.max_tokens ?? body.max_completion_tokens);
        if (!Number.isFinite(mt) || mt <= 0) mt = g.maxTokensStandard;
        mt = Math.min(Math.floor(mt), g.maxTokensObergrenze);
        body.max_tokens = mt;
        if ("max_completion_tokens" in body) body.max_completion_tokens = mt;
        if (!Array.isArray(body.messages) || !body.messages.length) return fehler(400, "messages_required");
        stream = body.stream === true;
      } else {
        // Das Feld model wird ignoriert: TEI hat genau ein Modell geladen.
        delete body.model;
        const input = body.input;
        if (!(typeof input === "string" || Array.isArray(input)) || (Array.isArray(input) && !input.length)) {
          return fehler(400, "input_required");
        }
        stream = false;
        delete body.stream;
      }
      eintrag.stream = stream || undefined;

      // 4) Platz holen (Telefonie hat Vorrang)
      const warteStart = Date.now();
      const frei = await ampel.holen();
      if (!frei) return fehler(429, "busy_try_later", { "Retry-After": String(g.retryAfterSek) });
      const wartezeit = Date.now() - warteStart;
      if (wartezeit > 5) eintrag.warteMs = wartezeit;
      if (req.socket?.destroyed || res.writableEnded) {
        frei();
        return ende(499, { grund: "client_abbruch" });
      }

      // 5) Weiterreichen
      const daten = Buffer.from(JSON.stringify(body), "utf8");
      const url = new URL(ziel);
      const modul = url.protocol === "https:" ? https : http;
      let fertig = false;
      const abschluss = (status, extra) => {
        if (fertig) return;
        fertig = true;
        clearTimeout(uhr);
        frei();
        ende(status, extra);
      };

      const anfrage = modul.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || (url.protocol === "https:" ? 443 : 80),
          path: url.pathname + url.search,
          method: "POST",
          headers: {
            "content-type": "application/json",
            "content-length": daten.length,
            accept: stream ? "text/event-stream" : "application/json",
            "accept-encoding": "identity",
          },
        },
        (antwort) => {
          const status = antwort.statusCode || 502;
          const typ = antwort.headers["content-type"] || (stream ? "text/event-stream" : "application/json");
          if (stream && status === 200) {
            res.status(200);
            res.set({ "Content-Type": typ, "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" });
            res.flushHeaders?.();
            let schwanz = "";
            antwort.on("data", (stueck) => {
              res.write(stueck);
              schwanz = (schwanz + stueck.toString("utf8")).slice(-4096);
            });
            antwort.on("end", () => {
              res.end();
              abschluss(status, usageAusStreamEnde(schwanz));
            });
            antwort.on("error", () => {
              try { res.end(); } catch { /* egal */ }
              abschluss(502, { grund: "upstream_abbruch" });
            });
            return;
          }
          const teile = [];
          antwort.on("data", (stueck) => teile.push(stueck));
          antwort.on("end", () => {
            const roh = Buffer.concat(teile);
            let zahlen = {};
            try {
              zahlen = tokenZahlen(JSON.parse(roh.toString("utf8"))?.usage);
            } catch { /* kein JSON: nur weiterreichen */ }
            if (!res.headersSent) {
              res.status(status);
              res.set("Content-Type", typ);
              res.end(roh);
            }
            abschluss(status, zahlen);
          });
          antwort.on("error", () => {
            if (!res.headersSent) fehler(502, "upstream_error");
            abschluss(502, { grund: "upstream_abbruch" });
          });
        },
      );

      const uhr = setTimeout(() => {
        anfrage.destroy(new Error("zeitlimit"));
        if (!res.headersSent) {
          res.status(504).json({ error: { message: "upstream_timeout", type: "upstream_timeout", code: "upstream_timeout" } });
        } else {
          try { res.end(); } catch { /* egal */ }
        }
        abschluss(504, { grund: "upstream_timeout" });
      }, g.zeitlimitMs);

      anfrage.on("error", () => {
        if (fertig) return;
        if (!res.headersSent) {
          res.status(502).json({ error: { message: "upstream_unreachable", type: "upstream_unreachable", code: "upstream_unreachable" } });
        } else {
          try { res.end(); } catch { /* egal */ }
        }
        abschluss(502, { grund: "upstream_unreachable" });
      });

      // Bricht die Gegenseite ab, sofort auch zu vLLM abbrechen: der Platz wird frei.
      res.on("close", () => {
        if (fertig) return;
        anfrage.destroy(new Error("client_abbruch"));
        abschluss(499, { grund: "client_abbruch" });
      });

      anfrage.end(daten);
    };
  }

  router.post("/chat/completions", behandeln("chat"));
  router.post("/embeddings", behandeln("embed"));
  // Alles andere unter /llm/v1: nichts verraten, auch nicht ob es den Pfad gibt.
  router.use((req, res) => {
    req.resume();
    res.status(404).json({ error: { message: "not_found", type: "not_found", code: "not_found" } });
  });

  router.stand = () => ({ chat: ampelChat.stand(), embed: ampelEmbed.stand() });
  return router;
}

export default createLlmRouter;
