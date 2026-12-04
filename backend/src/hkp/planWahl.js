// Plan mit der Wahl aus der Optimierungsberatung (Michael 04.12.2026: "Sie soll die PlanR-Engine als Info-Tool nutzen,
// sich merken, worum es geht, und wenn man dann einen Patienten nennt, fuer den das Eroerterte geplant werden soll,
// mit den tollen Positionen, muss der Plan ordentlich erstellt werden: Befund holen, pruefen, erstellen.").
//
// /tools/plan-rechnen bekommt optional `optimierung` (Faktor, Stufe der Begleitleistungen, gewaehlte Zusatzleistungen
// bzw. Implantat-Tipps und Analog-Exoten). Dann rechnet die aktuelle PlanR-Engine (vendor/*-beratung.mjs) den Plan
// auf dem Befund des Patienten, und die Wahl steht im abgelegten Plan (regler, zusatz, regionen), sodass PlanR ihn
// genauso oeffnet. Ohne `optimierung` bleibt alles wie bisher (vendor/kons-engine.mjs, vendor/impl-engine.mjs).
import * as KB from "../vendor/kons-engine-beratung.mjs";
import * as IB from "../vendor/impl-engine-beratung.mjs";
import { TIPPS } from "./optimierenImpl.js";

const zahl = (x) => { const s = String(x ?? "").trim(); const n = Number(s.replace(",", ".")); return s && Number.isFinite(n) ? n : null; };
const kom = (n) => String(n).replace(".", ",");

/** Rohe Wahl aus dem Aufruf in eine geprueft kleine Form bringen; null, wenn nichts Brauchbares drin ist. */
export function wahlNorm(roh) {
  if (!roh || typeof roh !== "object") return null;
  const w = {};
  const f = zahl(roh.faktor);
  if (f && f >= 1 && f <= 3.5) w.faktor = f;
  const st = zahl(roh.stufe);
  if ([1, 2, 3].includes(st)) w.stufe = st;
  const bs = zahl(roh.begleitStufe);
  if (bs != null && bs >= 0 && bs <= 4) w.begleitStufe = Math.round(bs);
  const as = zahl(roh.analogStufe);
  if (as != null && as >= 0 && as <= 5) w.analogStufe = Math.round(as);
  const liste = (x) => (Array.isArray(x) ? x : String(x || "").split(",")).map((s) => String(s).trim()).filter(Boolean);
  if (liste(roh.zusatz).length) w.zusatz = [...new Set(liste(roh.zusatz))];
  if (liste(roh.tipps).length) w.tipps = [...new Set(liste(roh.tipps))].filter((id) => TIPPS.some((t) => t.id === id));
  return Object.keys(w).length ? w : null;
}

function wahlSatz(w, extras) {
  const teile = [];
  if (w.faktor) teile.push(`Faktor ${kom(w.faktor)}`);
  if (w.stufe === 3 || w.begleitStufe === 4) teile.push("alle passenden Begleitleistungen");
  if (extras.length) teile.push(`dazu ${extras.join(", ")}`);
  if (w.analogStufe) teile.push("Analogpositionen");
  return teile.length ? `Gerechnet wie besprochen: ${teile.join(", ")}.` : "";
}

/** Kons: Faktor/Stufe in die Regler, gewaehlte Zusatzleistungen an jeden Zahn, zu dessen Therapie sie gehoeren. */
function konsMitWahl(text, befund, optionen, w) {
  const r = KB.konsEntwurf(text, befund, optionen);
  if (r.status !== "ok") return r;
  const zaehne = Object.fromEntries(Object.entries(r.plan.zaehne).map(([k, z]) => {
    const passend = new Set(KB.konsZusaetze(z.therapie).map((x) => x.id));
    const dazu = (w.zusatz || []).filter((id) => passend.has(id));
    return [k, dazu.length ? { ...z, zusatz: [...new Set([...(z.zusatz || []), ...dazu])] } : z];
  }));
  const plan = { ...r.plan, regler: { ...r.plan.regler, ...(w.faktor ? { faktor: w.faktor } : {}), ...(w.stufe ? { stufe: w.stufe } : {}) }, zaehne };
  const rechnung = KB.konsVariante(plan, {});
  const katalog = new Map(KB.konsZusaetze().map((z) => [z.id, z]));
  const gewaehlt = [...new Set(Object.values(zaehne).flatMap((z) => z.zusatz || []))].filter((id) => (w.zusatz || []).includes(id));
  const fehlt = (w.zusatz || []).filter((id) => !gewaehlt.includes(id)).map((id) => katalog.get(id)?.titel || id);
  const hinweise = [wahlSatz(w, gewaehlt.map((id) => katalog.get(id)?.titel || id)),
    ...(fehlt.length ? [`${fehlt.join(", ")} passt nicht zu dieser Leistung und ist nicht im Plan.`] : []), ...r.hinweise].filter(Boolean);
  for (const z of rechnung.zaehne) {
    if (z.ausgeschlossen) hinweise.push(`Zahn ${z.zahn}: ${z.ausgeschlossen}`);
    hinweise.push(...(z.warnungen || []).map((x) => `Zahn ${z.zahn}: ${x}`));
  }
  return {
    ...r, plan, ablagePlan: plan, rechnung, hinweise: [...new Set(hinweise)], engineStand: KB.ENGINE_STAND,
    zusammenfassung: {
      zaehne: rechnung.zaehne.map((z) => ({ zahn: z.zahn, titel: z.titel, summe: z.summe, ...(z.ausgeschlossen ? { ausgeschlossen: z.ausgeschlossen } : {}) })),
      vereinbarung: plan.vereinbarung, summe: rechnung.summe,
    },
  };
}

/** Implantologie: Faktor und Begleit-/Analogstufe in die Regler, gewaehlte Tipps (9100, 9140 ...) in jede Region. */
function implMitWahl(text, befund, optionen, w) {
  const r = IB.implEntwurf(text, befund, optionen);
  if (r.status !== "ok") return r;
  const regler = { ...r.plan.regler, ...(w.faktor ? { gozFaktor: w.faktor } : {}),
    ...(w.begleitStufe != null ? { begleitStufe: w.begleitStufe } : {}), ...(w.analogStufe != null ? { analogStufe: w.analogStufe } : {}) };
  const gewaehlt = TIPPS.filter((t) => (w.tipps || []).includes(t.id));
  const regionen = Object.assign({}, ...gewaehlt.map((t) => t.v.regionen));
  const plan = { ...r.plan, regler, regionen: Object.fromEntries(Object.entries(r.plan.regionen).map(([k, o]) => [k, { ...o, ...regionen }])) };
  const rechnung = IB.implVariante(plan, {});
  const nrn = new Set(rechnung.honorarGoz.filter((z) => !z.analog).map((z) => String(z.nr)));
  const drin = gewaehlt.filter((t) => nrn.has(t.nr));
  const raus = gewaehlt.filter((t) => !nrn.has(t.nr));
  const neu = (rechnung.hinweise || []).filter((h) => !(r.rechnung.hinweise || []).includes(h));
  const hinweise = [wahlSatz(w, drin.map((t) => `GOZ ${t.nr}`)),
    ...(raus.length ? [`${raus.map((t) => `GOZ ${t.nr}`).join(", ")} lässt das Regelwerk hier nicht zu.`] : []), ...neu, ...r.hinweise].filter(Boolean);
  return {
    ...r, plan, ablagePlan: plan, rechnung, hinweise: [...new Set(hinweise)], engineStand: IB.ENGINE_STAND,
    zusammenfassung: {
      ...r.zusammenfassung, summe: rechnung.gesamt,
      honorar: Math.round((rechnung.summeGoz + rechnung.summeGoae) * 100) / 100,
      materialLabor: Math.round((rechnung.summeMaterialNetto + rechnung.summeLaborNetto + rechnung.mwst) * 100) / 100,
    },
  };
}

/** Entwurf mit Wahl fuer kons und impl; null fuer andere Planarten oder ohne Wahl (dann rechnet der alte Weg). */
export function entwurfMitWahl(sprachPlan, text, befund, optionen, wahl) {
  const w = wahlNorm(wahl);
  if (!w) return null;
  if (sprachPlan === "kons") return konsMitWahl(text, befund, optionen, w);
  if (sprachPlan === "impl") return implMitWahl(text, befund, optionen, w);
  return null;
}
