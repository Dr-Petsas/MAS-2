// Prüfgespräch (Michael 09.12.2026, 23:14): Clara und Sophie diskutieren die Pläne eines Patienten, bevor sie
// rausgehen. Hier stehen nur die Fakten, über die sie reden dürfen: was im Plan steht (PlanR), der Betrag und was die
// Engine des Abrechnungs-Tutors für dieselbe Versorgung rechnet (Faktor 2,3 / 3,5, Begleitleistungen, Exoten, Regeln mit
// Quelle). Nur lesen, nichts wird angelegt oder geändert. Was hier nicht steht, dürfen die beiden nicht behaupten.
import { kurzName } from "../mail/planMail.js";

const BEREICH = { Implantatplan: "implantat", Zahnersatzplan: "zahnersatz", HKP: "zahnersatz", "Kons-Plan": "zahnerhaltung", Schienenplan: "schiene" };
const euro = (n) => `${Number(n || 0).toFixed(2).replace(".", ",")} €`;

/** Die Versorgung, wie PlanR sie im Plan nennt ("Versorgung laut Plan: ..."), sonst leer. */
export function versorgungAus(inhalt) {
  const z = String(inhalt || "").split("\n").find((l) => l.startsWith("Versorgung laut Plan:"));
  return z ? z.slice("Versorgung laut Plan:".length).trim() : "";
}

/**
 * plaene: wie kvaPlaeneFinden(..., mitInhalt) sie liefert. optimieren: hkp/optimieren.js (eingereicht, damit testbar).
 * Ergebnis je Plan: name (kurz), betrag, inhalt, versorgung, rechnung (Zeilen der Engine, jede mit Quelle wo es eine gibt).
 */
export function planPruefen(plaene, { optimieren }) {
  const namen = new Map();
  return (plaene || []).slice(0, 6).map((p) => {
    const k = kurzName(p) || String(p.planart || "Plan");
    namen.set(k, (namen.get(k) || 0) + 1);
    const name = namen.get(k) > 1 ? `${k} ${namen.get(k)}` : k;
    const versorgung = versorgungAus(p.inhalt);
    const bereich = BEREICH[k] || "";
    let rechnung = [];
    let hinweis = "";
    if (versorgung && bereich) {
      try {
        const r = optimieren({ versorgung, bereich });
        if (r?.ok) {
          rechnung = (r.card?.items || []).map((i) => ({ text: String(i.text || ""), ...(i.href ? { quelle: i.href } : {}) }));
          if (!rechnung.length && r.sagen) rechnung = [{ text: String(r.sagen) }];
        } else hinweis = String(r?.sagen || "Die Engine konnte diese Versorgung nicht nachrechnen.");
      } catch { hinweis = "Die Engine konnte diese Versorgung nicht nachrechnen."; }
    } else hinweis = versorgung ? "Für diese Planart rechnet der Tutor keine Varianten." : "Im Plan steht keine Versorgung, die ich nachrechnen kann.";
    return {
      kennung: p.kennung, name, betrag: p.betrag == null ? null : Number(p.betrag),
      betragText: p.betrag == null ? "" : euro(p.betrag), versorgung, inhalt: String(p.inhalt || ""), rechnung,
      ...(hinweis ? { hinweis } : {}),
    };
  });
}
