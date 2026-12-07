// Clara-Kern (/clara/*): Sessions, Identifikation, Team, Sophie-Zuleitung, QR/Connect-Seiten.
// Mechanischer W1.2-Split aus server.js (04.07.2026): Pfade und Handler
// byte-identisch uebernommen, nur app. -> router. Kein Verhalten geaendert.
// MUSS als letzter Router gemountet werden (/clara/:clientId-Catch-alls).
import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import QRCode from "qrcode";
import { assertAppEnabled } from "../entitlements.js";
import { getClientSpecialty } from "../lena/specialty.js";
import { resolveSpec } from "../lena/domainKnowledge.js";
import { loadOverlay } from "../lena/lenaLearn.js";
import { claraZielFuer, createClaraSession } from "../clara/session.js";
import { nurV8Gesperrt, GERADE_NICHT_DA } from "../clara/v8Praxen.js";
import { intakeToAbsichten } from "../clara/billingIntake.js";
import { cacheSophieKatalog } from "../clara/sophieKatalog.js";
import { resolveAppointmentInfo, readAppointmentSegments, combineActiveSegments } from "../clara/treatmentDoc.js";
import { appendAbrechnungsHinweis, getAbrechnungsMemo, pruefeAbrechnung } from "../clara/dokuAbrechnung.js";
import { askWorkforce as wfAsk, setBetriebsferien as wfSetBetriebsferien, spokenBetriebsferien as wfSpokenBetriebsferien, parseDateFromText as wfParseDate } from "../clara/workforce.js";
import { createSession, endSession, setOperator } from "../clara/sessions.js";
import { listDirectory, upsertDirectoryEntry, removeDirectoryEntry } from "../clara/directory.js";
import { identifyByPin, listOperators, saveOperators, OPERATOR_ROLES, roleLabel } from "../clara/operators.js";
import { identifyByDevice, callOperator, consumePendingCallContext } from "../clara/devices.js";
import { standortMerken } from "../clara/websuche.js";
import { operatorZielFuer } from "../clara/operatorZiel.js";
import { getGreetingContext } from "../clara/greetingContext.js";
import { listPatientNamesForStt } from "../clara/sttPatientNames.js";
import { korrekturenLaden, korrekturMerken } from "../clara/sttKorrekturen.js";
import { leseNachtlauf, prueflisteLaden, prueflisteVerwerfen, runNachtlauf, testfallUebernehmen } from "../clara/nachtlauf.js";
import { runClaraHealth, statusPageHtml } from "../clara/health.js";
import { runMorgenlauf } from "../clara/morgenlauf.js";
import { recordToolError, recentToolErrors } from "../clara/toolErrors.js";
import { loadProof, proofToSvg } from "../clara/proofCard.js";
import { narrateChapter, chatGuide, synthClaraVoice, ttsConfigured } from "../clara/tourNarrate.js";
import { getAssistantName } from "../shared/rufname.js";
import { CLARA_PROFILE_ID, DEFAULT_CLIENT_ID, PUBLIC_BASE_URL, qmRoute, resolveClientId } from "./_shared.js";
import { loadBooking } from "../clara/booking.js";
import { sitzungsProfil } from "../hkp/planrClara.js";
import { sitzungsEntscheidung, sitzungVonAussenErlaubt, GERAET_NOETIG } from "../clara/profilBindung.js";
import { herkunft } from "../zugang.js";

const router = express.Router();
// __dirname zeigt wie vor dem Split auf src/ (routes/ liegt eine Ebene tiefer).
const __dirname = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");


// --- Clara liest Maries Dienstplan (Team/Urlaub/Anwesenheit, read-only) ---
// Eine Frage, eine Antwort: Resturlaub, Anwesenheit (heute/Tag/Vormittag/
// Nachmittag), Besetzung ("genug Helferinnen?"), Arbeitszeiten, Krank-/Urlaubs-
// Auskunft. Deterministisch aus Maries Firestore — niemand wird geraten.
router.get("/clara/team/ask", qmRoute(async (clientId, req, res) => {
  const q = String(req.query?.q || "").trim();
  const r = await wfAsk(clientId, q);
  res.json({ ok: true, clientId, ...r });
}));


// --- Fähigkeits-Tour (Audio-Menü): Clara erzählt pro Kapitel, was sie kann ---
// Volle Prompt-Anpassung: das Frontend schickt Titel + Kapitel-Prompt, Clara
// formuliert die Ansage über das lokale LLM und (falls ElevenLabs konfiguriert)
// liefert das Audio in ihrer Stimme gleich mit. Kein Patientenbezug.
router.post("/clara/tour/narrate", qmRoute(async (clientId, req, res) => {
  const body = { ...(req.body || {}) };
  const title = String(body.title || "").slice(0, 160);
  const prompt = String(body.prompt || "").slice(0, 2000);
  const fallbackText = String(body.text || body.fallbackText || "").slice(0, 2000);
  const wantAudio = body.audio !== false && body.audio !== "false";
  const first = body.first === true || body.first === "true" || body.first === 1;
  const userName = String(body.userName || "").slice(0, 80);

  const spoken = await narrateChapter({ title, prompt, fallbackText, first, userName, assistantName: await getAssistantName(clientId) });
  const out = { ok: !!spoken.text, clientId, text: spoken.text, source: spoken.source, model: spoken.model || null, ttsConfigured: ttsConfigured() };

  if (wantAudio && spoken.text && ttsConfigured()) {
    const audio = await synthClaraVoice(spoken.text);
    if (audio.ok) { out.audioBase64 = audio.audioBase64; out.mime = audio.mime; }
    else out.audioReason = audio.reason;
  }
  res.json(out);
}));


// Echtes Gespräch im Tour-Modus: Clara erklärt als Guide ihr Können und nennt
// Beispiel-Kommandos. Das Frontend schickt den bisherigen Dialog (messages) oder
// einen einzelnen Text; Clara antwortet mit Text + (falls möglich) ihrer Stimme.
// Kein Patientenbezug, keine Aktionen — reine Selbst-Erklärung.
router.post("/clara/tour/chat", qmRoute(async (clientId, req, res) => {
  const body = { ...(req.body || {}) };
  const wantAudio = body.audio !== false && body.audio !== "false";
  let history = Array.isArray(body.messages) ? body.messages : [];
  if (!history.length && body.text) history = [{ role: "user", content: String(body.text) }];

  const spoken = await chatGuide(history, { assistantName: await getAssistantName(clientId) });
  const out = { ok: !!spoken.text, clientId, text: spoken.text, source: spoken.source, model: spoken.model || null, ttsConfigured: ttsConfigured() };

  if (wantAudio && spoken.text && ttsConfigured()) {
    const audio = await synthClaraVoice(spoken.text);
    if (audio.ok) { out.audioBase64 = audio.audioBase64; out.mime = audio.mime; }
    else out.audioReason = audio.reason;
  }
  res.json(out);
}));


// --- Aktion: Betriebsferien eintragen + alle per Push informieren ---
// Zweistufig wie alle Clara-Aktionen: ohne confirm=true nur Vorschau (was
// passieren WÜRDE), erst mit confirm=true wird geschrieben + gepusht. So kann
// Clara den Zeitraum vorlesen und auf das ausdrückliche "Ja" warten.
router.post("/clara/team/betriebsferien", qmRoute(async (clientId, req, res) => {
  const body = { ...(req.query || {}), ...(req.body || {}) };
  const q = String(body.q || "").trim();
  // Daten aus Feldern ODER aus dem Freitext (z.B. "von 23.12. bis 6.1.").
  let from = String(body.from || "").trim();
  let to = String(body.to || "").trim();
  if (!from || !to) {
    const m = q.match(/(?:von\s+)?(\d{1,2}\.\s*\d{1,2}\.(?:\s*\d{2,4})?)\s*(?:bis|-|–)\s*(\d{1,2}\.\s*\d{1,2}\.(?:\s*\d{2,4})?)/i);
    if (m) { from = from || wfParseDate(m[1]) || ""; to = to || wfParseDate(m[2]) || ""; }
  } else {
    // erlaubte Eingabe als dd.mm.(yyyy) ODER yyyy-mm-dd
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) from = wfParseDate(from) || from;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to)) to = wfParseDate(to) || to;
  }
  const note = String(body.note || "").trim();
  const confirm = body.confirm === true || body.confirm === "true";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return res.json({ ok: true, clientId, intent: "betriebsferien_preview", spoken: "Für die Betriebsferien brauche ich ein klares Von- und Bis-Datum, zum Beispiel: vom 23. Dezember bis zum 6. Januar." });
  }
  if (!confirm) {
    const de = (x) => { const m = x.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}.${m[2]}.${m[1]}` : x; };
    return res.json({ ok: true, clientId, intent: "betriebsferien_preview", confirmRequired: true, from, to, spoken: `Soll ich Betriebsferien von ${de(from)} bis ${de(to)} eintragen, alle Mitarbeiter per Push informieren und die Tage vom Urlaub abziehen? Sag Ja, dann mache ich das.` });
  }
  const result = await wfSetBetriebsferien(clientId, { fromYmd: from, toYmd: to, note, by: "Clara", notify: true });
  res.status(result.ok ? 200 : 400).json({ ok: result.ok, clientId, intent: "betriebsferien", ...result, spoken: wfSpokenBetriebsferien(result) });
}));


// --- Live session channel ------------------------------------------------
// The PC (platform Clara page / CalendR) starts a session; the "live_session"
// pointer makes it the active one. Voice tools resolve it by clientId and push
// UI commands that the PC follows in real time.
router.post("/clara/session-start", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const { sessionId } = await createSession(clientId, req.body?.sessionId);
    res.json({ ok: true, clientId, sessionId });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Sophie-Abrechnung: Kurzschrift/Diktat → strukturierte Behandlungsabsichten
// { konzept, attrs } via lokalem LLM. Reine Verständnis-Schicht — KEINE Ziffern;
// die berechnet die deterministische Sophie-Engine im Frontend. Additiv, ohne
// Vertrag zu bestehenden Routen. Fällt bei LLM-Ausfall sauber auf ok:false.
router.post("/clara/billing-intake", async (req, res) => {
  try {
    const text = String(req.body?.text || "").trim();
    if (!text) return res.json({ ok: false, reason: "empty", absichten: [], unbekannt: [] });
    const zahn = String(req.body?.zahn || "").trim();
    const katalog = req.body?.katalog || {};
    const beispiele = Array.isArray(req.body?.beispiele) ? req.body.beispiele : [];
    // 7d+: den mitgeschickten Katalog serverseitig spiegeln, damit Clara am
    // Telefon/Headset gesprochene Behandlungen OHNE Frontend erkennen kann.
    if (katalog && Array.isArray(katalog.konzepte) && katalog.konzepte.length) {
      cacheSophieKatalog(katalog).catch(() => {});
    }
    const out = await intakeToAbsichten({ text, zahn, katalog, beispiele });
    res.json(out);
  } catch (e) {
    res.json({ ok: false, reason: "error", detail: String(e?.message || e), absichten: [], unbekannt: [] });
  }
});


router.post("/clara/session-end", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const out = await endSession(clientId, req.body?.sessionId);
    res.json({ ok: true, clientId, ...out });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// --- Sophie-Zuleitung von der Lena-Seite (Masterplan W-LENA, 04.07.2026) ----
// Abrechnungsrelevante Hinweise zu EINEM Termin eintippen/diktieren — landet
// im selben Abrechnungs-Arbeitsstand (mas_abrechnung_memo), den auch Claras
// Diktat-Trennung fuellt: IMMER mit Bezug auf Patient/Datum/Termin. Nach dem
// Merken laeuft die stille Sophie-Sonde (klinische Doku + alle Hinweise) und
// meldet die naechste Gegenfrage bzw. "alles beisammen" zurueck.
// Additiv — bestehende Routen und Formate unveraendert.

/** Nachname aus "Vorname Nachname" ziehen (fuer den Arbeitsstand-Vermerk). */
function lastNameOf(patientName) {
  const teile = String(patientName || "").trim().split(/\s+/);
  return teile.length ? teile[teile.length - 1] : "";
}


router.get("/clara/sophie-hinweis", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const appointmentId = String(req.query?.appointmentId || "").trim();
    if (!appointmentId) return res.status(400).json({ ok: false, message: "appointmentId fehlt." });
    const memo = await getAbrechnungsMemo(clientId, appointmentId);
    res.json({ ok: true, clientId, appointmentId, ...memo });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


router.post("/clara/sophie-hinweis", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const text = String(req.body?.text || "").trim();
    const appointmentId = String(req.body?.appointmentId || "").trim();
    if (!appointmentId) return res.status(400).json({ ok: false, message: "appointmentId fehlt." });
    if (!text) return res.status(400).json({ ok: false, message: "Kein Hinweis-Text." });

    const info = await resolveAppointmentInfo(clientId, { appointmentId });
    if (!info?.ok) return res.status(404).json({ ok: false, message: info?.message || "Termin nicht gefunden." });
    const patientId = info.patientId || String(req.body?.patientId || "").trim();
    const lastName = lastNameOf(info.patientName) || String(req.body?.lastName || "").trim();

    await appendAbrechnungsHinweis(clientId, info.appointmentId, { text, patientId, lastName });

    // Klinischen Gesamttext des Termins dazu lesen, damit die Sonde beides
    // sieht (Doku + Hinweise) — genau wie beim Clara-Diktat. Best-effort.
    let combined = "";
    try {
      const segs = await readAppointmentSegments(clientId, info.locationId, info.appointmentId);
      combined = combineActiveSegments(segs);
    } catch { /* Sonde laeuft dann nur auf den Hinweisen */ }

    const sonde = await pruefeAbrechnung(clientId, {
      appointmentId: info.appointmentId,
      klinischText: combined,
      explizit: true,
      patientId,
      lastName,
    }).catch(() => null);

    const memo = await getAbrechnungsMemo(clientId, info.appointmentId);
    res.json({
      ok: true,
      clientId,
      appointmentId: info.appointmentId,
      patientId,
      patientName: info.patientName || "",
      motiveName: info.motiveName || "",
      apptStartMs: info.apptStartMs || 0,
      hinweise: memo.hinweise,
      sophie: sonde
        ? { status: sonde.status, frage: sonde.frage, label: sonde.label, zeile: sonde.zeile }
        : null,
    });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Voice-Worker: WARUM hat Clara angerufen? Wird beim Verbinden EINMALIG
// abgeholt (consume), damit ein Push-initiiertes Gespräch thematisch startet
// ("Ich habe dich angerufen: morgen ist wenig los ...") statt bei Null.
router.post("/clara/pending-context", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const context = await consumePendingCallContext(clientId);
    res.json({ ok: true, context: context || null });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Voice-Worker: Gibt es ein FRISCHES auffaelliges Ereignis (<= 45 min), das
// Clara direkt nach dem Hallo erwaehnen kann? (W-HUMAN Stufe 2, 10.07.2026:
// "Starts sollen interessant sein - das letzte auffaellige Ereignis, wenn es
// zeitlich passt.") Nicht-konsumierend, rein lesend; kein Treffer -> null.
// WICHTIG: Route steht VOR den /clara/:clientId-Catch-alls.
router.get("/clara/greeting-context", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const context = await getGreetingContext(clientId);
    res.json({ ok: true, context: context || null });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Voice-Worker: Patientennamen aus dem Kalenderfenster
// (letzte 2 Wochen + diese + naechste Woche) als STT-Bias.
// WICHTIG: Route steht VOR den /clara/:clientId-Catch-alls.
router.get("/clara/stt-patient-names", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const force = String(req.query?.force || "") === "1";
    const out = await listPatientNamesForStt(clientId, { force });
    // Fachrichtung + Auto-Lern-Overlay mitliefern (Chef 24.07.): lena_stt waehlt
    // daraus die passende Fachwissens-Nachkorrektur und wendet zusaetzlich die
    // automatisch gelernten Verhoerungs-Fixes an — alles in EINEM Call.
    let specialty = "";
    try { specialty = await getClientSpecialty(clientId); } catch { /* optional */ }
    const spec = resolveSpec(specialty);
    let knowledge = { verhoerungen: [], begriffe: [] };
    try { knowledge = await loadOverlay(spec); } catch { /* Overlay optional */ }
    let korrekturen = [];
    try {
      korrekturen = (await korrekturenLaden(clientId)).map((p) => ({ falsch: p.falsch, richtig: p.richtig }));
    } catch { /* optional */ }
    res.json({
      ok: true,
      clientId,
      locationId: out.locationId || "",
      from: out.from || "",
      to: out.to || "",
      source: out.source || "calendar",
      count: out.count,
      lastCount: out.lastCount || 0,
      firstCount: out.firstCount || 0,
      memoryCount: out.memoryCount || 0,
      pvsCount: out.pvsCount || 0,
      todayCount: out.todayCount || 0,
      tomorrowCount: out.tomorrowCount || 0,
      cached: !!out.cached,
      specialty,
      spec,
      knowledge,
      // Ruf-Name (Phase W-NAME): der Worker holt diese Antwort ohnehin bei
      // set_profile — der Name faehrt additiv mit (WP-NAME-3 nutzt ihn fuer
      // Platzhalter/Wake-Woerter; alte Worker ignorieren das Feld einfach).
      assistantName: await getAssistantName(clientId),
      korrekturen,
      names: out.names,
    });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});

// Nachtlauf-Pruefliste (/m/clara-pruefliste.html): Stellen aus den Gespraechen
// des Vortags; ein Klick macht daraus einen dauerhaften Testfall.
// WICHTIG: Routen stehen VOR den /clara/:clientId-Catch-alls.
router.get("/clara/pruefliste", (req, res) => {
  res.json({ ok: true, nacht: leseNachtlauf({ maxAlterMs: 8 * 24 * 3600_000 }), tage: prueflisteLaden() });
});

router.post("/clara/pruefliste/testfall", (req, res) => {
  const out = testfallUebernehmen({ tag: req.body?.tag, id: req.body?.id, dialog: req.body?.dialog });
  console.log(`[pruefliste] testfall ${String(req.body?.id || "")}: ${out.ok ? "uebernommen" : out.error}`);
  res.status(out.ok ? 200 : 400).json(out);
});

router.post("/clara/pruefliste/verwerfen", (req, res) => {
  const out = prueflisteVerwerfen({ tag: req.body?.tag, id: req.body?.id });
  res.status(out.ok ? 200 : 400).json(out);
});

// Nachtlauf von Hand (ohneVolltest=1: nur die Pruefliste, Sekunden statt ~15 min).
router.post("/clara/nachtlauf/start", async (req, res) => {
  const ohneVolltest = String(req.query?.ohneVolltest || req.body?.ohneVolltest || "") === "1";
  const tag = String(req.query?.tag || req.body?.tag || "");
  if (!ohneVolltest) {
    runNachtlauf({ tag }).catch(() => {});
    return res.json({ ok: true, gestartet: true, hinweis: "Volltest laeuft im Hintergrund (~15 min)." });
  }
  res.json(await runNachtlauf({ ohneVolltest, tag }));
});

// Voice-Worker: gelernter Namens-Verhoerer ("Ich meinte Petsas").
// WICHTIG: Route steht VOR den /clara/:clientId-Catch-alls.
router.post("/clara/stt-korrektur", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const out = await korrekturMerken(clientId, { falsch: req.body?.falsch, richtig: req.body?.richtig });
    console.log(`[stt-korrektur] ${clientId}: ${String(req.body?.falsch || "")} -> ${String(req.body?.richtig || "")} ${out.ok ? "gemerkt" : `abgelehnt (${out.grund})`}`);
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Voice-Worker/Geraete: Ruf-Name der Assistentin dieses Mandanten (Phase
// W-NAME). Eigener schlanker Endpunkt, damit auch Stellen OHNE den
// STT-Namensabruf (z. B. iPad-Konsole, Onboarder-Vorschau) den Namen ziehen
// koennen. WICHTIG: Route steht VOR den /clara/:clientId-Catch-alls.
router.get("/clara/assistant-name", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    // gesperrt (07.12.2026): Kolleginnen, die Clara hier sperrt (nicht gebucht). Die iPad-App graut damit z. B. die
    // Dokumentation (Lena) aus. Nur IDs, keine PII. Kann das nicht gelesen werden, fehlt das Feld: dann bleibt alles offen.
    let gesperrt;
    try {
      const einrichtung = await import("../clara/einrichtung.js");
      gesperrt = await einrichtung.gesperrteKolleginnen(clientId, await einrichtung.firestoreDeps());
    } catch { gesperrt = undefined; }
    res.json({ ok: true, clientId, assistantName: await getAssistantName(clientId), ...(gesperrt ? { gesperrt } : {}) });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// --- Clara voice channel -------------------------------------------------
// Mint a LiveKit join token for a browser session. The voice worker (reused
// v5.2 pipeline, run as an instance) joins the same room and drives STT->LLM->TTS.
router.post("/clara/session", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    // W-MANDANT-3: Profil-Aufloesung je Mandant — Reihenfolge: expliziter
    // Wunsch des Aufrufers > mas_config/booking.claraProfileId der Praxis >
    // globaler Default (Env CLARA_PROFILE_ID, heute clara_meddent). meddent
    // traegt kein claraProfileId-Feld und landet unveraendert beim Default.
    // PlanR-Standalone: immer die HKP-Clara, ohne Sprachsteuerung gar keine.
    // Profil-Bindung (21.11.2026): das Standardprofil zeigt mit allen
    // Werkzeugen auf die Standardpraxis und geht nur an sie. Jede andere
    // Praxis bekommt ihr eigenes Profil oder keine Sitzung.
    const wahl = await sitzungsEntscheidung({
      clientId, gewuenscht: req.body?.profileId,
      planrProfil: sitzungsProfil, ladeBooking: loadBooking,
      standardClient: DEFAULT_CLIENT_ID, standardProfil: CLARA_PROFILE_ID,
    });
    if (wahl.gesperrt) return res.status(403).json({ error: wahl.error, message: wahl.message, clientId });
    const profileId = wahl.profileId;
    const pipelineRaw = String(req.body?.pipeline || "").trim().toLowerCase();
    const pipeline = pipelineRaw === "text" ? "text" : "";
    // Clara V8 bedient die Standardpraxis; jede andere Praxis bleibt bei ihrem eigenen Worker, bis sie
    // in der Schalterliste steht (clara/v8Praxen.js, anfangs leer).
    const ziel = await claraZielFuer(clientId, req.body?.ziel || req.query?.ziel, DEFAULT_CLIENT_ID);
    // Praxis mit einem Profil nur fuer die Clara V8: nie zum bisherigen Worker (der kennt das Profil nicht).
    if (clientId !== DEFAULT_CLIENT_ID && ziel !== "v8"
        && nurV8Gesperrt({ ziel, booking: await loadBooking(clientId).catch(() => null) })) {
      return res.status(503).json({ error: "clara_gerade_nicht_da", message: GERADE_NICHT_DA, clientId });
    }
    // Optional identification — two PIN-less-friendly paths:
    //   a) paired phone: deviceId + deviceKey (from the QR pairing) resolve the
    //      operator without any typing — that's the "Clara ruft an" flow;
    //   b) personal PIN (car / shared devices) as before.
    // Geprueft wird VOR dem Ausstellen der Sitzung (07.12.2026): mit MAS_SITZUNG_NUR_BEKANNT=1 gibt es von aussen
    // ohne gueltiges Geraet, gueltige PIN oder Anmeldung keine Sitzung mehr (profilBindung.sitzungVonAussenErlaubt).
    let operator = null;
    let pinError = null;
    let erkannter = null;
    const deviceId = (req.body?.deviceId || "").trim();
    const deviceKey = (req.body?.deviceKey || "").trim();
    const pin = (req.body?.pin || "").trim();
    if (deviceId && deviceKey) {
      erkannter = await identifyByDevice(clientId, deviceId, deviceKey);
      if (!erkannter) pinError = "device_invalid";
    } else if (pin) {
      erkannter = await identifyByPin(clientId, pin);
      // Be honest: a wrong PIN must NOT silently fall back to an anonymous
      // operator (which would give the wrong role-scoped briefing). The token is
      // still minted so the channel works, but the UI shows the PIN was rejected.
      if (!erkannter) pinError = "pin_invalid";
    }
    if (!sitzungVonAussenErlaubt({ herkunft: herkunft(req), auth: req.auth, erkannt: !!erkannter })) {
      return res.status(403).json({ error: "geraet_noetig", message: GERAET_NOETIG, clientId, pinError });
    }
    const session = await createClaraSession({ clientId, profileId, pipeline, ziel });
    if (erkannter) { await setOperator(clientId, erkannter); operator = { name: erkannter.name, role: erkannter.role }; }
    res.json({ ok: true, ...session, operator, pinError });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});

// Standort des gekoppelten Handys fuer "wo ist der naechste ..." (Websuche, Michael 04.12.2026: ab dem Handy,
// nicht ab der Praxis). Nur mit Geraeteschluessel; nur im Speicher, 30 Minuten gueltig, nie gespeichert.
router.post("/clara/standort", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const deviceId = String(req.body?.deviceId || "").trim();
    const deviceKey = String(req.body?.deviceKey || "").trim();
    if (!deviceId || !deviceKey || !(await identifyByDevice(clientId, deviceId, deviceKey))) {
      return res.status(403).json({ ok: false, error: "device_invalid" });
    }
    const ok = standortMerken(clientId, { lat: req.body?.lat, lon: req.body?.lon, genau: req.body?.genau });
    res.status(ok ? 200 : 400).json({ ok });
  } catch (e) {
    res.status(400).json({ ok: false, error: String(e?.message || e) });
  }
});


// Stand-alone identification (used by the phone/car page and the in-app tab):
// exchange a personal PIN for the operator on the active live session.
const identifyAttempts = new Map(); // key -> { count, resetAt }
function throttleIdentify(key) {
  const now = Date.now();
  const rec = identifyAttempts.get(key);
  if (!rec || now > rec.resetAt) {
    identifyAttempts.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  rec.count += 1;
  return rec.count <= 8; // max 8 PIN tries per minute per client+IP
}


router.post("/clara/identify", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const key = `${clientId}:${req.ip || ""}`;
    if (!throttleIdentify(key)) {
      return res.status(429).json({ ok: false, error: "too_many_attempts" });
    }
    const op = await identifyByPin(clientId, req.body?.pin);
    if (!op) return res.status(401).json({ ok: false, error: "pin_invalid" });
    await setOperator(clientId, op);
    res.json({ ok: true, operator: { name: op.name, role: op.role } });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Wer spricht gerade mit Clara? Die Clara V8 liest das beim Gespraechsbeginn (Chef 01.12.2026: "Clara
// muss wissen, mit wem sie redet"). Die Nummer selbst geht nicht hinaus, nur ob eine hinterlegt ist.
// WICHTIG: Route steht VOR den /clara/:clientId-Catch-alls.
router.get("/clara/operator", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const ich = await operatorZielFuer(clientId);
    res.json({ ok: true, operator: ich ? { name: ich.name, role: ich.role, hatNummer: !!ich.phone, hatEmail: !!ich.email } : null });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Bericht im naechsten Gespraech: was Lisa fuer die Luecken erreicht hat, die Clara ihr gegeben hat (Michael
// 07.12.2026). GET liefert die fertigen, noch nicht gemeldeten Aktionen (je Aktion ein Satz); POST .../gesagt
// mit den Kennungen traegt sie als gemeldet ein. Liest nur Aktionen der letzten 14 Tage.
async function claraLueckenAktionen(clientId) {
  const booking = await loadBooking(clientId).catch(() => null);
  if (!booking?.locationId) return { ref: null, docs: [] };
  const { default: admin } = await import("../firebase.js");
  const ref = admin.firestore().collection("clients").doc(clientId).collection("locations").doc(booking.locationId).collection("lueckenAktionen");
  const snap = await ref.where("erstelltMs", ">=", Date.now() - 14 * 86_400_000).get();
  return { ref, docs: snap.docs.map((d) => ({ id: d.id, ...d.data() })) };
}

router.get("/clara/luecken-bericht", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const { zuBerichten, berichtSatz } = await import("../clara/lueckeDelegieren.js");
    const { zuMelden } = await import("../clara/zeitraumLauf.js");
    const { zeitraumBericht } = await import("../clara/zeitraumFuellen.js");
    const { docs } = await claraLueckenAktionen(clientId);
    // Aktionen eines Zeitraums meldet der Zeitraum selbst.
    const offen = zuBerichten(docs.filter((a) => !a.zeitraumId), String(req.query?.wer || "")).sort((a, b) => (a.startMs || 0) - (b.startMs || 0)).slice(0, 5);
    const zeitraeume = await zuMelden(clientId, String(req.query?.wer || "")).catch(() => []);
    res.json({
      ok: true,
      berichte: [
        ...zeitraeume.map((z) => ({ id: `zeitraum:${z.id}`, satz: zeitraumBericht(z), namen: (z.luecken || []).filter((l) => l.wer).map((l) => l.wer) })),
        ...offen.map((a) => ({ id: a.id, satz: berichtSatz(a), namen: (a.patienten || []).filter((p) => p.status === "termin" || p.status === "termin_anders").map((p) => p.name) })),
      ],
    });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});

router.post("/clara/luecken-bericht/gesagt", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const alle = (Array.isArray(req.body?.ids) ? req.body.ids : []).map((x) => String(x || "").trim()).filter(Boolean).slice(0, 10);
    const zIds = alle.filter((x) => x.startsWith("zeitraum:")).map((x) => x.slice(9));
    if (zIds.length) {
      const { gemeldet } = await import("../clara/zeitraumLauf.js");
      await gemeldet(clientId, zIds);
    }
    const ids = alle.filter((x) => !x.startsWith("zeitraum:"));
    const { ref, docs } = await claraLueckenAktionen(clientId);
    const erlaubt = new Set(docs.filter((a) => String(a.erstelltVon || "").startsWith("clara")).map((a) => a.id));
    const jetzt = Date.now();
    let n = 0;
    for (const id of ids) {
      if (!ref || !erlaubt.has(id)) continue;
      await ref.doc(id).set({ claraBerichtetMs: jetzt }, { merge: true });
      n += 1;
    }
    res.json({ ok: true, gesagt: n + zIds.length });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Begruessung der Clara V8: Vorname der sprechenden Person und, bei den ersten zwei Gespraechen am gekoppelten
// Handy, die Vorstellung (clara/begruessung.js, Michael 07.12.2026).
router.get("/clara/begruessung", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const { begruessungFuer, begruessungDeps } = await import("../clara/begruessung.js");
    res.json(await begruessungFuer(clientId, await begruessungDeps()));
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});
router.post("/clara/begruessung/gesagt", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const { vorstellungGesagt, begruessungDeps } = await import("../clara/begruessung.js");
    res.json(await vorstellungGesagt(clientId, await begruessungDeps()));
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});

// --- Praxis-Verzeichnis (Kollegen mit Kontaktdaten) -----------------------
// Chef 27.07.2026: "Koennen wir alle Aerzte, Telefonnummer und E-Mails
// permanent speichern?" Genau dafuer. Von Hand gepflegt, wird von keinem
// Mail-/Anruf-Import ueberschrieben; find_contact und contact_card lesen es
// VOR der Patientenkartei (dort liegen gleichnamige Alt-Datensaetze).
router.get("/clara/directory", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    res.json({ ok: true, clientId, entries: await listDirectory(clientId) });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


router.post("/clara/directory", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const eintrag = await upsertDirectoryEntry(clientId, req.body || {});
    res.json({ ok: true, clientId, entry: eintrag, entries: await listDirectory(clientId) });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


router.delete("/clara/directory", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const r = await removeDirectoryEntry(clientId, req.body?.name || req.query?.name || "");
    res.json({ ok: true, clientId, ...r, entries: await listDirectory(clientId) });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// --- Operator team & PINs ------------------------------------------------
// The roster of people who may identify themselves to Clara via a personal PIN.
// PINs are stored only as salted hashes (see operators.js); the API never
// returns or accepts the plaintext after saving (an empty pin keeps the old one).
router.get("/clara/team", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const members = await listOperators(clientId);
    const roles = Object.values(OPERATOR_ROLES).map((id) => ({ id, label: roleLabel(id) }));
    res.json({ ok: true, clientId, members, roles });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


router.put("/clara/team", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const r = await saveOperators(clientId, req.body?.members || []);
    const members = await listOperators(clientId);
    res.json({ ok: true, clientId, count: r.count, members });
  } catch (e) {
    // Map validation errors to a clear 400 with the offending member's name.
    if (e?.code) return res.status(400).json({ error: e.code, who: e.who || "" });
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Service/authenticated: ring ALL phones of a team member. This is the hook the
// proactive briefings (scheduler) will use: "Clara ruft Dr. X an".
router.post("/clara/call-operator", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const operatorId = (req.body?.operatorId || "").trim();
    if (!operatorId) return res.status(400).json({ ok: false, error: "operator_id_required" });
    const reason = (req.body?.reason || "").trim();
    const r = await callOperator(clientId, operatorId, { reason, publicBaseUrl: PUBLIC_BASE_URL });
    res.status(r.ok ? 200 : 502).json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Live-Stack-Health als JSON (nebenwirkungsfrei, keine PII). Speist die
// Status-Seite. MUSS vor "/clara/:clientId" stehen, sonst faengt der Catch-all
// "health" als clientId ab.
router.get("/clara/health", async (req, res) => {
  try {
    const h = await runClaraHealth();
    res.status(h.overall === "green" ? 200 : 503).json(h);
  } catch (e) {
    res.status(500).json({ overall: "red", error: String(e?.message || e), checks: [] });
  }
});


// W-STABIL-4 "Fehler-als-Zustand": der Voice-Worker meldet technische
// Tool-Ausfaelle (Route tot, 500, Netzwerkfehler) — roter Eintrag statt
// leiser Leere. Die Status-Seite zeigt Stoerungen der letzten Stunde rot.
router.post("/clara/tool-error", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const tool = String(req.body?.tool || "").trim();
    if (!tool) return res.status(400).json({ ok: false, error: "tool_required" });
    const out = await recordToolError(clientId, {
      tool,
      error: String(req.body?.error || ""),
      source: String(req.body?.source || "worker"),
    });
    res.json(out);
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});


// Stoerungen der letzten Stunde (Diagnose, read-only).
router.get("/clara/tool-errors", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const errors = await recentToolErrors(clientId, {});
    res.json({ ok: true, count: errors.length, errors });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});


// Morgenlauf von Hand ausloesen (W-STABIL-6): Ping + Verkaufskern-Register,
// Ergebnis optional als Push. NICHT oeffentlich (Service-Token/Login noetig).
// ?push=0 bzw. body {push:false} unterdrueckt den Push (Handtest nachts).
router.post("/clara/morgenlauf/run", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const push = !(req.query?.push === "0" || req.body?.push === false);
    const out = await runMorgenlauf(clientId, { publicBaseUrl: PUBLIC_BASE_URL, push });
    res.status(out.ok ? 200 : 503).json(out);
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});


// System-Status-Seite (GRUEN/ROT pro Komponente, Auto-Refresh). Read-only,
// loest keine Aktionen aus -> sicher gegen Live.
router.get("/clara/:clientId/status", (req, res) => {
  res.type("html").send(statusPageHtml((req.params.clientId || DEFAULT_CLIENT_ID).trim()));
});


// Per-tenant QR landing page: shows a QR that opens the connect page on a phone.
router.get("/clara/:clientId", async (req, res) => {
  const clientId = (req.params.clientId || DEFAULT_CLIENT_ID).trim();
  // Best-effort: ensure an active live session exists so calendar tools have a
  // target to push UI commands to (the platform sets its own on mount).
  let sessionId = "";
  try {
    ({ sessionId } = await createSession(clientId));
  } catch {
    sessionId = "";
  }
  const connectUrl =
    `${PUBLIC_BASE_URL}/clara/${encodeURIComponent(clientId)}/connect` +
    (sessionId ? `?session=${encodeURIComponent(sessionId)}` : "");
  let qrDataUrl = "";
  try {
    qrDataUrl = await QRCode.toDataURL(connectUrl, { width: 320, margin: 1 });
  } catch {
    qrDataUrl = "";
  }
  const aName = await getAssistantName(clientId);
  res.set("Content-Type", "text/html; charset=utf-8");
  res.send(`<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${aName} verbinden</title>
<style>
  body{font-family:system-ui,Segoe UI,Roboto,sans-serif;background:#0f172a;color:#e2e8f0;
       margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center}
  .card{background:#1e293b;border-radius:20px;padding:32px;max-width:420px;text-align:center;
        box-shadow:0 20px 60px rgba(0,0,0,.4)}
  h1{margin:0 0 4px;font-size:24px}
  p{color:#94a3b8;margin:8px 0 20px}
  img{background:#fff;border-radius:12px;padding:12px}
  a.btn{display:inline-block;margin-top:20px;background:#6366f1;color:#fff;text-decoration:none;
        padding:12px 22px;border-radius:10px;font-weight:600}
  code{color:#cbd5e1;font-size:12px}
  .status{margin-top:18px;display:inline-flex;align-items:center;gap:8px;padding:7px 14px;
          border-radius:999px;font-size:13px;font-weight:600;text-decoration:none}
  .status .d{width:10px;height:10px;border-radius:50%;background:currentColor}
  .status.green{background:rgba(34,197,94,.15);color:#86efac}
  .status.red{background:rgba(239,68,68,.15);color:#fca5a5}
  .status.load{background:rgba(148,163,184,.15);color:#cbd5e1}
</style></head><body>
<div class="card">
  <h1>Mit ${aName} sprechen</h1>
  <p>Scanne den QR-Code mit dem Handy oder klicke unten.</p>
  ${qrDataUrl ? `<img src="${qrDataUrl}" alt="QR" width="320" height="320">` : `<p>QR nicht verfügbar</p>`}
  <div><a class="btn" href="${connectUrl}">Jetzt verbinden</a></div>
  <p style="margin-top:18px"><code>Praxis: ${clientId}</code></p>
  <div><a id="st" class="status load" href="/clara/${encodeURIComponent(clientId)}/status"><span class="d"></span><span id="stt">System-Status...</span></a></div>
</div>
<script>
(function(){
  function set(cls,txt){var a=document.getElementById('st');if(!a)return;a.className='status '+cls;document.getElementById('stt').textContent=txt;}
  fetch('/clara/health',{cache:'no-store'}).then(function(r){return r.json();}).then(function(d){
    if(d&&d.overall==='green'){set('green','System: alles gruen');}
    else{var bad=((d&&d.checks)||[]).filter(function(c){return !c.ok;}).map(function(c){return c.name;}).join(', ');set('red','System-Problem: '+(bad||'siehe Status'));}
  }).catch(function(){set('red','Status nicht abrufbar');});
})();
</script>
</body></html>`);
});


// The connect page itself (static HTML reads :clientId from the URL via JS).
// Termin-Bildbeleg (SVG) fuer Push und Chat-Vorschau auf dem Handy.
router.get("/clara/proof/:clientId/:proofId.svg", async (req, res) => {
  try {
    const clientId = (req.params.clientId || "").trim();
    const proofId = String(req.params.proofId || "").replace(/\.svg$/i, "");
    const proof = await loadProof(clientId, proofId);
    if (!proof) return res.status(404).type("text/plain").send("Beleg nicht gefunden");
    res.set("Cache-Control", "public, max-age=86400");
    res.type("image/svg+xml").send(proofToSvg(proof));
  } catch (e) {
    res.status(500).type("text/plain").send(String(e?.message || e));
  }
});


router.get("/clara/:clientId/connect", (req, res) => {
  res.sendFile(path.join(__dirname, "..", "public", "clara", "connect.html"));
});

export default router;
