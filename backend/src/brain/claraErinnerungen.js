import { randomUUID } from "node:crypto";
import { masCollection } from "../tenant.js";
import { chat as llmChat } from "../mail/llm.js";
import { vonPerson } from "./claraAuftraege.js";

// ============================================================================
// Eigene Erinnerungen (Michael 09.12.2026, Handy-Seite /notiz, Reiter "Für mich"):
// Jemand schreibt sich selbst eine Notiz. Clara erinnert ihn daran, einmal je
// Gespraech, bis er sie am Handy loescht oder Clara sagt, dass sie erledigt ist;
// dann hakt Clara sie selbst ab.
//
// Die Erinnerung gehoert nur dem Schreibenden: eigene Sammlung (nicht die
// Team-Notizen, die Bianca und das ganze Team sehen, und keine Vorgaenge).
// Clara bekommt nur die Erinnerungen der Person, mit der sie gerade spricht;
// ohne bekannten Sprecher bekommt sie keine.
//
// Speicher: clients/{clientId}/mas_erinnerungen/{id}
//   { id, text, von, status: "offen"|"erledigt", seitMs, erledigtMs, erledigtVon,
//     faelligTag: "JJJJ-MM-TT"|"", faelligZeit: "HH:MM"|"", faelligQuelle: "eingabe"|"text"|"" }
//
// Faelligkeit (Michael 09.12.2026: "sie liest es und merkt sich das selber, um mich fruehzeitig zu erinnern"):
// Am Handy kann man Tag und Uhrzeit dazuschreiben. Ohne Angabe liest das Sprachmodell den Text einmal beim
// Anlegen ("Bank am Freitag klaeren" -> Freitag) im Hintergrund; das Anlegen wartet nicht darauf.
// Rein additiv: neue Routen unter /brain/erinnerungen, nichts Bestehendes geaendert.
// ============================================================================

const COLLECTION = "mas_erinnerungen";
const HOECHSTENS = 10;
const MAX_TEXT = 500;

function text(v) {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

function col(clientId) {
  return masCollection(clientId, COLLECTION);
}

/** Eine Erinnerung kompakt fuer Clara und das Handy. Pure. */
export function erinnerungZeile(d) {
  return {
    id: text(d?.id),
    text: text(d?.text),
    von: text(d?.von),
    status: d?.status === "erledigt" ? "erledigt" : "offen",
    seitMs: Number(d?.seitMs) || 0,
    erledigtMs: Number(d?.erledigtMs) || 0,
    erledigtVon: text(d?.erledigtVon),
    faelligTag: tagOk(d?.faelligTag),
    faelligZeit: tagOk(d?.faelligTag) ? zeitOk(d?.faelligZeit) : "",
    faelligQuelle: tagOk(d?.faelligTag) ? text(d?.faelligQuelle) : "",
  };
}

/** "JJJJ-MM-TT", wenn es ein echter Kalendertag ist, sonst "". Pure. */
export function tagOk(v) {
  const t = text(v);
  if (t.length !== 10 || t[4] !== "-" || t[7] !== "-") return "";
  const [j, m, d] = t.split("-").map(Number);
  if (!j || !m || !d) return "";
  const probe = new Date(Date.UTC(j, m - 1, d));
  return probe.getUTCFullYear() === j && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d ? t : "";
}

/** "HH:MM" (00:00 bis 23:59), sonst "". Pure. */
export function zeitOk(v) {
  const t = text(v);
  if (t.length !== 5 || t[2] !== ":") return "";
  const h = Number(t.slice(0, 2));
  const m = Number(t.slice(3));
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h < 24 && m >= 0 && m < 60 ? t : "";
}

const WOCHENTAGE = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

/** Heute in der Praxiszeit (Europe/Berlin) als Satz fuers Modell. Pure bis auf `jetzt`. */
export function heuteSatz(jetzt = Date.now()) {
  const teile = Object.fromEntries(new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(jetzt)).map((p) => [p.type, p.value]));
  const tag = `${teile.year}-${teile.month}-${teile.day}`;
  const wt = WOCHENTAGE[new Date(`${tag}T12:00:00Z`).getUTCDay()];
  return `Heute ist ${wt}, der ${teile.day}.${teile.month}.${teile.year} (${tag}), ${teile.hour}:${teile.minute} Uhr.`;
}

/** Die Antwort des Modells lesen: das JSON-Objekt darin, sonst nichts. Pure. */
export function faelligAusAntwort(antwort) {
  const roh = String(antwort || "");
  const a = roh.indexOf("{");
  const b = roh.lastIndexOf("}");
  if (a < 0 || b <= a) return { tag: "", zeit: "" };
  let obj;
  try { obj = JSON.parse(roh.slice(a, b + 1)); } catch { return { tag: "", zeit: "" }; }
  const tag = tagOk(obj?.tag);
  return { tag, zeit: tag ? zeitOk(obj?.uhrzeit) : "" };
}

/**
 * Liest aus dem Text einer Notiz, wann sie faellig ist (Sprachmodell, kein Muster). `chat` ist austauschbar (Tests).
 * Liefert { tag, zeit } oder leere Werte, nie einen Fehler.
 */
export async function faelligAusText(notiz, { jetzt = Date.now(), chat = llmChat } = {}) {
  const t = text(notiz);
  if (!t) return { tag: "", zeit: "" };
  const out = await chat([
    { role: "system", content: "Du liest eine kurze Notiz, die sich jemand selbst geschrieben hat, und erkennst, ob sie "
      + "einen Tag oder eine Uhrzeit nennt, an dem etwas faellig ist oder stattfindet (auch 'morgen', 'Freitag', "
      + "'naechste Woche Montag', 'vor dem 20.'). " + heuteSatz(jetzt) + " Antworte nur mit JSON: "
      + "{\"tag\": \"JJJJ-MM-TT\" oder null, \"uhrzeit\": \"HH:MM\" oder null}. Nennt die Notiz keine Zeit, sind beide null. "
      + "Ein Wochentag meint den naechsten dieses Namens ab heute." },
    { role: "user", content: t },
  ], { temperature: 0, maxTokens: 60, timeoutMs: 15000 }).catch(() => null);
  return out?.ok ? faelligAusAntwort(out.text) : { tag: "", zeit: "" };
}

/** Offene Erinnerungen der Person `wer`: mit Faelligkeit zuerst (fruehste vorn), dann die uebrigen, aelteste zuerst. Ohne `wer` keine. Pure. */
export function offeneErinnerungen(docs, { wer = "" } = {}) {
  if (!text(wer)) return [];
  return (docs || [])
    .map(erinnerungZeile)
    .filter((e) => e.id && e.text && e.status === "offen" && vonPerson({ createdBy: e.von }, wer))
    .sort((a, b) => {
      const fa = a.faelligTag ? `${a.faelligTag} ${a.faelligZeit || "99:99"}` : "";
      const fb = b.faelligTag ? `${b.faelligTag} ${b.faelligZeit || "99:99"}` : "";
      if (fa && fb && fa !== fb) return fa < fb ? -1 : 1;
      if (fa && !fb) return -1;
      if (!fa && fb) return 1;
      return a.seitMs - b.seitMs;
    })
    .slice(0, HOECHSTENS);
}

export async function ladeErinnerungen(clientId, { wer = "" } = {}) {
  if (!text(wer)) return [];
  const snap = await col(clientId).where("status", "==", "offen").limit(300).get();
  return offeneErinnerungen(snap.docs.map((d) => d.data()), { wer });
}

/**
 * Neue Erinnerung. `faellig` (optional, vom Handy): "JJJJ-MM-TT" oder "JJJJ-MM-TTTHH:MM". Ohne Angabe liest das
 * Sprachmodell den Text im Hintergrund (`erkennen`; in Tests abschaltbar).
 */
export async function legeErinnerungAn(clientId, { text: roh, von, faellig = "" } = {}, { erkennen = true } = {}) {
  const satz = text(roh).slice(0, MAX_TEXT);
  const wer = text(von);
  if (!satz) return { ok: false, reason: "text_fehlt" };
  if (!wer) return { ok: false, reason: "von_fehlt" };
  const [tagTeil, zeitTeil = ""] = text(faellig).split("T");
  const tag = tagOk(tagTeil);
  const doc = {
    id: randomUUID(), text: satz, von: wer, status: "offen", seitMs: Date.now(), erledigtMs: 0, erledigtVon: "",
    faelligTag: tag, faelligZeit: tag ? zeitOk(zeitTeil.slice(0, 5)) : "", faelligQuelle: tag ? "eingabe" : "",
  };
  await col(clientId).doc(doc.id).set(doc);
  if (!tag && erkennen) {
    faelligAusText(satz).then(async (f) => {
      if (f.tag) await col(clientId).doc(doc.id).update({ faelligTag: f.tag, faelligZeit: f.zeit, faelligQuelle: "text" });
    }).catch(() => { /* ohne Faelligkeit bleibt die Erinnerung, wie sie ist */ });
  }
  return { ok: true, erinnerung: erinnerungZeile(doc), erkennt: !tag && erkennen };
}

/**
 * Abhaken: am Handy (by = die Person, Knopf "Löschen") oder durch Clara, wenn die Person sagt, dass es erledigt ist.
 * Nur die Person selbst (gleicher Nachname) oder Clara fuer diese Person; `fuer` ist dann der Sprecher.
 */
export async function erledigeErinnerung(clientId, id, { by, fuer = "" } = {}) {
  const kennung = text(id);
  if (!kennung) return { ok: false, reason: "not_found" };
  const ref = col(clientId).doc(kennung);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, reason: "not_found" };
  const d = erinnerungZeile(snap.data());
  const wer = text(fuer) || text(by);
  if (!vonPerson({ createdBy: d.von }, wer)) return { ok: false, reason: "nicht_deine" };
  if (d.status === "erledigt") return { ok: true, id: d.id, status: "erledigt" };
  await ref.update({ status: "erledigt", erledigtMs: Date.now(), erledigtVon: text(by) || wer });
  return { ok: true, id: d.id, status: "erledigt" };
}
