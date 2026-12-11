// Geraete-Kopplung (/clara/devices*): Pairing, Push-Registrierung, Selbsttest.
// Mechanischer W1.2-Split aus server.js (04.07.2026): Pfade und Handler
// byte-identisch uebernommen, nur app. -> router. Kein Verhalten geaendert.
import express from "express";
import { randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { assertAppEnabled } from "../entitlements.js";
import { listOperators, normalizeRole } from "../clara/operators.js";
import { createPairingToken, redeemPairingToken, redeemPairingCode, listDevices, removeDevice, updateDevice, removeOwnDevice, identifyByDevice, refreshSubscription, callDevice, vapidPublicKey, pushConfigured } from "../clara/devices.js";
import { removeCandidateFromList, gapCandidateCardData } from "../clara/gapFill.js";
import { karteRecallKandidaten, karteLisaSms } from "../clara/karten.js";
import { getLisaTaskDetail, lisaSendSms, normalizePhoneE164 } from "../lisa/outbound.js";
import { takeoverLisaCall, TAKEOVER_REASON_DE } from "../lisa/takeover.js";
import { log } from "../log.js";
import { darfKoppeln, pruefeKopplung, KOPPLUNG_KLARTEXT } from "../clara/kopplungRegeln.js";
import { plattformNutzer, normalizeWorkplaceApps, nutzerIdFuerName } from "../clara/devices.js";
import { getCase, setCaseAbsender, setCaseDraftTo } from "../brain/caseStore.js";
import { absenderMerken, kontenFuerOperator } from "../mail/absender.js";
import { getAssistantName } from "../shared/rufname.js";
import { profilSpeichern, bestellungUnterschreiben, firestoreDeps } from "../clara/einrichtung.js";
import { HANDY_BASE_URL, PUBLIC_BASE_URL, resolveClientId } from "./_shared.js";

const router = express.Router();


// ── Clara ruft aufs Handy: Geräte-Pairing + Web-Push ────────────────────────
// Pairing: settings UI mints a single-use QR token bound to a team member; the
// phone scans it, subscribes to Web-Push and registers. From then on Clara can
// ring that phone with a call-style notification, and the phone authenticates
// PIN-less via deviceId+deviceKey. NOTE: these routes must stay ABOVE the
// GET /clara/:clientId catch-all.

// Public: the phone needs the VAPID public key to subscribe.
router.get("/clara/devices/vapid-key", (req, res) => {
  if (!pushConfigured()) return res.status(503).json({ ok: false, error: "push_not_configured" });
  res.json({ ok: true, key: vapidPublicKey() });
});


// Authenticated (settings UI): mint a pairing token + QR for one team member.
router.post("/clara/devices/pairing-token", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    // Konsolen-Geräte (iPad-Arbeitsplatz) brauchen KEIN Web-Push — nur Handys,
    // die Clara anrufen soll. Push-Check daher nur für Nicht-Konsolen.
    const deviceTypeReq = String(req.body?.deviceType || "").toLowerCase();
    if (deviceTypeReq !== "ipad" && !pushConfigured()) return res.status(503).json({ ok: false, error: "push_not_configured" });
    // The person can be an existing team/PIN operator (operatorId) OR any
    // practice member by name — pairing must not require a separate team setup.
    const operatorId = (req.body?.operatorId || "").trim();
    const name = (req.body?.name || "").trim();
    const members = await listOperators(clientId);
    let op = operatorId ? members.find((m) => m.id === operatorId) : null;
    if (!op && name) {
      op = members.find((m) => m.name.toLowerCase() === name.toLowerCase()) || {
        id: `usr_${(req.body?.userId || "").trim() || randomUUID().slice(0, 8)}`,
        name,
        role: normalizeRole(req.body?.role),
        doctorName: null,
      };
    }
    if (!op) return res.status(400).json({ ok: false, error: "operator_unknown" });
    // Absicherung (04.12.2026): nur Admin, Clara nur fuer Behandler, hoechstens zwei Clara-Geraete je Account.
    // Ohne mitgeschickten Nutzer (aeltere PC-Oberflaeche) ueber den Namen zuordnen, nur bei eindeutigem Treffer.
    const kopplungUserId = (req.body?.userId || "").trim() || String(op.userId || "").trim()
      || (await nutzerIdFuerName(clientId, op.name).catch(() => "")) || "";
    if (!darfKoppeln(req.auth, kopplungUserId)) {
      return res.status(403).json({ ok: false, error: "nur_admin", klartext: KOPPLUNG_KLARTEXT.nur_admin });
    }
    const kopplungApps = normalizeWorkplaceApps(req.body?.apps, deviceTypeReq);
    const regel = pruefeKopplung({
      apps: kopplungApps,
      userId: kopplungUserId,
      nutzer: kopplungUserId ? await plattformNutzer(clientId, kopplungUserId) : null,
      geraete: await listDevices(clientId),
      ersetze: (req.body?.ersetzeGeraetId || "").trim(),
    });
    if (!regel.ok) {
      return res.status(regel.grund === "zwei_geraete" ? 409 : 403).json({ ok: false, error: regel.grund, klartext: KOPPLUNG_KLARTEXT[regel.grund], geraete: regel.geraete || [] });
    }
    // Arbeitsplatz: Gerätetyp (Handy/iPad) + erlaubte Apps kommen aus der
    // Einrichtungsstelle. Fehlen sie, greifen sinnvolle Defaults (phone/["clara"]).
    const t = await createPairingToken(clientId, op, {
      createdBy: req.auth?.userId || "",
      deviceType: req.body?.deviceType || "",
      apps: Array.isArray(req.body?.apps) ? req.body.apps : null,
      userId: kopplungUserId,
      ersetzeGeraetId: regel.ersetze,
    });
    // Wie beim Handy wird die Kopplungsseite vom Backend ueber den oeffentlichen
    // Tunnel ausgeliefert — dadurch ist der QR von ueberall erreichbar (kein
    // LAN/Firewall/localhost-Problem). iPad-Arbeitsplatz: eigene Launcher-Seite
    // (push-frei); Handy: die bestehende pair.html (Web-Push).
    const enc = encodeURIComponent;
    const url = t.deviceType === "ipad"
      ? `${PUBLIC_BASE_URL}/m/ipad.html?c=${enc(clientId)}&t=${enc(t.token)}&code=${enc(t.code)}`
      : `${HANDY_BASE_URL}/m/pair.html?c=${enc(clientId)}&t=${enc(t.token)}`;
    let qrDataUrl = "";
    try { qrDataUrl = await QRCode.toDataURL(url, { width: 280, margin: 1 }); } catch { qrDataUrl = ""; }
    res.json({ ok: true, token: t.token, code: t.code, url, qrDataUrl, expiresAtMs: t.expiresAtMs, deviceType: t.deviceType, apps: t.apps, operator: { id: op.id, name: op.name, role: op.role } });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (token-gated): the phone redeems the QR token with its push subscription.
router.post("/clara/devices/register", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || req.query?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_id_required" });
    if (!(await assertAppEnabled(clientId, "clara"))) {
      return res.status(403).json({ error: "clara_not_entitled", clientId });
    }
    const r = await redeemPairingToken(clientId, req.body?.token, {
      subscription: req.body?.subscription,
      userAgent: req.header("User-Agent") || "",
      label: req.body?.label || "",
    });
    if (!r.ok) return res.status(400).json({ ok: false, error: r.reason });
    log.info("device paired", { requestId: req.requestId, clientId, deviceId: r.deviceId, operatorId: r.operator?.id });
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (code-gated): iOS-sicherer Weg — die App schickt nur den getippten
// Code + ihre Push-Subscription. Den Mandanten loest der Code selbst auf
// (collectionGroup), also braucht das Handy weder clientId noch Link/Manifest.
router.post("/clara/devices/register-code", async (req, res) => {
  try {
    const code = (req.body?.code || "").trim();
    if (!code) return res.status(400).json({ ok: false, error: "code_required" });
    const r = await redeemPairingCode(code, {
      subscription: req.body?.subscription,
      userAgent: req.header("User-Agent") || "",
      label: req.body?.label || "",
    });
    if (!r.ok) {
      const gone = ["token_unknown", "token_used", "token_expired", "code_missing"].includes(r.reason);
      return res.status(gone ? 410 : 400).json({ ok: false, error: r.reason });
    }
    if (!(await assertAppEnabled(r.clientId, "clara"))) {
      return res.status(403).json({ ok: false, error: "clara_not_entitled" });
    }
    log.info("device paired (code)", { requestId: req.requestId, clientId: r.clientId, deviceId: r.deviceId, operatorId: r.operator?.id });
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (deviceKey-gated): subscriptions rotate; the phone re-registers its own.
router.post("/clara/devices/refresh", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_id_required" });
    const r = await refreshSubscription(clientId, req.body?.deviceId, req.body?.deviceKey, req.body?.subscription);
    if (!r.ok) return res.status(401).json({ ok: false, error: r.reason });
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (deviceKey-gated): the phone unpairs ITSELF — deletes its server-side
// registration so Clara stops ringing it. The phone additionally unsubscribes
// its own browser PushSubscription (see /m/pair.html). Without this route the
// phone-side "Entfernen" only cleared local storage while the device kept
// ringing from the server.
router.post("/clara/devices/unpair", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_id_required" });
    const r = await removeOwnDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!r.ok) return res.status(401).json({ ok: false, error: r.reason });
    log.info("device unpaired (self)", { requestId: req.requestId, clientId, deviceId: req.body?.deviceId });
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Authenticated: device list for the settings UI (no secrets, no endpoints).
router.get("/clara/devices", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const devices = await listDevices(clientId, { operatorId: (req.query?.operatorId || "").trim() });
    res.json({ ok: true, devices, pushConfigured: pushConfigured() });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


router.delete("/clara/devices/:id", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const r = await removeDevice(clientId, req.params.id);
    log.info("device removed", { requestId: req.requestId, clientId, deviceId: req.params.id });
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Authenticated (settings UI): update a device's workplace metadata — the apps
// it may show (clara/lena/sophie), its type (phone/ipad) and its label. Purely
// additive; never touches the push subscription or secret.
router.patch("/clara/devices/:id", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const patch = {};
    if (req.body?.label !== undefined) patch.label = req.body.label;
    if (req.body?.deviceType !== undefined) patch.deviceType = req.body.deviceType;
    if (req.body?.apps !== undefined) patch.apps = req.body.apps;
    const r = await updateDevice(clientId, req.params.id, patch);
    if (!r.ok) return res.status(r.reason === "device_unknown" ? 404 : 400).json(r);
    log.info("device updated", { requestId: req.requestId, clientId, deviceId: req.params.id });
    res.json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (deviceKey-gated): the phone rings ITSELF — onboarding self-test.
router.post("/clara/devices/self-test", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_id_required" });
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    const r = await callDevice(clientId, who.deviceId, {
      reason: `Probeanruf – so klingt es, wenn ${await getAssistantName(clientId)} Sie anruft`,
      publicBaseUrl: PUBLIC_BASE_URL,
    });
    res.status(r.ok ? 200 : 502).json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (deviceKey-gated): Kandidat von einer Anrufliste nehmen — die
// Muelltonne auf der Telefon-Karten-Ansicht (call.html). Chef 28.07.2026:
// "wie du sehen kannst keine muelltonnen" — sein Foto zeigte die Karten-
// Rueckseite am Telefon; dort gab es bis dahin keinerlei Bedienelemente.
// Auth wie self-test: das gekoppelte Geraet weist sich mit deviceId+deviceKey
// aus, der Name des Kopplungs-Inhabers wandert in den Audit-Eintrag.
router.post("/clara/devices/recall-remove", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    const caseId = (req.body?.caseId || "").trim();
    const patientId = (req.body?.patientId || "").trim();
    if (!clientId || !caseId || !patientId) {
      return res.status(400).json({ ok: false, error: "client_case_patient_required" });
    }
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    const r = await removeCandidateFromList(clientId, caseId, {
      patientId,
      by: who.name || "Telefon-Karte",
      via: "telefon_karte",
    });
    // Frische Karte mitliefern (Chef 28.07. 20:15: "wenn ich loesche mit der
    // muelltonne wird nicht nachgeladen") — der Puffer-Nachruecker erscheint
    // sofort, die App ersetzt ihren Karten-Eintrag statt nur auszublenden.
    let card = null;
    if (r.ok) {
      try {
        const daten = await gapCandidateCardData(clientId, {});
        const liste = daten.find((d) => d.caseId === caseId);
        if (liste) card = karteRecallKandidaten(liste);
      } catch { /* Karte ist Zugabe — Entfernen hat schon geklappt */ }
    }
    res.status(r.ok ? 200 : 404).json({ ...r, card });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (deviceKey-gated): Live-Stand eines Lisa-Anrufs fuer die Flip-Ansicht.
// Public (deviceKey-gated): E-Mail-Adresse fuer Nadines Entwurf im Handy-Popup eintragen (Michael 04.12.2026:
// besser als diktieren). Setzt nur draft.to und/oder das Absender-Postfach (accountId) des Vorgangs; gesendet wird
// weiter erst auf "senden". Zur Wahl stehen nur Postfaecher, die der gekoppelte Chef sehen darf.
router.post("/clara/devices/email-eintragen", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    const caseId = (req.body?.caseId || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const accountId = String(req.body?.accountId || "").trim();
    if (!clientId || !caseId) return res.status(400).json({ ok: false, error: "client_case_required" });
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    if (!email && !accountId) return res.status(400).json({ ok: false, error: "nichts_gewaehlt", message: "Bitte Adresse eintragen oder Postfach wählen." });
    let konto = null;
    if (accountId) {
      konto = (await kontenFuerOperator(clientId, who.id)).find((k) => k.id === accountId) || null;
      if (!konto) return res.status(400).json({ ok: false, error: "postfach_unbekannt", message: "Dieses Postfach steht nicht zur Wahl." });
    }
    if (email && (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(email) || email.length > 200)) {
      return res.status(400).json({ ok: false, error: "email_ungueltig", message: "Die Adresse sieht nicht wie eine E-Mail-Adresse aus." });
    }
    const c = await getCase(clientId, caseId);
    if (!c) return res.status(404).json({ ok: false, error: "not_found" });
    if (c.status === "resolved" || c.status === "closed") return res.status(409).json({ ok: false, error: "abgeschlossen", message: "Diese E-Mail ist schon erledigt." });
    if (konto) {
      const r = await setCaseAbsender(clientId, caseId, konto, { by: who?.name || "Handy" });
      if (!r.ok) return res.status(400).json(r);
      await absenderMerken(clientId, who.id, konto);
    }
    if (email) {
      const out = await setCaseDraftTo(clientId, caseId, email, { by: who?.name || "Handy" });
      if (!out.ok) return res.status(400).json(out);
    }
    log.info?.(`[clara] Per Handy eingetragen (Vorgang ${caseId}):${email ? " Adresse" : ""}${konto ? " Postfach" : ""}`);
    res.json({ ok: true, email, ...(konto ? { absender: { id: konto.id, email: konto.email } } : {}) });
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

// Public (deviceKey-gated): Foto oder Unterschrift aus dem Handy-Popup der Einrichtung (Michael 04.12.2026).
// Gespeichert wird immer beim Nutzer, mit dem dieses Handy gekoppelt ist, nie bei jemand anderem.
router.post("/clara/devices/profil", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_id_required" });
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    // Bestellung von Kolleginnen (Michael 06.12.2026): die Finger-Unterschrift schaltet frei, nicht das gesprochene Ja.
    if (req.body?.art === "bestellung") {
      const b = await bestellungUnterschreiben(clientId, who.userId || "", { bestellId: req.body?.bestellId, bild: req.body?.bild, geraet: req.body?.deviceId }, await firestoreDeps());
      if (b.ok) log.info?.(`[clara] Bestellung ${b.bestellId || ""} per Handy unterschrieben, freigeschaltet: ${(b.freigeschaltet || []).join(", ") || "nichts Neues"}${b.credits ? `, Credits: ${b.credits}` : ""}`);
      return res.status(b.ok ? 200 : 400).json(b);
    }
    const r = await profilSpeichern(clientId, who.userId || "", { art: req.body?.art, bild: req.body?.bild });
    if (r.ok) log.info?.(`[clara] Einrichtung: ${r.art} per Handy gespeichert`);
    res.status(r.ok ? 200 : 400).json(r);
  } catch (e) {
    res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

// Kalender fuellen ueber Lisa, live auf dem Flipscreen (Michael 07.12.2026): juengster Zeitraum mit der Telefonliste
// der laufenden Runde. Unabhaengig vom Gespraech mit Clara: nach Auflegen und Neustart zeigt die Seite ihn wieder.
router.post("/clara/devices/kalender-live", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_required" });
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    const { live } = await import("../clara/zeitraumLauf.js");
    const ansicht = await live(clientId);
    // Lisas Vorschlag fuer eine Luecke, solange er auf das Ja wartet: dieselbe Auswahl wie bei Clara, zum Antippen
    // (Michael 11.12.2026: "Endlosliste auf dem Flipscreen", abwaehlen heisst nach hinten).
    const { holen, vorschlagSeite } = await import("../clara/lueckeDelegieren.js");
    const v = holen(clientId);
    if (v) ansicht.vorschlag = { ...vorschlagSeite(v, { ab: 0, anzahl: 40 }), probe: !!v.probe, trocken: !!v.trocken };
    res.json(ansicht);
  } catch (e) {
    res.status(400).json({ ok: false, error: String(e?.message || e).slice(0, 200) });
  }
});

// Vorschlag auf dem Flipscreen: weiter scrollen, antippen (nach hinten / wieder nach vorn), Probeanruf bzw. Los.
// "ja" ist genau das Ja, das Clara per Sprache gibt (lueckeJa in tools.js): erst Probeanruf, nach ihm der Start.
router.post("/clara/devices/luecke-vorschlag", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_required" });
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    const D = await import("../clara/lueckeDelegieren.js");
    const aktion = String(req.body?.aktion || "liste");
    if (aktion === "ja") {
      const { lueckeJa } = await import("./tools.js");
      const r = await lueckeJa(clientId, {});
      log.info("luecke.flipscreen_ja", { clientId, gestartet: !!r.gestartet, probeanruf: !!r.probeanruf });
      return res.json({ ok: true, gestartet: !!r.gestartet, probeanruf: !!r.probeanruf, message: String(r.message || "") });
    }
    const v = D.holen(clientId);
    if (!v) return res.json({ ok: true, vorschlag: null, message: "Der Vorschlag ist abgelaufen. Sagen Sie Clara, für welche Lücke Lisa anrufen soll." });
    const anzahl = Math.max(40, Math.min(400, Number(req.body?.anzahl) || 40));
    if (aktion === "umschalten") {
      const aend = D.vorschlagAendern(v, { umschalten: String(req.body?.patientId || "") });
      D.merken(clientId, aend.vorschlag);
      return res.json({ ok: true, vorschlag: { ...D.vorschlagSeite(aend.vorschlag, { ab: 0, anzahl }), probe: !!v.probe, trocken: !!v.trocken } });
    }
    res.json({ ok: true, vorschlag: { ...D.vorschlagSeite(v, { ab: Number(req.body?.ab) || 0, anzahl }), probe: !!v.probe, trocken: !!v.trocken } });
  } catch (e) {
    res.status(400).json({ ok: false, error: String(e?.message || e).slice(0, 200) });
  }
});

router.post("/clara/devices/lisa-live", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    const taskId = (req.body?.taskId || "").trim();
    if (!clientId || !taskId) {
      return res.status(400).json({ ok: false, error: "client_task_required" });
    }
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    const out = await getLisaTaskDetail(clientId, taskId);
    if (!out.ok) return res.status(out.reason === "not_found" ? 404 : 400).json(out);
    const t = out.task || {};
    const lines = Array.isArray(out.transcript) ? out.transcript : [];
    const takeSt = String(t.takeover?.status || "");
    let phase = "dialing";
    if (t.status === "scheduled") phase = "scheduled";
    else if (takeSt === "ringing") phase = "joining";
    else if (takeSt === "joined") phase = "takeover";
    else if (t.status === "calling") phase = (lines.length || t.conversationId) ? "talking" : "dialing";
    else if (t.status === "done" || t.outcome === "reached" || t.outcome === "taken_over") phase = "done";
    else phase = "ended";
    res.json({
      ok: true,
      taskId,
      status: t.status || "",
      phase,
      takeover: takeSt,
      phone: t.phone || "",
      contactName: t.contactName || "",
      instruction: t.prompt || "",
      outcome: t.outcome || "",
      summary: t.dialogSummary || t.resultSummary || "",
      transcript: lines,
      chefPhone: t.takeover?.chefPhone || who.takeoverPhone || "",
    });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (deviceKey-gated): Chef in die laufende Leitung holen, Lisa stumm.
router.post("/clara/devices/lisa-takeover", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    const taskId = (req.body?.taskId || "").trim();
    if (!clientId || !taskId) {
      return res.status(400).json({ ok: false, error: "client_task_required" });
    }
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    const out = await takeoverLisaCall(clientId, taskId, { deviceId: req.body?.deviceId });
    if (!out.ok) {
      const status = out.reason === "not_found" ? 404 : 400;
      return res.status(status).json({
        ...out,
        message: TAKEOVER_REASON_DE[out.reason] || "Übernahme gerade nicht möglich.",
      });
    }
    res.json({
      ok: true,
      via: out.via || "browser",
      token: out.token || "",
      identity: out.identity || "",
      ringing: !!out.ringing,
      joined: !!out.joined,
      alreadyEnded: !!out.alreadyEnded,
      phone: out.phone || "",
      contactName: out.contactName || "",
    });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Public (deviceKey-gated): Nummer nachgetragen, SMS jetzt senden.
router.post("/clara/devices/lisa-sms-send", async (req, res) => {
  try {
    const clientId = (req.body?.clientId || "").trim();
    if (!clientId) return res.status(400).json({ ok: false, error: "client_required" });
    const who = await identifyByDevice(clientId, req.body?.deviceId, req.body?.deviceKey);
    if (!who) return res.status(401).json({ ok: false, error: "device_auth_failed" });
    const phone = normalizePhoneE164(req.body?.phone);
    const message = String(req.body?.message || req.body?.body || "").trim();
    const contactName = String(req.body?.contactName || "").trim();
    if (!phone) return res.status(400).json({ ok: false, reason: "need_phone" });
    if (!message) return res.status(400).json({ ok: false, reason: "need_message" });
    const out = await lisaSendSms(clientId, {
      phone,
      message,
      recipientName: contactName,
      by: who.name || "Team",
    });
    const card = karteLisaSms({
      taskId: out.taskId || "",
      contactName: out.contactName || contactName,
      phone: out.phone || phone,
      body: out.body || message,
      status: out.ok ? "done" : "failed",
    });
    res.status(out.ok ? 200 : 400).json({ ...out, card });
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});


// Authenticated: ring one device ("Probeanruf" from the settings UI).
router.post("/clara/devices/:id/test-call", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    const reason = (req.body?.reason || "Probeanruf aus den Einstellungen").trim();
    const r = await callDevice(clientId, req.params.id, { reason, publicBaseUrl: PUBLIC_BASE_URL });
    res.status(r.ok ? 200 : 502).json(r);
  } catch (e) {
    res.status(400).json({ error: String(e?.message || e) });
  }
});

export default router;
