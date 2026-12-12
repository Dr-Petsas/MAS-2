// Plaene des Patienten fuer Lenas Worksheet (Michael 12.12.2026), nur lesen:
// Kassen-HKPs aus dem Register in MAS, alles andere aus PlanR (dieselbe
// Schnittstelle, die Clara nutzt), dazu Claras Entwuerfe, die PlanR noch nicht
// abgeholt hat. Angelegt, geaendert und freigegeben wird nur in PlanR.
//
// PlanR fuehrt Patienten nur mit Namen. Ein Plan zaehlt deshalb nur, wenn der
// ganze Name stimmt und das Geburtsdatum im Plan nicht widerspricht. Fehlt es,
// steht "pruefen" dabei: das sagt das Worksheet dem Arzt.

const MODULE = {
  hkp: "Heil- und Kostenplan", "privat-kv": "Kostenvoranschlag Zahnersatz", "privat-impl": "Kostenvoranschlag Implantat",
  "kassen-par": "PAR-Antrag", "privat-par": "Kostenvoranschlag Parodontologie",
  "kassen-kb": "Kassenplan Schiene", "privat-kb": "Kostenvoranschlag Schiene",
};
const STATUS = {
  entwurf: "Entwurf", wartet_auf_freigabe: "wartet auf Freigabe", freigegeben: "freigegeben", eingereicht: "bei der Kasse eingereicht",
  genehmigt: "genehmigt", abgelehnt: "abgelehnt", abgerechnet: "abgerechnet",
};
const HOECHSTENS = 12;

const text = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
/** Reihenfolge und Schreibweise egal: "Müller, Anna" = "Anna Mueller". */
export const nameGleich = (a, b) => {
  const teile = (s) => String(s || "").toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z]+/).filter(Boolean).sort().join(" ");
  return !!teile(a) && teile(a) === teile(b);
};
/** Geburtstag als ISO-Tag, aus Firestore-Zeit, "1980-05-03" oder "03.05.1980". */
export function tagAus(v) {
  if (!v) return "";
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(String(v).trim());
  if (de) return `${de[3]}-${de[2].padStart(2, "0")}-${de[1].padStart(2, "0")}`;
  const d = v.toDate ? v.toDate() : new Date(v);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : "";
}

export async function patientLesen(db, k) {
  const ort = db.collection("clients").doc(k.clientId).collection("locations").doc(k.locationId);
  const snap = await ort.collection("appointments").doc(k.appointmentId).get();
  if (!snap.exists) return null;
  const a = snap.data() || {};
  const pid = String(a.patient?.id || a.patientId || "").trim();
  const d = pid ? await ort.collection("patients").doc(pid).get() : null;
  const p = { ...(a.patient || {}), ...(d?.exists ? d.data() : {}) };
  return { id: pid, akte: p, name: text(`${p.firstName || ""} ${p.lastName || ""}`, 160), vorname: text(p.firstName, 80), nachname: text(p.lastName, 80), geburt: tagAus(p.birthDate) };
}

async function standardQuellen() {
  const [s, st, e] = await Promise.all([import("../hkp/planSprache.js"), import("../hkp/store.js"), import("../hkp/planrEntwuerfe.js")]);
  return { planr: s.planrHolen, hkpListe: st.hkpListe, entwuerfe: e.entwuerfeOffen };
}

/** -> { ok, plaene:[{modul,nummer,titel,bezeichnung,status,statusText,betrag,am,genehmigtAm,pruefen}], planr:"ok"|"fehlt"|"fehler" } */
export async function worksheetPlaene(db, k, quellen = null) {
  const p = await patientLesen(db, k);
  if (!p) return { ok: false, error: "appointment_not_found" };
  // Ohne vollen Namen nie raten.
  if (!p.vorname || !p.nachname) return { ok: true, planr: "ok", plaene: [] };
  const q = quellen || await standardQuellen();
  const kaputt = { hkp: false };
  const [r, hkps, entwuerfe] = await Promise.all([
    q.planr(k.clientId, "/api/intern/plaene"),
    q.hkpListe(k.clientId).catch(() => { kaputt.hkp = true; return []; }),
    q.entwuerfe(k.clientId).catch(() => []),
  ]);
  const passt = (geburt) => !geburt || !p.geburt || geburt === p.geburt;
  const eintrag = (modul, x) => ({
    modul, nummer: String(x.nummer || ""), titel: MODULE[modul], bezeichnung: text(x.bezeichnung, 120),
    status: x.status, statusText: STATUS[x.status] || "", betrag: Number(x.betrag) || 0,
    am: x.am || "", genehmigtAm: x.genehmigtAm || "", pruefen: !x.geburt || !p.geburt,
  });
  const plaene = [];
  for (const h of hkps) {
    const geburt = tagAus(h.patient?.birthDate);
    if (h.status === "verworfen" || !h.planJson || !nameGleich(`${h.patient?.firstName || ""} ${h.patient?.lastName || ""}`, p.name) || !passt(geburt)) continue;
    // Genehmigt zaehlt ab dem Tag, an dem der Status gesetzt wurde.
    const zusage = [...(h.verlauf || [])].reverse().find((v) => String(v?.was || "").includes(`Status: ${STATUS.genehmigt}`));
    plaene.push(eintrag("hkp", { nummer: h.id, bezeichnung: h.versorgungText === "HKP" ? "" : h.versorgungText, status: h.status,
      betrag: h.summen?.eigenanteil, am: h.erstellt, genehmigtAm: zusage?.at, geburt }));
  }
  for (const e of entwuerfe) {
    const geburt = tagAus(e.patient?.geburtsdatum);
    if (!MODULE[e.modul] || !nameGleich(`${e.patient?.vorname || ""} ${e.patient?.name || ""}`, p.name) || !passt(geburt)) continue;
    plaene.push(eintrag(e.modul, { nummer: "", status: "entwurf", betrag: e.betrag, am: e.erstellt, geburt }));
  }
  const karten = (r.ok && Array.isArray(r.plaene) ? r.plaene : []).filter((x) => MODULE[x.modul] && x.modul !== "hkp" && nameGleich(x.patient, p.name))
    .sort((a, b) => String(b.geaendert).localeCompare(String(a.geaendert))).slice(0, HOECHSTENS);
  await Promise.all(karten.map(async (x) => {
    const i = x.inhalt === false ? null : await q.planr(k.clientId, "/api/intern/plan", { query: { modul: x.modul, nummer: x.nummer } });
    const geburt = tagAus(i?.ok ? i.plan?.patient?.geburtsdatum : "");
    if (passt(geburt)) plaene.push(eintrag(x.modul, { ...x, am: x.geaendert, geburt }));
  }));
  plaene.sort((a, b) => String(b.am).localeCompare(String(a.am)));
  // 404 = PlanR kennt die Praxis nicht, 0 ohne Schluessel = nicht angebunden.
  const planr = r.ok ? "ok" : r.status === 404 || /nicht angebunden/.test(r.meldung || "") ? "fehlt" : "fehler";
  return { ok: true, planr: kaputt.hkp ? "fehler" : planr, plaene };
}
