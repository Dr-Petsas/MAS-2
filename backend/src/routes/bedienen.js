// Clara bedient Pickadoc am PC (08.12.2026), siehe clara/bedienen.js.
//   POST /tools/bedienen   – Clara am Telefon (Dienstschluessel): starten | stand | antwort | speichern | stopp
//   POST /bedienen/schritt – der Browser am Bildschirm (Firebase-Anmeldung): naechster Schritt fuer die Seite
import express from "express";
import admin from "../firebase.js";
import { log } from "../log.js";
import { assertAppEnabled } from "../entitlements.js";
import { getOperator } from "../clara/sessions.js";
import { chat } from "../mail/llm.js";
import { indexLaden as handbuchIndex, suchen as handbuchSuchen, pinLesen } from "../clara/handbuch.js";
import { starten, standSagen, planen, neues, handbuchFuer, bedienenLive, VERBOTEN } from "../clara/bedienen.js";
import { resolveClientId } from "./_shared.js";

const router = express.Router();
const s = (x) => (x == null ? "" : String(x).trim());
const sammlung = (cid) => admin.firestore().collection("clients").doc(cid).collection("mas_bedienung");

function treffer(idx, auftrag, abschnittIds = [], fuehrungId = "") {
  // Beim Planen dieselben Abschnitte wie beim Start, damit Clara nicht mitten im Auftrag die Anleitung wechselt.
  const roh = idx?.roh || {};
  const aus = [];
  const f = (roh.fuehrungen || []).find((x) => x.id === fuehrungId);
  if (f) aus.push({ art: "fuehrung", f });
  for (const id of abschnittIds || []) {
    const a = (roh.abschnitte || []).find((x) => x.id === id);
    if (a) aus.push({ art: "abschnitt", a });
  }
  if (aus.length) return aus;
  return handbuchFuer(handbuchSuchen, idx, auftrag);
}

router.post("/tools/bedienen", async (req, res) => {
  try {
    const clientId = resolveClientId(req);
    if (!(await assertAppEnabled(clientId, "clara"))) return res.status(403).json({ error: "clara_not_entitled", clientId });
    const b = req.body || {};
    const aktion = s(b.aktion) || "starten";
    const sag = (r) => res.json({ ok: r.ok !== false, status: r.status, message: r.sagen, ...(r.bedienungId ? { bedienung: r.bedienungId } : {}), anrede: "du" });
    if (!bedienenLive()) return sag({ status: "aus", sagen: "Am PC selbst bedienen kann ich noch nicht. Ich kann es dir am Bildschirm zeigen." });

    if (aktion === "starten") {
      const op = await getOperator(clientId).catch(() => null);
      const idx = await handbuchIndex();
      const auftrag = s(b.auftrag);
      const r = await starten({ clientId, userId: op?.userId || "", sprecherName: op?.name || "", auftrag, pin: b.pin, werte: b.werte },
        handbuchFuer(handbuchSuchen, idx, auftrag), {
          anlegen: async (cid, doc) => (await sammlung(cid).add(doc)).id,
          geraetZuPin: async (cid, pin) => {
            const db = admin.firestore().collection("clients").doc(cid);
            const p = await db.collection("mas_geraete_pin").doc(pin).get();
            const id = p.exists ? s(p.data()?.geraetId) : "";
            if (!id) return null;
            const g = await db.collection("mas_geraete").doc(id).get();
            return g.exists ? { id, name: s(g.data()?.name) } : null;
          },
        }, Date.now(), pinLesen);
      return sag(r);
    }

    // Die weiteren Aktionen beziehen sich auf den letzten Auftrag dieser Praxis (oder den genannten).
    let ref = null;
    if (s(b.bedienung)) ref = sammlung(clientId).doc(s(b.bedienung));
    else {
      const q = await sammlung(clientId).orderBy("erstelltMs", "desc").limit(1).get();
      ref = q.empty ? null : q.docs[0].ref;
    }
    if (!ref) return sag({ status: "unbekannt", sagen: "Ich habe gerade keinen Auftrag am Bildschirm." });
    const d = (await ref.get()).data();
    if (!d) return sag({ status: "unbekannt", sagen: "Diesen Auftrag finde ich nicht mehr." });

    if (aktion === "stand") return sag({ ...standSagen(d), bedienungId: ref.id });
    // Fuer Claras Erzaehlen im laufenden Gespraech: neue Saetze seit „seit“ und der Stand (V8 fragt alle paar Sekunden).
    if (aktion === "neues") return res.json({ ok: true, bedienung: ref.id, ...neues(d, Number(b.seit || 0), s(b.status)) });
    if (aktion === "antwort") {
      const text = s(b.text).slice(0, 400);
      if (!text) return sag({ status: d.status, sagen: "Was soll ich eintragen?" });
      await ref.update({ hinweise: admin.firestore.FieldValue.arrayUnion(text), ...(d.status === "frage" ? { status: "laeuft", frage: "" } : {}) });
      return sag({ status: "laeuft", sagen: "Danke, ich mache weiter.", bedienungId: ref.id });
    }
    if (aktion === "speichern") {
      if (d.status !== "speichern") return sag({ ...standSagen(d), bedienungId: ref.id });
      const ja = b.ja === true || s(b.ja).toLowerCase() === "true";
      await ref.update({ freigabe: ja ? "ja" : "nein", freigabeVon: "telefon" });
      return sag({ status: "laeuft", sagen: ja ? "Ich speichere jetzt." : "Gut, ich speichere nicht.", bedienungId: ref.id });
    }
    if (aktion === "stopp") {
      if (["fertig", "abgelehnt", "gestoppt"].includes(d.status)) return sag({ ...standSagen(d), bedienungId: ref.id });
      await ref.update({ status: "gestoppt", stoppVon: "telefon" });
      return sag({ status: "gestoppt", sagen: "Ich höre am Bildschirm auf.", bedienungId: ref.id });
    }
    return sag({ status: "fehler", sagen: "Das kann ich am Bildschirm nicht." });
  } catch (e) {
    log.error?.("bedienen", { err: String(e?.message || e) });
    res.json({ ok: false, message: "Den Bildschirm erreiche ich gerade nicht." });
  }
});

// Der Browser am Bildschirm fragt nach dem naechsten Schritt. Nur der angemeldete Nutzer der Praxis, nur fuer einen
// Auftrag dieses Bildschirms, nur waehrend er laeuft (nach „Ja, übernehmen“).
router.post("/bedienen/schritt", async (req, res) => {
  try {
    const art = req.auth?.kind;
    if (art !== "user" && art !== "anon") return res.status(401).json({ ok: false, error: "anmeldung_noetig" });
    const clientId = resolveClientId(req);
    const b = req.body || {};
    const ref = sammlung(clientId).doc(s(b.bedienungId));
    const snap = await ref.get();
    const d = snap.data();
    if (!d) return res.status(404).json({ ok: false, error: "unbekannt" });
    if (s(d.geraetId) !== s(b.geraetId)) return res.status(403).json({ ok: false, error: "falscher_bildschirm" });
    if (d.status !== "laeuft") return res.json({ ok: true, aktion: { aktion: "fertig", sagen: standSagen(d).sagen, status: d.status } });
    if (art === "user" && d.uebernommenVon && s(d.uebernommenVon) !== s(req.auth.userId)) {
      return res.status(403).json({ ok: false, error: "anderer_nutzer" });
    }
    const seite = b.seite && typeof b.seite === "object" ? b.seite : { elemente: [] };
    // Was der Browser ohnehin nie anklickt, sieht das Modell gar nicht erst.
    seite.elemente = (Array.isArray(seite.elemente) ? seite.elemente : []).filter((e) => e && !VERBOTEN.test(s(e.label))).slice(0, 160);
    const verlauf = Array.isArray(b.verlauf) ? b.verlauf.slice(-30) : [];
    const idx = await handbuchIndex();
    const start = Date.now();
    const r = await planen({
      auftrag: d.auftrag, werte: d.werte, hinweise: d.hinweise || [], handbuch: treffer(idx, d.auftrag, d.abschnitte, d.fuehrungId), seite, verlauf,
    }, { llm: (messages) => chat(messages, { temperature: 0.1, maxTokens: 300, timeoutMs: 20000 }) });
    const a = r.aktion;
    const upd = { schritte: verlauf.length + 1, zuletzt: s(a.sagen).slice(0, 200), letzterSchrittMs: Date.now(), planMs: Date.now() - start };
    if (!['frage', 'fertig'].includes(a.aktion) && s(a.sagen)) upd.erzaehlt = admin.firestore.FieldValue.arrayUnion({ n: verlauf.length + 1, satz: s(a.sagen).slice(0, 200) });
    if (a.aktion === "frage") Object.assign(upd, { status: "frage", frage: a.sagen });
    if (a.aktion === "fertig") Object.assign(upd, { status: a.fehler ? "fehler" : "fertig", ergebnis: a.sagen });
    await ref.update(upd).catch(() => undefined);
    log.info?.("bedienen-schritt", { clientId, id: ref.id, n: verlauf.length + 1, aktion: a.aktion, ziel: a.ziel || a.route || "", ms: upd.planMs });
    res.json({ ok: true, aktion: a });
  } catch (e) {
    log.error?.("bedienen-schritt", { err: String(e?.message || e) });
    res.json({ ok: true, aktion: { aktion: "fertig", fehler: true, sagen: "Da ist bei mir etwas schiefgegangen. Ich höre hier auf." } });
  }
});

export default router;
