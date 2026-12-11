import "dotenv/config";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import express from "express";
import { todayBerlin } from "./clara/daySchedule.js";
import { dokuAbendlauf } from "./clara/dokuWaechter.js";
import { runMorgenlauf } from "./clara/morgenlauf.js";
import { runNachtlauf } from "./clara/nachtlauf.js";
import { runProaktivSweep } from "./clara/interruptPolicy.js";
import { sweepRecallOutcomes, dailyInitiativeScan } from "./clara/recallCoach.js";
import { sweepAbsenceRebookings } from "./clara/absencePlanner.js";
import { ensureCatalog } from "./clara/patientCatalog.js";
import { getAssistantName } from "./shared/rufname.js";
import { sprechbarMiddleware } from "./clara/sprechbar.js";
import { listContextPatientIds } from "./clara/sttPatientNames.js";
import { runRetentionSweep } from "./brain/retention.js";
import { materializeDueJobs as qmMaterializeDueJobs } from "./qm/schedules.js";
import { runEscalationSweep as qmRunEscalationSweep } from "./qm/notify.js";
import { finalizeLisaCalls, startScheduledLisaCalls, callConfigured as lisaCallConfigured } from "./lisa/outbound.js";
import { syncLisaAgentTools } from "./lisa/agentTools.js";
import { ingestBiancaCalls, biancaConfigured } from "./bianca/ingest.js";
import { backfillAddressBook } from "./brain/addressBook.js";
import { runLenaLearnSweep } from "./lena/lenaLearn.js";
import { startMailScheduler } from "./mail/scheduler.js";
import { llmInfo } from "./mail/letterAI.js";
import { isLocalLlm } from "./mail/llm.js";
import { authMiddleware, AUTH_ENFORCED } from "./auth.js";
import admin from "./firebase.js";
import { log } from "./log.js";
import miscRouter from "./routes/misc.js";
import toolsRouter from "./routes/tools.js";
import bedienenRouter from "./routes/bedienen.js";
import einrichtungRouter from "./routes/einrichtung.js";
import qmRouter from "./routes/qm.js";
import brainRouter from "./routes/brain.js";
import claraSeiteRouter from "./routes/claraSeite.js";
import kontaktVerlaufRouter from "./routes/kontaktVerlauf.js";
import mailRouter from "./routes/mail.js";
import testtrainRouter from "./routes/testtrain.js";
import testlabRouter from "./routes/testlab.js";
import devicesRouter from "./routes/devices.js";
import lisaToolsRouter from "./routes/lisaTools.js";
import lisaTwilioRouter from "./routes/lisaTwilio.js";
import treatmentRouter from "./routes/treatment.js";
import claraSwitchRouter from "./routes/claraSwitch.js";
import pvsRouter from "./routes/pvs.js";
import hkpRouter from "./routes/hkp.js";
import zusageRouter from "./routes/zusage.js";
import kolleginToolsRouter from "./routes/kolleginTools.js";
import demoRouter from "./routes/demo.js";
import claraRouter from "./routes/clara.js";
import portalCreateRouter from "./routes/portalCreate.js";
import { sttBenchProxy } from "./routes/sttBench.js";
import { conformerBenchProxy } from "./routes/conformerBench.js";
import { qwenTtsProxy } from "./routes/qwenTtsProxy.js";
import { qwenAsrProxy } from "./routes/qwenAsrProxy.js";
import { voiceEnhanceProxy } from "./routes/voiceEnhanceProxy.js";
import lisaV8Proxy from "./routes/lisaV8Proxy.js";
import { createLlmRouter } from "./routes/llmProxy.js";
import { DEFAULT_CLIENT_ID, PUBLIC_BASE_URL, resolveClientId } from "./routes/_shared.js";
import { herkunft, programm, seite } from "./zugang.js";
import { fuerAlleMandanten } from "./tenants.js";
import { testRedirectMiddleware } from "./clara/testRedirect.js";
import { planrClaraSperre } from "./hkp/planrClara.js";
import { praxisKatalogNeu } from "./hkp/planrKatalog.js";


const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
// Qwen3-TTS (5090:8213) fuer ClonR. VOR express.json, sonst ist der POST-Body weg.
app.use("/qwen-tts", qwenTtsProxy);
app.use("/qwen-asr", qwenAsrProxy);
app.use("/voice-enhance", voiceEnhanceProxy);
// Lisa V8 (Auftragsannahme im LAN) fuer die Plattform. VOR express.json: der Koerper geht roh durch.
app.use("/lisa-v8", lisaV8Proxy);
// LLM-Zugang fuer die Cloud Functions (Qwen + Vektoren, eigener Schluessel LLM_SERVICE_TOKEN).
// VOR express.json und VOR der Anmeldung: die Route prueft ihren Schluessel selbst und liest den Koerper selbst.
app.use("/llm/v1", createLlmRouter());
// 25mb: Nadines Composer erlaubt bis 15 MB Anhaenge pro Mail; base64 in JSON
// blaeht das auf ~20 MB auf. Mit dem alten 8mb-Limit scheiterte /mail/send ab
// ~6 MB echter Dateigroesse mit einem nichtssagenden HTTP 413.
app.use(express.json({ limit: "25mb" }));

// Request id + structured access log. We log method, route path (NOT the query
// string, which can carry patient names in ?q=), status, duration and the
// resolved tenant — never PII. The id is echoed in X-Request-Id for tracing.
app.use((req, res, next) => {
  const requestId = req.header("X-Request-Id") || randomUUID();
  req.requestId = requestId;
  res.set("X-Request-Id", requestId);
  const start = Date.now();
  res.on("finish", () => {
    log.info("request", {
      requestId,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      ms: Date.now() - start,
      clientId: req.auth?.clientId || undefined,
      auth: req.auth?.kind || undefined,
      // Zugang (zugang.js): woher, womit, welches Programm, von welcher Seite. Keine Adresse, kein Inhalt.
      herkunft: herkunft(req),
      mit: req.zugang?.mit,
      programm: programm(req),
      seite: seite(req),
      wuerde: req.zugang?.wuerde,
      abgelehnt: req.zugang?.abgelehnt,
      uebergang: req.zugang?.uebergang,
    });
  });
  next();
});

// CORS: the platform (CalendR) runs on a different origin and calls the session
// endpoints from the browser. Allow it. ALLOWED_ORIGINS (comma-separated) locks
// this down in production; default "*" is fine for local dev.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "*").trim();
app.use((req, res, next) => {
  const origin = req.header("Origin");
  if (ALLOWED_ORIGINS === "*") {
    res.set("Access-Control-Allow-Origin", origin || "*");
  } else if (origin && ALLOWED_ORIGINS.split(",").map((s) => s.trim()).includes(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
  }
  res.set("Vary", "Origin");
  res.set("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
  // ngrok-skip-browser-warning: das Frontend sendet ihn, damit der ngrok-Tunnel
  // (Produktion) keine Interstitial-Seite vor API-Antworten schaltet.
  res.set("Access-Control-Allow-Headers", "Content-Type,Authorization,X-Client-Id,X-Service-Token,X-User-Id,X-User-Admin,ngrok-skip-browser-warning");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// iOS-Kopplung: token-spezifisches Manifest. Apple gibt einer zum
// Home-Bildschirm hinzugefuegten Web-App einen EIGENEN Speicher, getrennt von
// Safari — der vor dem Hinzufuegen in Safari zwischengespeicherte QR-Token ist
// darin unsichtbar. Folge: die App startet an ihrer start_url (call.html),
// findet keinen Code und landet auf "kein Verbindungscode gefunden".
// Loesung: Wenn die Kopplungsseite das Manifest mit ?c=&t= anfordert, backen
// wir den Code in die start_url -> die installierte App startet direkt auf
// pair.html MIT dem Code, ganz ohne Safari-Speicher. Muss VOR express.static
// stehen, sonst gewinnt die statische Datei. no-store, damit iOS den Token
// nicht aus dem Cache zieht.
app.get("/m/manifest.webmanifest", async (req, res) => {
  const c = String(req.query.c || "").trim();
  const t = String(req.query.t || "").trim();
  // Ruf-Name (Phase W-NAME): der Homescreen-Name der installierten App folgt
  // dem Praxis-Namen; ohne c-Parameter oder ohne gesetzten Namen bleibt "Clara".
  const aName = c ? await getAssistantName(c) : "Clara";
  const manifest = {
    name: `${aName} – Praxis-Assistentin`,
    short_name: aName,
    description: `${aName} ruft Sie an: Briefings und Rückfragen Ihrer Praxis-KI direkt aufs Handy.`,
    display: "standalone",
    background_color: "#0a1322",
    theme_color: "#0a1322",
    scope: "/m/",
    start_url: (c && t)
      ? `/m/pair.html?c=${encodeURIComponent(c)}&t=${encodeURIComponent(t)}`
      : "/m/call.html",
    icons: [
      { src: "/m/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/m/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/m/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  res.set("Content-Type", "application/manifest+json");
  res.set("Cache-Control", "no-store");
  res.json(manifest);
});

// Home-Bildschirm-Name (04.12.2026, Michael: App hiess nach dem Hinzufuegen
// "Clara" statt des Namens der Praxis). iOS schlaegt beim "Zum Home-Bildschirm"
// den Wert aus apple-mobile-web-app-title bzw. <title> vor, so wie er im
// ausgelieferten HTML steht; das spaetere Umschreiben per JS greift nicht
// verlaesslich. Deshalb backt der Server den Ruf-Namen der Praxis schon ins
// HTML, sobald die Seite mit ?c= (QR-Link) aufgerufen wird. Ohne c bleibt die
// statische Datei unveraendert (express.static weiter unten).
const _pairHtmlPfad = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "m", "pair.html");
app.get("/m/pair.html", async (req, res, next) => {
  const c = String(req.query.c || "").trim();
  if (!c) return next();
  try {
    const { readFile } = await import("node:fs/promises");
    const aName = await getAssistantName(c);
    const html = await readFile(_pairHtmlPfad, "utf8");
    const attr = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
    const t = String(req.query.t || "").trim();
    const mHref = `/m/manifest.webmanifest?c=${encodeURIComponent(c)}${t ? `&t=${encodeURIComponent(t)}` : ""}`;
    const out = html
      .replace(/<title>[^<]*<\/title>/, `<title>${attr(aName)}</title>`)
      .replace(/<meta name="apple-mobile-web-app-title" content="[^"]*"\s*\/?>/, `<meta name="apple-mobile-web-app-title" content="${attr(aName)}" />`)
      .replace(/<link rel="manifest" href="[^"]*"\s*\/?>/, `<link rel="manifest" href="${attr(mHref)}" />`);
    res.set("Content-Type", "text/html; charset=utf-8");
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.send(out);
  } catch (e) {
    log.warn?.("pair.name_backen_fehler", { error: String(e?.message || e) });
    next();
  }
});

// iPad-Arbeitsplatz-Manifest — gleiche iOS-Falle wie beim Handy: die installierte
// App hat einen eigenen Speicher, der in Safari getippte Code ist darin unsichtbar.
// Loesung analog: fordert ipad.html das Manifest mit ?code= an, backen wir den
// Code in die start_url -> die installierte App startet auf ipad.html MIT dem Code
// (koppelt sich dort push-frei selbst). Ohne Code startet sie direkt in der App.
app.get("/m/ipad.webmanifest", (req, res) => {
  const code = String(req.query.code || "").trim();
  const manifest = {
    name: "pickadoc – Arbeitsplatz",
    short_name: "pickadoc",
    description: "Behandlungszimmer am iPad: Clara Sprechzimmer & Lena Dokumentation.",
    display: "standalone",
    orientation: "any",
    background_color: "#0b0410",
    theme_color: "#0b0410",
    scope: "/m/",
    start_url: code ? `/m/ipad.html?code=${encodeURIComponent(code)}` : "/m/ipad-app.html",
    icons: [
      { src: "/m/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/m/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/m/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  res.set("Content-Type", "application/manifest+json");
  res.set("Cache-Control", "no-store");
  res.json(manifest);
});

// Companion-Seiten (Handy/iPad) NIE cachen — sonst zeigt eine installierte
// Home-Bildschirm-App (iOS cached start_url hartnaeckig) veraltete Stände, obwohl
// der Server längst die neue Oberfläche ausliefert. Muss VOR express.static stehen.
// Gilt auch fuer die Lena-JS-Module: am 21.07. lief das iPad stundenlang mit
// altem lena-doku-template-zahn.js aus dem Safari-Cache (?v= nicht gebumpt) —
// Befund-Diktate verschwanden, obwohl der Server laengst den Fix auslieferte.
app.use((req, res, next) => {
  if (/^\/m\/(ipad|ipad-app|preview|pair|call|lena-01|cx7|clara-tour|clara-testreport)\.html$/.test(req.path) ||
      /^\/m\/lena-01\//.test(req.path) ||
      /^\/m\/lena-[\w-]+\.js$/.test(req.path)) {
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  }
  next();
});

// STT-Bench (Mikrofon-Vergleich) hinter demselben Tunnel wie MAS.
// VOR static + Auth: die Seite ist oeffentlich (kein Login, nur HTTPS fuers Mic).
app.use("/stt-bench", sttBenchProxy);
// Conformer-Live-Test (ehemals stt.pickadoc-tunnel.com) — eigener GPU-Prozess.
app.use("/stt", conformerBenchProxy);

app.use(express.static(path.join(__dirname, "..", "public")));

// Authentication: verify the caller (Firebase ID token or service secret) before
// any route runs. Public routes (/health, PIN-gated phone endpoints) are allowed
// through inside the middleware. See src/auth.js.
app.use(authMiddleware());

// ---------------------------------------------------------------------------
// Domaenen-Router (W1.2-Split, 04.07.2026). Jede Route traegt ihren vollen
// Original-Pfad; gemountet wird ohne Prefix, daher identisches Matching wie
// vor dem Split. REIHENFOLGE WICHTIG: clara MUSS zuletzt kommen, weil es die
// /clara/:clientId-Catch-all-Seiten enthaelt - qm (/clara/qm/*) und devices
// (/clara/devices*) muessen vorher greifen.
// ---------------------------------------------------------------------------
app.use(miscRouter);
// Testlabor-Torwaechter VOR den Werkzeugen: nur mit ausdruecklichem Kennzeichen
// aktiv, dann Positivliste — alles Unbekannte wird verweigert statt ausgefuehrt
// (Vorfall 27.07.2026, siehe clara/testRedirect.js).
app.use(testRedirectMiddleware(resolveClientId));
// Werkzeug-Antworten ohne Datenbank-Vermerke vorlesen (clara/sprechbar.js).
app.use(sprechbarMiddleware());
// PlanR-Standalone: nur Patientensuche + HKP + Rueckgaengig (hkp/planrClara.js).
app.use(planrClaraSperre(resolveClientId));
app.use(toolsRouter);
app.use(bedienenRouter);
app.use(einrichtungRouter);
app.use(qmRouter);
app.use(brainRouter);
app.use(claraSeiteRouter);
app.use(kontaktVerlaufRouter);
app.use(portalCreateRouter);
app.use(mailRouter);
app.use(testtrainRouter);
app.use(testlabRouter);
app.use(devicesRouter);
app.use(lisaToolsRouter);
app.use(lisaTwilioRouter);
app.use(treatmentRouter);
app.use(claraSwitchRouter);
app.use(pvsRouter);
// HKP per Sprache + HKP-Register fuer PlanR (/planr/* praxisschluessel-gesichert).
app.use(hkpRouter);
// Online-Zusage aus Recall-SMS (oeffentlich, token-gesichert) — vor dem
// Clara-Catch-all mounten.
app.use(zusageRouter);
// KI-Kolleginnen (09.12.2026): Blatt, Diana-Lage, Vera-Videos - nur neue /tools/*-Pfade.
app.use(kolleginToolsRouter);
// Erlebnis-Demo, interaktiver Weg (oeffentlich, ticket-gesichert) — ebenfalls
// vor dem Clara-Catch-all.
// Weiche (Chef 19.08.2026, docs/DEMO_TRENNUNG.md): Standard AUS — die Demo
// laeuft allein auf Port 4010 (start-demo-mas.ps1). Nur mit
// DEMO_IM_HAUPTPROZESS=1 haengt sie noch im Hauptprozess. Clara-Router
// und Clara v7 werden hier nicht veraendert.
if (process.env.DEMO_IM_HAUPTPROZESS === "1") {
  app.use(demoRouter);
}
app.use(claraRouter);


// Unknown route -> consistent JSON 404 (never an HTML/empty body).
app.use((req, res) => {
  res.status(404).json({ ok: false, error: "not_found", path: req.path });
});

// Central error handler: any error thrown/forwarded from a route lands here with
// a consistent shape. 4-arg signature is required for Express to treat it as the
// error handler. Avoids leaking stack traces to clients.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number(err?.status || err?.statusCode) || 500;
  log.error("request error", { requestId: req.requestId, method: req.method, path: req.path, status, err });
  if (res.headersSent) return;
  res.status(status).json({ ok: false, error: String(err?.message || err) || "internal_error" });
});

// Don't let a stray rejection/exception silently kill the process unseen.
process.on("unhandledRejection", (reason) => {
  log.error("unhandledRejection", { err: reason instanceof Error ? reason : new Error(String(reason)) });
});
let fatalExitScheduled = false;
process.on("uncaughtException", (err) => {
  log.error("uncaughtException", { err });
  // Nach einer ungefangenen Exception ist der Prozesszustand unbekannt.
  // Insbesondere EADDRINUSE durfte bisher als scheinbar laufender Zombie
  // weiterleben. Kurz Zeit zum Schreiben des strukturierten Logs geben, dann
  // mit Fehlercode beenden, damit der Waechter eindeutig reagieren kann.
  if (!fatalExitScheduled) {
    fatalExitScheduled = true;
    setTimeout(() => process.exit(1), 100);
  }
});

const PORT = Number(process.env.PORT || 4000);

function startEventLoopWatchdog() {
  const intervalMs = 1000;
  let lastTick = Date.now();
  let lastWarning = 0;
  const timer = setInterval(() => {
    const now = Date.now();
    const lagMs = Math.max(0, now - lastTick - intervalMs);
    lastTick = now;
    if (lagMs >= 1000 && now - lastWarning >= 30000) {
      lastWarning = now;
      log.warn("event_loop.lag", { lagMs });
    }
  }, intervalMs);
  timer.unref?.();
}

// DSGVO guard: patient content must stay on the practice network. If the LLM
// endpoint is not local/private, warn loudly — and refuse to start when
// MAS_LLM_REQUIRE_LOCAL=1, so a misconfigured cloud endpoint can't leak data.
function assertLocalLlm() {
  const info = llmInfo();
  const local = isLocalLlm(info.base);
  if (local) {
    log.info("llm endpoint local", { base: info.base, model: info.model });
    return;
  }
  if (String(process.env.MAS_LLM_REQUIRE_LOCAL || "") === "1") {
    log.error("llm endpoint NOT local — refusing to start (MAS_LLM_REQUIRE_LOCAL=1)", { base: info.base });
    process.exit(1);
  }
  log.warn("llm endpoint is NOT local — patient data may leave the practice network", { base: info.base, model: info.model });
}

// Aktuelle öffentliche Backend-URL nach Firestore veröffentlichen
// (settings/masRuntime, public read). Die deployte Web-App löst die MAS-URL
// ZUR LAUFZEIT von dort auf — die Cloudflare-Quick-Tunnel-URL wechselt bei
// jedem Tunnel-Neustart, eine im Frontend-Build eingebackene URL veraltet
// zwangsläufig ("Failed to fetch" beim Handy-Koppeln). Nur HTTPS-URLs werden
// veröffentlicht, damit ein lokaler Dev-Boot (127.0.0.1) die Produktion
// niemals umbiegt.
async function publishRuntimeConfig() {
  if (!PUBLIC_BASE_URL.startsWith("https://")) {
    log.info("runtime config not published (PUBLIC_BASE_URL not public https)", { baseUrl: PUBLIC_BASE_URL });
    return;
  }
  try {
    await admin.firestore().collection("settings").doc("masRuntime").set({
      baseUrl: PUBLIC_BASE_URL.replace(/\/+$/, ""),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    log.info("runtime config published", { baseUrl: PUBLIC_BASE_URL });
  } catch (e) {
    log.warn("runtime config publish failed", { err: String(e?.message || e) });
  }
}

// W-OUTREACH-2: Lisas Kalender-Webhook-Tools (offer_slots/book_slot) am
// ElevenLabs-Agenten mit der AKTUELLEN öffentlichen URL verdrahten. Die
// Tunnel-URL wechselt bei Neustarts — ohne diesen Abgleich zeigen die Tools
// ins Leere und Lisa kann im Gespräch nicht mehr buchen. Best-effort: ein
// Fehler hier darf den Boot nie stoppen.
async function syncLisaTools() {
  try {
    const r = await syncLisaAgentTools({ baseUrl: PUBLIC_BASE_URL });
    if (!r.ok) log.info("lisa agent tools not synced", { reason: r.reason });
  } catch (e) {
    log.warn("lisa agent tools sync failed", { err: String(e?.message || e) });
  }
}

// WebSocket-Proxys hinter dem Named-Tunnel (mas.pickadoc-tunnel.com):
//   /lena-stt  ->  ws://127.0.0.1:8140/stt   (Live-Lena)
//   /stt       ->  ws://127.0.0.1:8155/stt   (Conformer-Bench, ehem. stt.pickadoc-tunnel.com)
// /stt-bench ist HTTP-only (Vergleichs-Bench) und darf hier NICHT mitmatchen.
const LENA_STT_PORT = Number(process.env.LENA_STT_PORT || 8140);
const CONFORMER_BENCH_PORT = Number(process.env.CONFORMER_BENCH_PORT || 8155);
const server = http.createServer(app);
server.once("error", (err) => {
  log.error("server.listen_error", { port: PORT, err });
  if (!fatalExitScheduled) {
    fatalExitScheduled = true;
    setTimeout(() => process.exit(1), 100);
  }
});

function proxyWsUpgrade(req, socket, head, { port, targetPath, name }) {
  const headers = { ...req.headers, host: `127.0.0.1:${port}` };
  const proxyReq = http.request({
    hostname: "127.0.0.1",
    port,
    path: targetPath,
    method: "GET",
    headers,
  });
  proxyReq.on("upgrade", (proxyRes, proxySocket, proxyHead) => {
    const lines = ["HTTP/1.1 101 Switching Protocols"];
    for (const [k, v] of Object.entries(proxyRes.headers)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) v.forEach((x) => lines.push(`${k}: ${x}`));
      else lines.push(`${k}: ${v}`);
    }
    lines.push("", "");
    socket.write(lines.join("\r\n"));
    if (proxyHead?.length) socket.write(proxyHead);
    proxySocket.pipe(socket);
    socket.pipe(proxySocket);
  });
  proxyReq.on("error", (err) => {
    log.warn(`${name} proxy upgrade failed`, { err: String(err?.message || err) });
    try { socket.write("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n"); } catch { /* noop */ }
    try { socket.destroy(); } catch { /* noop */ }
  });
  socket.on("error", () => { try { proxyReq.destroy(); } catch { /* noop */ } });
  proxyReq.end();
}

server.on("upgrade", (req, socket, head) => {
  const rawUrl = String(req.url || "");
  let port;
  let name;
  if (rawUrl.startsWith("/lena-stt")) {
    port = LENA_STT_PORT;
    name = "lena-stt";
  } else if (rawUrl === "/stt" || rawUrl.startsWith("/stt?")) {
    port = CONFORMER_BENCH_PORT;
    name = "conformer-bench";
  } else {
    socket.destroy();
    return;
  }
  let targetPath = "/stt";
  try {
    const u = new URL(rawUrl, "http://127.0.0.1");
    targetPath = "/stt" + (u.search || "");
  } catch {
    /* keep /stt */
  }
  proxyWsUpgrade(req, socket, head, { port, targetPath, name });
});

// Lena-Provider registrieren (GUARDED, 23.07.2026): ein defektes oder neu
// gebautes Lena darf den Server-Boot NICHT verhindern. Schlaegt der Import fehl,
// bleiben nur Lenas Doku-Funktionen deaktiviert (sichere Defaults ueber
// shared/lenaBridge) — Clara und der restliche Server laufen unbeschadet weiter.
try {
  await import("./lena/register.js");
  log.info("lena provider registered");
} catch (e) {
  log.warn("lena provider not loaded", { error: String(e?.message || e) });
}

// W-MANDANT-2 (30.08.2026): Hintergrundjobs laufen ueber fuerAlleMandanten()
// (src/tenants.js) fuer JEDEN aktiven Mandanten, nicht mehr fest fuer
// DEFAULT_CLIENT_ID. Solange die Registry nur [meddent] liefert, ist das
// Verhalten byte-identisch zu vorher. Notaus: MAS_MULTI_TENANT_SCHEDULER=0.

server.listen(PORT, () => {
  startEventLoopWatchdog();
  assertLocalLlm();
  log.info("backend listening", { port: PORT, authEnforced: AUTH_ENFORCED, lenaSttProxy: LENA_STT_PORT });
  publishRuntimeConfig();
  syncLisaTools();
  startMailScheduler();
  // Namenskatalog vorwaermen: sonst zahlt der ERSTE Anrufer nach einem Neustart
  // die Ladezeit (aus der Datei ~0,4 s, beim allerersten Aufbau ~2,5 s).
  // Fehler sind unkritisch — die Suche laeuft dann wie vor dem Katalog.
  // Zweiter Anlaufweg der Suche (Termin-Patienten als Kontext) gleich mit —
  // sonst zahlt der erste Anrufer dessen Aufbau (gemessen: rund 9 s).
  if (DEFAULT_CLIENT_ID) {
    fuerAlleMandanten("patient_search_warmup", async (cid) => {
      const [c, ids] = await Promise.all([
        ensureCatalog(cid),
        listContextPatientIds(cid).catch(() => []),
      ]);
      log.info("patient search warm", { clientId: cid, names: c?.count || 0, contextIds: ids.length });
    });
  }
  // Praxis-Wissen je Mandant: Analogpositionen, Eigenlabor, BEL und Leistungsketten aus dem PVS der
  // Praxis (über PlanR) ohne Preise in Claras Wissensbasis. Gleicher Katalog = nur ein Hash-Vergleich.
  // Nach einem PVS-Abgleich meldet PlanR sofort (POST /planr/praxis-wissen). Notaus: MAS_PRAXIS_WISSEN=0.
  if (DEFAULT_CLIENT_ID && process.env.MAS_PRAXIS_WISSEN !== "0") {
    const praxisWissenLauf = () => fuerAlleMandanten("praxis_wissen", async (cid) => {
      const r = await praxisKatalogNeu(cid);
      if (r?.neu) log.info("praxis_wissen neu", { clientId: cid, zeilen: r.zeilen, eingebettet: r.eingebettet });
    });
    setTimeout(praxisWissenLauf, 30_000);
    setInterval(praxisWissenLauf, 30 * 60_000);
  }
  // Lisa call finalizer: fetch transcripts of finished outbound calls and
  // write the outcome to the shared brain. Cheap no-op when nothing is calling.
  // BEWUSST nur DEFAULT_CLIENT_ID (W-MANDANT, Chef 30.08.2026): Das ist die
  // alte ElevenLabs-Strecke — sie wird durch die neue TelefonKI-Lisa ersetzt
  // und nicht mehr mandantenfaehig ausgebaut.
  if (lisaCallConfigured() && DEFAULT_CLIENT_ID) {
    setInterval(() => {
      finalizeLisaCalls(DEFAULT_CLIENT_ID).catch((e) =>
        log.warn("lisa.finalize_loop_error", { error: String(e?.message || e) })
      );
      // L4 (29.07.2026): nachts eingeplante Anrufe im Anruf-Fenster waehlen.
      startScheduledLisaCalls(DEFAULT_CLIENT_ID).catch((e) =>
        log.warn("lisa.scheduled_loop_error", { error: String(e?.message || e) })
      );
    }, 15_000);
    log.info("lisa finalizer enabled", { intervalMs: 15_000 });
  }

  // Bianca-Ingest (Telefon-Loop, 12.06.2026): beendete Inbound-Gespräche des
  // ConvAI-Agenten als bianca_call-Events ins Praxisgedächtnis holen — damit
  // Clara Anrufe kennt ("Waren Anrufe für mich da?") und Rückrufer für Bianca
  // Kontext haben. Billig im Leerlauf (eine Listen-Abfrage pro Takt).
  // BEWUSST nur DEFAULT_CLIENT_ID: alte ElevenLabs-ConvAI-Strecke, Nachfolger
  // ist die TelefonKI-Bianca (die schreibt ihr Gedaechtnis selbst, je Mandant).
  if (biancaConfigured() && DEFAULT_CLIENT_ID) {
    setInterval(() => {
      ingestBiancaCalls(DEFAULT_CLIENT_ID, { port: PORT }).catch((e) =>
        log.warn("bianca.ingest_loop_error", { error: String(e?.message || e) })
      );
    }, 30_000);
    log.info("bianca ingest enabled", { intervalMs: 30_000 });
  }

  // Kalender fuellen ueber Clara und Lisa (Michael 07.12.2026): laufende Zeitraeume jede Minute weiterfuehren.
  // Nur mit MAS_LUECKE_LISA=1; ohne laufenden Zeitraum eine Abfrage je Praxis und Minute.
  if (DEFAULT_CLIENT_ID && process.env.MAS_LUECKE_LISA === "1") {
    setInterval(() => {
      import("./clara/zeitraumLauf.js").then(({ takt }) => fuerAlleMandanten("zeitraum.takt", (cid) => takt(cid)))
        .catch((e) => log.warn("zeitraum.takt_import", { error: String(e?.message || e) }));
    }, 60_000);
    // Freigabe im Probeanruf startet den Lauf von selbst (Michael 11.12.2026). Nur Praxen mit wartendem Probeanruf.
    setInterval(async () => {
      try {
        const { mitProbeanruf } = await import("./clara/lueckeDelegieren.js");
        const praxen = mitProbeanruf();
        if (!praxen.length) return;
        const { probeFreigabeStarten } = await import("./routes/tools.js");
        for (const cid of praxen) await probeFreigabeStarten(cid).catch((e) => log.warn("luecke.freigabe_start_fehler", { clientId: cid, error: String(e?.message || e).slice(0, 200) }));
      } catch (e) { log.warn("luecke.freigabe_takt", { error: String(e?.message || e) }); }
    }, 10_000);
  }

  // Adressbuch-Backfill: Bestands-Telefonate (Brain) und Nummern aus Mail-
  // Signaturen einmalig ins geteilte Adressbuch holen. Marker-Dokument macht
  // Folge-Starts zum No-op (je Mandant).
  if (DEFAULT_CLIENT_ID) {
    fuerAlleMandanten("addressbook.backfill", (cid) => backfillAddressBook(cid));
  }

  if (lisaCallConfigured() && DEFAULT_CLIENT_ID) {

    // Recall-Sweep: ordnet beendete Lisa-Calls den Anruflisten zu, bucht
    // Zusagen direkt fest und schickt SMS-Fallbacks. NICHT billig im Leerlauf
    // (Messung 14.08.2026): listCases laedt jede Runde die 100 zuletzt
    // geaenderten Faelle = 144k Reads/Tag bei 60 s. Ein Lisa-Anruf dauert
    // selbst Minuten — 5-Minuten-Takt verzoegert nur die Ergebnis-Zuordnung,
    // nie das Ergebnis. Notaus/Feintuning: MAS_RECALL_SWEEP_INTERVAL_MS.
    setInterval(() => {
      fuerAlleMandanten("recall.sweep", (cid) => sweepRecallOutcomes(cid));
    }, Math.max(60_000, Number(process.env.MAS_RECALL_SWEEP_INTERVAL_MS || 300_000)));

    // Abwesenheits-Rückkanal: erkennt Neubuchungen abgesagter Patienten und
    // schreibt die Verschiebe-Notiz in den neuen Termin (Kalender-Quittung).
    setInterval(() => {
      fuerAlleMandanten("absence.sweep", (cid) => sweepAbsenceRebookings(cid));
    }, 300_000);

    // Datensparsamkeit: täglicher Aufräumlauf (ab 3 Uhr nachts, einmal pro
    // Tag JE Mandant). Löscht Nachrichten, Tickets und Gedächtnis-Einträge
    // älter als RETENTION_DAYS endgültig — idempotent, daher unkritisch bei
    // Neustarts.
    const retentionTag = new Map(); // cid -> Tag des letzten Laufs
    setInterval(() => {
      const hh = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }).format(new Date()));
      const today = todayBerlin();
      if (hh < 3) return;
      fuerAlleMandanten("retention.daily", async (cid) => {
        if (retentionTag.get(cid) === today) return;
        retentionTag.set(cid, today);
        const out = await runRetentionSweep(cid);
        log.info("retention.daily_run", { clientId: cid, ...out });
      });
    }, 1_800_000);
  }

  // Recall-Initiative: Abend-Scan (ab 18 Uhr für MORGEN) + Morgen-Scan (ab
  // 7:30 für HEUTE). Läuft je einmal pro Tag; der Push selbst ist zusätzlich
  // über lastPushDay dedupliziert (max. 1 Push pro Tag, Entscheidung Chef).
  if (DEFAULT_CLIENT_ID) {
    const initiativeRuns = { evening: new Map(), morning: new Map() }; // cid -> Tag
    setInterval(() => {
      const now = new Date();
      const berlinHM = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
      const [hh, mm] = berlinHM.split(":").map(Number);
      const today = todayBerlin();
      fuerAlleMandanten("recall.initiative", async (cid) => {
        if (hh >= 18 && initiativeRuns.evening.get(cid) !== today) {
          initiativeRuns.evening.set(cid, today);
          const tomorrow = new Date(now.getTime() + 86400000);
          const tIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(tomorrow);
          const out = await dailyInitiativeScan(cid, { targetDate: tIso, publicBaseUrl: PUBLIC_BASE_URL });
          log.info("recall.evening_scan", { clientId: cid, date: tIso, worthIt: out.worthIt, pushed: out.pushed });
        } else if ((hh > 7 || (hh === 7 && mm >= 30)) && hh < 12 && initiativeRuns.morning.get(cid) !== today) {
          initiativeRuns.morning.set(cid, today);
          const out = await dailyInitiativeScan(cid, { targetDate: today, publicBaseUrl: PUBLIC_BASE_URL });
          log.info("recall.morning_scan", { clientId: cid, date: today, worthIt: out.worthIt, pushed: out.pushed });
        }
      });
    }, 5 * 60_000);
    log.info("recall initiative scheduler enabled");
  }

  // Morgenlauf (W-STABIL-6, 28.07.2026): vor Praxisbeginn Faehigkeits-Ping +
  // Verkaufskern-Register (SAFE-Modus, keine echten Pushes/SMS aus den Tests),
  // Ergebnis als EIN Push aufs Handy. Einmal pro Tag, Fenster bis 12 Uhr,
  // damit ein spaeter MAS-Start den Lauf nachholt. Not-Aus: CLARA_MORGENLAUF=0.
  if (DEFAULT_CLIENT_ID && process.env.CLARA_MORGENLAUF !== "0") {
    const zeit = /^(\d{1,2}):(\d{2})$/.exec((process.env.CLARA_MORGENLAUF_ZEIT || "06:30").trim());
    const zH = zeit ? Number(zeit[1]) : 6;
    const zM = zeit ? Number(zeit[2]) : 30;
    const lastMorgenlauf = new Map(); // cid -> Tag des letzten Laufs
    setInterval(() => {
      const berlinHM = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
      const [hh, mm] = berlinHM.split(":").map(Number);
      const today = todayBerlin();
      if (!((hh > zH || (hh === zH && mm >= zM)) && hh < 12)) return;
      fuerAlleMandanten("morgenlauf", async (cid) => {
        if (lastMorgenlauf.get(cid) === today) return;
        lastMorgenlauf.set(cid, today);
        const out = await runMorgenlauf(cid, { publicBaseUrl: PUBLIC_BASE_URL });
        log.info("morgenlauf.scheduled_run", { clientId: cid, ok: out.ok, body: out.body || "", pushed: out.pushed?.ok });
      });
    }, 5 * 60_000);
    log.info("morgenlauf scheduler enabled", { zeit: `${String(zH).padStart(2, "0")}:${String(zM).padStart(2, "0")}` });
  }

  // Nachtlauf (06.10.2026): Pruefliste aus dem Gespraechsprotokoll des Vortags
  // + Voll-Gate (SAFE). Einmal pro Nacht, Fenster bis 05:00, damit der
  // Morgenlauf um 06:30 das Ergebnis melden kann. Not-Aus: CLARA_NACHTLAUF=0.
  if (process.env.CLARA_NACHTLAUF !== "0") {
    const zeit = /^(\d{1,2}):(\d{2})$/.exec((process.env.CLARA_NACHTLAUF_ZEIT || "02:30").trim());
    const nH = zeit ? Number(zeit[1]) : 2;
    const nM = zeit ? Number(zeit[2]) : 30;
    let letzterNachtlauf = "";
    setInterval(() => {
      const berlinHM = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
      const [hh, mm] = berlinHM.split(":").map(Number);
      const today = todayBerlin();
      if (!((hh > nH || (hh === nH && mm >= nM)) && hh < 5) || letzterNachtlauf === today) return;
      letzterNachtlauf = today;
      runNachtlauf().then((out) => log.info("nachtlauf.scheduled_run", { ok: out.ok, code: out.code ?? null }))
        .catch((e) => log.warn?.("nachtlauf.failed", { error: String(e?.message || e) }));
    }, 5 * 60_000);
    log.info("nachtlauf scheduler enabled", { zeit: `${String(nH).padStart(2, "0")}:${String(nM).padStart(2, "0")}` });
  }

  // QM (Julia): wiederkehrende Erinnerungen zu fälligen Jobs materialisieren und
  // offene/überfällige Jobs erneut anstupsen bzw. eskalieren. Billig im Leerlauf
  // (zwei Firestore-Reads pro Takt). Push-Versand respektiert die Ruhezeiten.
  if (DEFAULT_CLIENT_ID) {
    setInterval(() => {
      fuerAlleMandanten("qm.scheduler", async (cid) => {
        await qmMaterializeDueJobs(cid, {});
        await qmRunEscalationSweep(cid, { publicBaseUrl: PUBLIC_BASE_URL });
      });
    }, 5 * 60_000);
    log.info("qm scheduler enabled", { intervalMs: 5 * 60_000 });
  }

  // Doku-Wächter (04.07.2026): Abendlauf ab 18 Uhr — fehlen Behandlungsdokus,
  // ruft Clara den Chef aktiv auf dem Handy an ("3 Dokus fehlen noch, fangen
  // wir mit Herrn X an ...") und arbeitet die Liste im Gespräch einzeln ab.
  // Anti-Nerv: der Lauf selbst dedupliziert auf einen Anruf pro Tag.
  if (DEFAULT_CLIENT_ID) {
    const lastDokuRun = new Map(); // cid -> Tag des letzten Laufs
    setInterval(() => {
      const hh = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hour12: false }).format(new Date()));
      const today = todayBerlin();
      if (!(hh >= 18 && hh < 21)) return;
      fuerAlleMandanten("doku.abendlauf", async (cid) => {
        if (lastDokuRun.get(cid) === today) return;
        lastDokuRun.set(cid, today);
        const out = await dokuAbendlauf(cid, { publicBaseUrl: PUBLIC_BASE_URL });
        log.info("doku.abendlauf", { clientId: cid, ...out });
      });
    }, 5 * 60_000);
    log.info("doku waechter scheduler enabled");
  }

  // Proaktiv-Engine (Masterplan Phase 5, 04.07.2026): alle 5 Minuten pruefen,
  // ob NEUE P0/P1-Punkte in der ASAP-Queue liegen. P0 -> ein aktiver Anruf pro
  // Tag, P1 -> Push in der naechsten Kalenderluecke (Budget 3/Tag). Der erste
  // Lauf markiert den Bestand nur als bekannt (Baseline) und meldet nichts.
  // Not-Aus: MAS_PROAKTIV=0 oder mas_config/proaktiv { enabled: false }.
  if (DEFAULT_CLIENT_ID && process.env.MAS_PROAKTIV !== "0") {
    setInterval(() => {
      fuerAlleMandanten("proaktiv.sweep", async (cid) => {
        const out = await runProaktivSweep(cid, { publicBaseUrl: PUBLIC_BASE_URL });
        if (out?.announced || out?.baselined) log.info("proaktiv.sweep_result", { clientId: cid, ...out });
      });
    }, 5 * 60_000);
    log.info("proaktiv scheduler enabled", { intervalMs: 5 * 60_000 });
  }

  // Lena Auto-Lernpfad (Chef 24.07.2026): promotet wiederkehrende Live-Korrekturen
  // vollautomatisch (kein human in the loop) in ein isoliertes Wissens-Overlay —
  // mit strengen Gates + LLM-Validierung (qwen3.6/5090). Billig im Leerlauf
  // (eine indizierte Query pro Takt). Not-Aus: MAS_LENA_LEARN=0.
  if (DEFAULT_CLIENT_ID && process.env.MAS_LENA_LEARN !== "0") {
    setInterval(() => {
      fuerAlleMandanten("lena.learn", async (cid) => {
        const out = await runLenaLearnSweep(cid, {});
        if (out?.promoted) log.info("lena.learn_promoted", { clientId: cid, promoted: out.promoted, list: out.promotedList });
      });
    }, 10 * 60_000);
    log.info("lena auto-learn scheduler enabled", { intervalMs: 10 * 60_000 });
  }
});
