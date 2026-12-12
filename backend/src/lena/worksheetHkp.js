// Lena fuellt den Kassen-HKP aus ihrem Befund vor (Michael 12.12.2026). Es ist
// derselbe Rechenweg wie bei Clara (E.hkpEntwurf) und dasselbe Register, in dem
// PlanR die HKPs fuehrt. Der Plan wartet dort auf die Freigabe des Arztes.
//
// Was der Arzt entscheidet, kommt fertig aus dem Worksheet: welche Versorgung,
// welche Pfeiler, welche Teleskope. Hier wird nichts davon geraten. Gerechnet
// wird nur, wenn der Plan am Ende genau das enthaelt, was bestellt war.

import * as E from "../vendor/hkp-engine.mjs";
import { ALLE_ZAEHNE, befundAusLena01 } from "../hkp/befundQuelle.js";
import { nameGleich, patientLesen, tagAus } from "./worksheetPlaene.js";

const ZAHN = new Set(ALLE_ZAEHNE);
const KIEFER = { OK: "Oberkiefer", UK: "Unterkiefer" };
const kieferVon = (z) => (/^[12]/.test(z) ? "OK" : "UK");
const zahnListe = (v) => [...new Set((Array.isArray(v) ? v : []).map(String))].filter((z) => ZAHN.has(z));
const gleich = (a, b) => [...new Set(a.map(String))].sort().join() === [...new Set(b.map(String))].sort().join();
const nein = (error, text) => ({ ok: false, error, text });

/** Auswahl aus dem Worksheet -> geprueft, oder null. */
export function planLesen(roh) {
  const plan = [];
  for (const x of Array.isArray(roh) ? roh.slice(0, 40) : []) {
    const art = String(x?.art || ""), zaehne = zahnListe(x?.zaehne);
    if (art === "total") {
      if (!KIEFER[x.kiefer]) return null;
      plan.push({ art, kiefer: x.kiefer, zaehne: [] });
      continue;
    }
    if (!["bruecke", "krone", "implantatkrone", "teleskop"].includes(art) || !zaehne.length) return null;
    const kiefer = kieferVon(zaehne[0]);
    if (zaehne.some((z) => kieferVon(z) !== kiefer)) return null;
    const p = { art, kiefer, zaehne };
    if (art === "bruecke") {
      [p.von, p.bis] = [String(x.von || ""), String(x.bis || "")];
      if (![p.von, p.bis].every((z) => ZAHN.has(z) && kieferVon(z) === kiefer && !zaehne.includes(z)) || p.von === p.bis) return null;
    }
    plan.push(p);
  }
  return plan.length ? plan : null;
}

/** Auftrag in den Worten der Engine, je Kiefer ein Satz. */
export function auftragSatz(plan) {
  return Object.keys(KIEFER).map((k) => {
    const teile = plan.filter((p) => p.kiefer === k).map((p) => (p.art === "total" ? "Totalprothese"
      : p.art === "bruecke" ? `Brücke von ${p.von} auf ${p.bis}`
        : `${{ krone: "Krone an", implantatkrone: "Implantatkrone an", teleskop: "Teleskopprothese auf" }[p.art]} ${p.zaehne.join(", ")}`));
    return teile.length ? `${KIEFER[k]}: ${teile.join(", ")}.` : "";
  }).filter(Boolean).join(" ");
}

/** Lenas Befund, dazu die Entscheidung des Arztes: wer eine Krone plant, haelt den Zahn fuer ueberkronungsbeduerftig. */
export function befundFuerPlan(teeth, plan) {
  const { befund, hinweise } = befundAusLena01(teeth);
  for (const z of plan.filter((p) => p.art === "krone").flatMap((p) => p.zaehne)) {
    if (befund[z] === "x") hinweise.push(`${z} ist im Befund zerstört, geplant ist eine Krone: Erhaltung bitte prüfen.`);
    if (befund[z] === "" || befund[z] === "x") befund[z] = "ww";
  }
  return { befund, hinweise };
}

/** Enthaelt der gerechnete Plan genau die Auswahl? Die Engine deutet Saetze, deshalb wird nachgezaehlt. */
export function planStimmt(plan, z) {
  const von = (art) => plan.filter((p) => p.art === art).flatMap((p) => p.zaehne);
  const bruecken = plan.filter((p) => p.art === "bruecke");
  const prothese = plan.some((p) => p.art === "teleskop" || p.art === "total");
  return gleich(z.kronen || [], [...von("krone"), ...bruecken.flatMap((p) => [p.von, p.bis])])
    && gleich(z.glieder || [], von("bruecke"))
    && gleich(z.implantatkronen || [], von("implantatkrone"))
    && gleich(z.teleskope || [], von("teleskop"))
    && (prothese || gleich(z.ersetzt || [], von("bruecke")));
}

async function standardQuellen() {
  const [s, h, c] = await Promise.all([import("../hkp/store.js"), import("../routes/hkp.js"), import("../hkp/coach.js")]);
  return { hkpListe: s.hkpListe, hkpAnlegen: s.hkpAnlegen, dateiAnhaengen: s.hkpDateiAnhaengen, praxisLaden: s.praxisLaden, akteVon: c.akteVon,
    implantatStandard: h.implantatStandard, ohneRegelversorgung: h.ohneRegelversorgung, summenAus: h.summenAus, versorgungTextVon: h.versorgungTextVon, befundDateiBauen: h.befundDateiBauen };
}

const laeuft = new Set();

/**
 * b: { zaehne: 01 aus dem Fenster, befundAm, seit, plan }
 * -> { ok, hkpId, versorgungText, eigenanteil, annahmen } oder { ok:false, error, text }
 */
export async function worksheetHkp(db, k, b, quellen = null) {
  if (process.env.MAS_HKP_TOOLS === "0") return nein("abgeschaltet", "Die HKP-Funktion ist gerade abgeschaltet.");
  const plan = planLesen(b?.plan);
  if (!plan || !b.zaehne || typeof b.zaehne !== "object") return nein("bad_plan", "Die Auswahl ist unvollständig.");
  const p = await patientLesen(db, k);
  if (!p) return { ok: false, error: "appointment_not_found" };
  if (!p.id || !p.vorname || !p.nachname || !p.geburt) return nein("patient", "Für den HKP fehlen Name oder Geburtsdatum des Patienten. Bitte zuerst in der Kartei ergänzen.");
  const q = quellen || await standardQuellen();
  if (q.akteVon(p.akte).versicherung === "privat") return nein("privat", "Der Patient ist privat versichert. Ein HKP für die Kasse passt hier nicht.");

  const sperre = `${k.clientId}|${p.id}`;
  if (laeuft.has(sperre)) return nein("laeuft", "Der Entwurf wird gerade angelegt.");
  laeuft.add(sperre);
  try {
    const seit = tagAus(b.seit);
    const schon = (await q.hkpListe(k.clientId)).find((h) => h.status !== "verworfen" && h.status !== "abgelehnt"
      && nameGleich(`${h.patient?.firstName || ""} ${h.patient?.lastName || ""}`, p.name)
      && (!h.patient?.birthDate || tagAus(h.patient.birthDate) === p.geburt) && (!seit || tagAus(h.erstellt) >= seit));
    if (schon) return nein("schon_da", "Für diese Planung gibt es in PlanR schon einen HKP.");

    const auftragText = auftragSatz(plan);
    const { befund, hinweise } = befundFuerPlan(b.zaehne, plan);
    const praxis = await q.praxisLaden(k.clientId);
    const r = E.hkpEntwurf(auftragText, befund, {
      patient: { name: p.nachname, vorname: p.vorname, geburtsdatum: p.geburt }, einstellungen: praxis.einstellungen, implantatSystem: q.implantatStandard(praxis),
    }, { preislisten: praxis.preislisten, eigen: praxis.eigen, fremd: praxis.fremd, katalog: praxis.katalog });
    if (r.status !== "ok") {
      const z = (r.zaehne || []).join(", ");
      return nein("rueckfrage", r.grund === "glied_vorhanden" ? `Zwischen den Pfeilern steht noch ${z || "ein Zahn"}. Bitte andere Pfeiler wählen.`
        : r.grund === "zahn_vorhanden" && plan.some((x) => x.art === "implantatkrone") ? "Implantatkronen und anderer Zahnersatz zusammen gehen hier noch nicht. Bitte diesen Plan in PlanR anlegen."
          : r.grund === "restzaehne" ? `Im Kiefer stehen noch ${z}. Bitte diesen Plan in PlanR anlegen.`
            : "Daraus kann Lena keinen HKP rechnen. Bitte diesen Plan in PlanR anlegen.");
    }
    const ohneRegel = q.ohneRegelversorgung(r);
    if (ohneRegel) return nein("regelversorgung", ohneRegel);
    if (!planStimmt(plan, r.zusammenfassung)) return nein("abweichung", "Diese Kombination rechnet Lena noch nicht sicher. Bitte diesen Plan in PlanR anlegen.");

    const auftrag = E.auftragVerstehen(auftragText);
    const versorgungText = q.versorgungTextVon(auftrag), summen = q.summenAus(r.ergebnis);
    const quelle = { art: "lena01", datum: tagAus(b.befundAm) || new Date().toISOString().slice(0, 10) };
    const h = await q.hkpAnlegen(k.clientId, {
      patient: { id: p.id, firstName: p.vorname, lastName: p.nachname, birthDate: p.geburt, label: p.name },
      art: "kasse", status: "wartet_auf_freigabe", kiefer: auftrag.kiefer || "", versorgung: auftrag.versorgung || "", versorgungText, auftragText,
      auftrag: JSON.parse(JSON.stringify(auftrag)), befundQuelle: quelle, befundJson: JSON.stringify(befund), planJson: JSON.stringify(E.planMitRegelInTp(r.plan)),
      summen, zusammenfassung: r.zusammenfassung, hinweise: [...hinweise, ...r.hinweise], engineStand: E.ENGINE_STAND,
      erstelltVon: "lena", verlaufText: "von Lena aus dem Worksheet vorausgefüllt",
    }, "Lena");
    // Befund als eigene Datei wie bei Clara. Fehlt sie, steht er trotzdem im Plan.
    try {
      const datei = q.befundDateiBauen(h.id, { befund: { befund, quelle }, auftrag, r });
      if (datei) await q.dateiAnhaengen(k.clientId, h.id, datei);
    } catch { /* Plan ist angelegt */ }
    return { ok: true, hkpId: h.id, versorgungText, eigenanteil: summen.eigenanteil, annahmen: [...hinweise, ...r.hinweise, ...(r.zusammenfassung.warnungen || [])] };
  } finally {
    laeuft.delete(sperre);
  }
}
