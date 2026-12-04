// Absender-Postfach fuer Nadines E-Mails per Sprache (Michael 04.12.2026: "Sie muss aber wissen, ueber welche
// E-Mail-Adresse, wenn ich mehrere habe"). Reihenfolge, nie raten:
//   1. im Auftrag genannt (das Sprachmodell ordnet zu, keine festen Textmuster),
//   2. am Vorgang gewaehlt (Handy-Popup),
//   3. die letzte Wahl dieses Chefs (gemerkt je Operator),
//   4. sonst fragt Clara, und das Handy zeigt die Postfaecher zum Antippen.
// Zur Wahl stehen nur die Postfaecher, die der gekoppelte Chef sehen darf (eigene private + Praxis-Postfaecher).
import { chat } from "./llm.js";
import { listAccounts } from "./accounts.js";
import { masCollection } from "../tenant.js";
import { log } from "../log.js";

const PREFS = "mas_clara_prefs";

/** Sichtbare, aktive Postfaecher fuer den Chef am Handy. scope = operatorMailAccountIds (undefined = alle). */
export function kontenFiltern(alle, scope) {
  const aktiv = (Array.isArray(alle) ? alle : []).filter((a) => a && a.active !== false && a.email);
  return Array.isArray(scope) ? aktiv.filter((a) => scope.includes(a.id)) : aktiv;
}

export async function absenderKonten(clientId, { scope } = {}) {
  return kontenFiltern(await listAccounts(clientId), scope);
}

/** Kurzer Name eines Postfachs zum Sprechen: Bezeichnung, sonst die Adresse. */
export const kontoName = (k) => String(k?.label && k.label !== k.email ? k.label : k?.email || "").trim();

/** Fuer die Handy-Karte: nur, was das Popup braucht (keine Server-Daten). */
export const kontenFuerKarte = (konten) => konten.map((k) => ({ id: k.id, label: kontoName(k), email: k.email, privat: k.visibility === "private" }));

const SYSTEM = "Ein Zahnarzt gibt seiner Assistentin einen Auftrag für eine E-Mail. Darunter stehen seine E-Mail-Postfächer, "
  + "nummeriert. Nennt der Auftrag, über welches Postfach oder von welcher Absenderadresse die E-Mail gehen soll "
  + "(z. B. \"über die Praxisadresse\", \"von meiner privaten Mail\", \"über info@\")? Dann gib dessen Nummer. "
  + "Nennt der Auftrag kein Postfach, gib 0. Rate nicht. Antworte nur mit JSON: {\"postfach\": 2}.";

/** Antwort lesen: Nummer 0..anzahl oder null. */
export function postfachAusAntwort(text, anzahl) {
  const roh = String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```json|```/gi, "");
  const a = roh.indexOf("{");
  const e = roh.lastIndexOf("}");
  if (a < 0 || e <= a) return null;
  try {
    const n = Number(JSON.parse(roh.slice(a, e + 1))?.postfach);
    return Number.isInteger(n) && n >= 0 && n <= anzahl ? n : null;
  } catch {
    return null;
  }
}

/** Nennt der Auftrag ein Postfach? Liefert das Konto oder null (nicht genannt oder Modell ohne Antwort). */
export async function absenderAusAuftrag(auftrag, konten, { chatFn = chat } = {}) {
  if (konten.length <= 1) return konten[0] || null;
  if (!String(auftrag || "").trim()) return null;
  const liste = konten.map((k, i) => `${i + 1}. ${kontoName(k)} <${k.email}>${k.visibility === "private" ? " (privat)" : " (Praxis)"}`).join("\n");
  const r = await chatFn([
    { role: "system", content: SYSTEM },
    { role: "user", content: `Auftrag: "${String(auftrag).slice(0, 1500)}"\n\nPostfächer:\n${liste}` },
  ], { temperature: 0, maxTokens: 30, timeoutMs: 15000 }).catch(() => null);
  const n = r?.ok ? postfachAusAntwort(r.text, konten.length) : null;
  if (n === null) log.warn?.(`[absender] Postfach-Wahl nicht lesbar (${r?.reason || "keine Antwort"})`);
  return n ? konten[n - 1] : null;
}

const prefRef = (clientId, opId) => masCollection(clientId, PREFS).doc(`absender_${String(opId || "chef").replace(/[^A-Za-z0-9_-]/g, "_")}`);

/** Letzte Wahl dieses Chefs (nur wenn das Postfach noch zur Wahl steht). */
export async function letzterAbsender(clientId, opId, konten) {
  const snap = await prefRef(clientId, opId).get().catch(() => null);
  const id = snap?.exists ? String(snap.data()?.accountId || "") : "";
  return konten.find((k) => k.id === id) || null;
}

export async function absenderMerken(clientId, opId, konto) {
  if (!konto?.id) return;
  await prefRef(clientId, opId).set({ accountId: konto.id, at: new Date().toISOString() }, { merge: true }).catch(() => {});
}

/** Postfach eines Vorgangs fuer den Versand: am Vorgang gewaehlt, sonst das einzige. null = Clara muss fragen. */
export function absenderFuerVorgang(c, konten) {
  const id = String(c?.absenderKontoId || "");
  if (id) return konten.find((k) => k.id === id) || null;
  return konten.length === 1 ? konten[0] : null;
}

/** Postfaecher, die ein bestimmter Chef (Handy-Kopplung) sehen darf: eigene private + Praxis-Postfaecher. */
export async function kontenFuerOperator(clientId, opId) {
  const uid = String(opId || "").trim();
  const alle = await listAccounts(clientId);
  return kontenFiltern(uid ? alle.filter((a) => a.visibility !== "private" || a.ownerUserId === uid) : alle.filter((a) => a.visibility !== "private"));
}

/** Namen zum Ansagen: Bezeichnung, bei doppelten Bezeichnungen die Adresse. */
export function kontenSprechen(konten) {
  const namen = konten.map(kontoName);
  return konten.map((k, i) => (namen.filter((n) => n === namen[i]).length > 1 ? k.email : namen[i]));
}
