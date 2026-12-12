// Lenas Worksheet (Michael 11.12.2026): der Behandlungsplan lebt AM PATIENTEN,
// nicht am Termin und nicht im Browser-Fenster.
//   clients/{clientId}/lenaWorksheets/{patientId}
// Termine ohne Patientennummer bekommen ein eigenes Blatt je Termin
// ("termin_<id>"), damit nie zwei Patienten in einem Blatt landen.
// Schreiben nur mit der Fassung (rev), die zuletzt gelesen wurde: zwei offene
// Fenster ueberschreiben sich nicht still.

const MAX_POSTEN = 120;
const MAX_ZAEHNE = 120000;
const DATUM = /^\d{4}-\d{2}-\d{2}$/;
const SCHLUESSEL = /^[A-Za-z0-9_-]{1,80}$/;

const text = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
// Termine sind Verweise auf echte Kalendertermine (12.12.2026), nie ein von Hand getipptes Datum.
const terminId = (v) => (/^[A-Za-z0-9_-]{6,80}$/.test(String(v || "")) && !datum(v) ? String(v) : "");
const datum = (v) => (DATUM.test(String(v || "")) ? String(v) : "");
const zeit = (v) => {
  const t = Date.parse(String(v || ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : "";
};
const eintraege = (o, n) => (o && typeof o === "object" && !Array.isArray(o)
  ? Object.entries(o).filter(([k]) => SCHLUESSEL.test(k)).slice(0, n) : []);

/** Nur bekannte Felder, feste Grenzen. Alles andere faellt weg. */
export function worksheetBereinigen(roh) {
  const r = roh && typeof roh === "object" ? roh : {};
  const posten = {};
  for (const [id, p] of eintraege(r.posten, MAX_POSTEN)) {
    const sec = Number(p?.sec);
    const title = text(p?.title, 200);
    if (!title || !(sec >= 1 && sec <= 5)) continue;
    posten[id] = {
      id, title, sec,
      fach: text(p.fach, 20),
      hint: text(p.hint, 300),
      group: text(p.group, 80),
      seit: zeit(p.seit),
      erledigt: datum(p.erledigt),
    };
  }
  const termine = {};
  for (const [k, v] of eintraege(r.termine, MAX_POSTEN)) if (terminId(v)) termine[k] = terminId(v);
  const dokumente = {};
  for (const [k, v] of eintraege(r.dokumente, 60)) if (datum(v)) dokumente[k] = datum(v);
  const uebergabe = {};
  for (const [k, v] of eintraege(r.uebergabe, 60)) if (datum(v)) uebergabe[k] = datum(v);
  const fertig = {};
  for (const n of [1, 2, 3, 4]) if (datum(r.fertig?.[n])) fertig[n] = datum(r.fertig[n]);
  let zaehneJson = "";
  if (r.zaehne && typeof r.zaehne === "object") {
    zaehneJson = JSON.stringify(r.zaehne);
    if (zaehneJson.length > MAX_ZAEHNE) throw new Error("befund_zu_gross");
  }
  return { posten, termine, dokumente, uebergabe, fertig, befundAm: datum(r.befundAm), zaehneJson };
}

export function worksheetAntwort(d) {
  if (!d) return { rev: 0, stand: null };
  let zaehne = null;
  try { zaehne = d.zaehneJson ? JSON.parse(d.zaehneJson) : null; } catch { zaehne = null; }
  return {
    rev: Number(d.rev) || 0,
    updatedAt: d.updatedAt || "",
    stand: {
      posten: d.posten || {}, termine: d.termine || {}, dokumente: d.dokumente || {},
      uebergabe: d.uebergabe || {}, fertig: d.fertig || {}, befundAm: d.befundAm || "", zaehne,
    },
  };
}

const patientVon = (a) => String(a?.patient?.id || a?.patientId || "").trim();

/** Blatt-Kennung: Patient des Termins, sonst der Termin selbst. null = Termin fehlt. */
async function blatt(db, k) {
  const snap = await db.collection("clients").doc(k.clientId)
    .collection("locations").doc(k.locationId)
    .collection("appointments").doc(k.appointmentId).get();
  if (!snap.exists) return null;
  const a = snap.data() || {};
  const pid = patientVon(a);
  const id = /^[A-Za-z0-9_.-]{1,120}$/.test(pid) && !/^\.+$/.test(pid) ? pid : `termin_${k.appointmentId}`;
  return { id, ref: db.collection("clients").doc(k.clientId).collection("lenaWorksheets").doc(id) };
}

const alsZeit = (v) => {
  const d = v?.toDate ? v.toDate() : v instanceof Date ? v : new Date(v || NaN);
  return Number.isFinite(d.getTime()) ? d.toISOString() : "";
};
const geloescht = (a) => a.isDeleted === true || !!a.deletedAt || a.status === "declined" || Number(a.patientStatus) === 5;

/**
 * Echte Termine des Patienten an diesem Standort, aelteste zuerst: das letzte
 * Jahr und alles Kuenftige. Abgesagte fehlen, daran erkennt das Worksheet eine
 * Absage. Nur lesen.
 */
export async function worksheetTermine(db, k, jetzt = Date.now()) {
  const alle = db.collection("clients").doc(k.clientId)
    .collection("locations").doc(k.locationId).collection("appointments");
  const snap = await alle.doc(k.appointmentId).get();
  if (!snap.exists) return { ok: false, error: "appointment_not_found" };
  const pid = patientVon(snap.data());
  if (!pid) return { ok: true, termine: [] };
  const q = await alle.where("patient.id", "==", pid).get();
  const termine = [];
  q.forEach((d) => {
    const a = d.data() || {};
    const start = alsZeit(a.start);
    if (!start || geloescht(a) || (a.calendarItemType && a.calendarItemType !== "appointment")) return;
    if (Date.parse(start) < jetzt - 365 * 86400000) return;
    const ps = Number(a.patientStatus) || 0;
    termine.push({
      id: d.id, start, ende: alsZeit(a.end),
      motiv: text(a.visitMotive?.name, 120), motivId: text(a.visitMotive?.id, 80), arzt: text(a.calendar?.name, 120), kalenderId: text(a.calendar?.id, 80),
      zustand: ps === 4 ? "verpasst" : ps === 2 ? "behandelt" : "geplant",
      dieser: d.id === k.appointmentId,
    });
  });
  termine.sort((x, y) => x.start.localeCompare(y.start));
  return { ok: true, termine };
}

/**
 * SignR am Patienten (12.12.2026), nur lesen: seine Dokumente mit Stand und die
 * Vorlagen der Praxis. Unterschrieben ist nur, was SignR so fuehrt.
 */
export async function worksheetDokumente(db, k, jetzt = Date.now()) {
  const ort = db.collection("clients").doc(k.clientId).collection("locations").doc(k.locationId);
  const snap = await ort.collection("appointments").doc(k.appointmentId).get();
  if (!snap.exists) return { ok: false, error: "appointment_not_found" };
  const pid = patientVon(snap.data());
  const [vs, ds] = await Promise.all([
    ort.collection("pdocuments").get(),
    pid ? ort.collection("patients").doc(pid).collection("pdocuments").get() : null,
  ]);
  const vorlagen = [], dokumente = [];
  vs.forEach((d) => { const name = text(d.data()?.name, 120); if (name) vorlagen.push({ id: d.id, name }); });
  ds?.forEach((d) => {
    const v = d.data() || {};
    const bis = alsZeit(v.expiresAt);
    const zustand = { none: "auswahl", sent: "bereitgestellt", signed: "unterschrieben", expired: "abgelaufen" }[v.status || "none"];
    if (!zustand) return;
    dokumente.push({
      id: d.id, vorlage: String(v.templateId || d.id), name: text(v.name, 120),
      zustand: zustand === "unterschrieben" && bis && Date.parse(bis) < jetzt ? "abgelaufen" : zustand,
      am: zustand === "unterschrieben" ? alsZeit(v.pdfCreatedAt) : "", bis,
    });
  });
  vorlagen.sort((a, b) => a.name.localeCompare(b.name, "de"));
  dokumente.sort((a, b) => b.am.localeCompare(a.am));
  return { ok: true, vorlagen, dokumente };
}

export async function worksheetLaden(db, k) {
  const b = await blatt(db, k);
  if (!b) return { ok: false, error: "appointment_not_found" };
  const s = await b.ref.get();
  return { ok: true, ...worksheetAntwort(s.exists ? s.data() : null) };
}

export async function worksheetSpeichern(db, k, { rev, stand, updatedBy }) {
  const sauber = worksheetBereinigen(stand);
  const b = await blatt(db, k);
  if (!b) return { ok: false, error: "appointment_not_found" };
  return db.runTransaction(async (tx) => {
    const s = await tx.get(b.ref);
    const alt = s.exists ? s.data() : null;
    const ist = Number(alt?.rev) || 0;
    if (ist !== (Number(rev) || 0)) return { ok: false, error: "veraltet", ...worksheetAntwort(alt) };
    const updatedAt = new Date().toISOString();
    // Ganzes Blatt schreiben: ein abgewaehlter Posten muss auch wirklich weg sein.
    tx.set(b.ref, {
      ...sauber, rev: ist + 1, updatedAt, updatedBy: String(updatedBy || "").slice(0, 60),
      createdAt: alt?.createdAt || updatedAt,
      letzterTermin: { locationId: k.locationId, appointmentId: k.appointmentId },
    });
    return { ok: true, rev: ist + 1, updatedAt };
  });
}
