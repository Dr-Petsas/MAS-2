// Termin-Auftrag fuer Lisa V8 aus einem Anrufauftrag von Clara (Michael 03.12.2026, Anruf Waldenmeyer).
//
// Sagt der Arzt "ruf Herrn X an und mach einen Termin fuer ...", entscheidet Claras Modell, dass es ein Termin ist,
// und nennt den Besuchsgrund in seinen Worten. Hier wird dieser Name nur noch in der Liste der Besuchsgruende der
// Praxis nachgeschlagen (gleicher Name, sonst genau ein Name, der den anderen enthaelt). Passt keiner, bekommt
// Clara die Liste und fragt nach: geraten wird nicht. Mit dem Kontext sucht Lisa V8 selbst freie Zeiten und bucht.

// Schreibweise angleichen ("ZE-Besprechung" = "ZE Besprechung"), sonst nichts.
const klein = (s) => String(s || "").replace(/[-_/]+/g, " ").trim().replace(/\s+/g, " ").toLowerCase();

/** Besuchsgrund der Praxis zum genannten Namen, oder null. Pure. */
export function besuchsgrundZu(booking, name) {
  const q = klein(name);
  const liste = (Array.isArray(booking?.visitMotives) ? booking.visitMotives : []).filter((v) => v?.id && v?.name);
  if (!q) return null;
  const gleich = liste.find((v) => klein(v.name) === q);
  if (gleich) return gleich;
  const teil = liste.filter((v) => klein(v.name).includes(q) || q.includes(klein(v.name)));
  return teil.length === 1 ? teil[0] : null;
}

/** Namen der Besuchsgruende zum Vorlesen, hoechstens `max`. Pure. */
export function besuchsgruendeText(booking, max = 12) {
  const namen = (Array.isArray(booking?.visitMotives) ? booking.visitMotives : []).map((v) => String(v?.name || "").trim()).filter(Boolean);
  return namen.slice(0, max).join(", ");
}

/**
 * Kalender-Kontext fuer den Termin-Auftrag. Pure.
 * @returns {{ok:true, bookingContext:object} | {ok:false, grund:"patient"|"besuchsgrund"|"kalender", message:string}}
 */
export function terminKontext(booking, { patientId, patientName, besuchsgrund, kalender }) {
  if (!String(patientId || "").trim()) {
    return { ok: false, grund: "patient", message: "Für einen Termin brauche ich den Patienten aus der Kartei. Wie heißt er genau?" };
  }
  const vm = besuchsgrundZu(booking, besuchsgrund);
  if (!vm) {
    const liste = besuchsgruendeText(booking);
    return {
      ok: false, grund: "besuchsgrund",
      message: liste
        ? `Für welchen Besuchsgrund soll Lisa den Termin suchen? In der Praxis gibt es: ${liste}.`
        : "In der Praxis sind keine Besuchsgründe hinterlegt. Ohne Besuchsgrund kann Lisa keinen Termin eintragen.",
    };
  }
  const cals = Array.isArray(booking?.calendars) ? booking.calendars : [];
  const cal = kalender || cals.find((c) => c.id === String(booking?.defaultCalendarId || "")) || (cals.length === 1 ? cals[0] : null);
  if (!cal?.id) {
    return { ok: false, grund: "kalender", message: "Bei welchem Behandler soll Lisa den Termin suchen?" };
  }
  return {
    ok: true,
    bookingContext: {
      kind: "clara-termin",
      patientId: String(patientId),
      patientName: String(patientName || "").trim() || null,
      visitMotiveId: String(vm.id),
      visitMotiveName: vm.name || null,
      calendarId: String(cal.id),
      calendarName: cal.name || null,
      slotIso: null,
    },
  };
}

/** Was Clara vor dem Ja vorliest: was Lisa sagt und ob sie einen Termin eintraegt. Pure. */
export function anrufVorschauText({ instruction, bookingContext }) {
  const text = String(instruction || "").trim();
  const teile = [];
  if (text) teile.push(`Lisa richtet aus: „${text}“`);
  if (bookingContext?.visitMotiveId) {
    const wo = [bookingContext.visitMotiveName, bookingContext.calendarName ? `bei ${bookingContext.calendarName}` : ""].filter(Boolean).join(" ");
    teile.push(`Sie sucht einen freien Termin${wo ? ` für ${wo}` : ""} und trägt ihn ein.`);
  }
  return teile.join(" ");
}
