// Wer bekommt Clara per QR-Code? (04.12.2026, Michael: "Das muss safe sein")
//
//   * Einen Kopplungscode erzeugt ein Praxis-Admin (oder der Dienstschluessel); ein Behandler nur fuer sich selbst.
//   * Clara gibt es nur fuer Behandler (Plattform-Nutzer mit Rolle "doctor").
//     Geraete ohne Clara (z. B. ein iPad nur fuer Lena) sind davon nicht betroffen.
//   * Hoechstens ZWEI Clara-Geraete je Account (iPhone + iPad, zwei iPads, zwei Handys).
//     Beim dritten waehlt der Admin, welches der beiden alten getrennt wird; getrennt
//     wird erst, wenn das neue Geraet wirklich gekoppelt ist.
//
// Bestehende Kopplungen werden hier NICHT angefasst.

export const CLARA_GERAETE_JE_ACCOUNT = 2;

const s = (v) => String(v ?? "").trim();

export function hatClara(apps) {
  return Array.isArray(apps) && apps.map((a) => s(a).toLowerCase()).includes("clara");
}

/**
 * Darf dieser Aufrufer Codes erzeugen? Admins fuer alle Behandler der Praxis; jeder Behandler fuer sich
 * selbst (erster Login: "nach dem Login kommt dein QR-Code", Michael 04.12.2026).
 */
export function darfKoppeln(auth, fuerUserId = "") {
  const a = auth || {};
  if (a.kind === "service") return true;
  if (a.kind !== "user") return false;
  if (a.isAdmin === true || a.superUser === true) return true;
  return !!s(a.userId) && s(a.userId) === s(fuerUserId);
}

/** Die Clara-Geraete eines Accounts (fuer Auswahl und Zaehlen). */
export function claraGeraeteVon(geraete, userId) {
  const uid = s(userId);
  if (!uid) return [];
  return (geraete || []).filter((g) => s(g.userId) === uid && hatClara(g.apps));
}

/**
 * Pruefen, ob fuer diese Person ein Clara-Code entstehen darf.
 *   apps     die Apps des neuen Geraets (normalisiert)
 *   nutzer   Plattform-Nutzer ({ role }) oder null
 *   geraete  bestehende Geraete der Praxis
 *   ersetze  Geraete-ID, die beim Koppeln getrennt werden soll (beim dritten Geraet)
 */
export function pruefeKopplung({ apps, userId, nutzer, geraete, ersetze = "" }) {
  if (!hatClara(apps)) return { ok: true, ersetze: "" };
  if (!s(userId) || !nutzer) return { ok: false, grund: "nur_behandler" };
  if (s(nutzer.role) !== "doctor" || nutzer.isEnabled === false) return { ok: false, grund: "nur_behandler" };
  const eigene = claraGeraeteVon(geraete, userId);
  if (eigene.length < CLARA_GERAETE_JE_ACCOUNT) return { ok: true, ersetze: "" };
  const auswahl = eigene.map((g) => ({
    id: s(g.id), label: s(g.label), platform: s(g.platform), deviceType: s(g.deviceType) || "phone", createdAtMs: g.createdAtMs || null,
  }));
  if (s(ersetze) && eigene.some((g) => s(g.id) === s(ersetze))) return { ok: true, ersetze: s(ersetze) };
  return { ok: false, grund: "zwei_geraete", geraete: auswahl };
}

export const KOPPLUNG_KLARTEXT = {
  nur_admin: "QR-Codes für Clara erzeugt ein Praxis-Admin; jeder Behandler kann sich nur selbst koppeln.",
  nur_behandler: "Clara gibt es nur für Behandler. Für diese Person kann ich keinen Clara-Code erzeugen.",
  zwei_geraete: "Dieser Behandler hat Clara schon auf zwei Geräten. Bitte wählen, welches Gerät getrennt werden soll.",
  geraete_limit: "Dieser Behandler hat Clara inzwischen schon auf zwei Geräten. Bitte einen neuen Code erzeugen und ein altes Gerät auswählen.",
};
