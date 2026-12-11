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
  for (const [k, v] of eintraege(r.termine, MAX_POSTEN)) if (datum(v)) termine[k] = datum(v);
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

/** Blatt-Kennung: Patient des Termins, sonst der Termin selbst. null = Termin fehlt. */
async function blatt(db, k) {
  const snap = await db.collection("clients").doc(k.clientId)
    .collection("locations").doc(k.locationId)
    .collection("appointments").doc(k.appointmentId).get();
  if (!snap.exists) return null;
  const a = snap.data() || {};
  const pid = String(a.patientId || a.patient?.id || "").trim();
  const id = /^[A-Za-z0-9_.-]{1,120}$/.test(pid) && !/^\.+$/.test(pid) ? pid : `termin_${k.appointmentId}`;
  return { id, ref: db.collection("clients").doc(k.clientId).collection("lenaWorksheets").doc(id) };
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
