// "Clara, fuell mir meinen Kalender vom ... bis ..." (Michael 07.12.2026).
//
// Regeln (Thread "FillR verbessern", 07.12.2026, von Michael bestaetigt bzw. festgelegt):
//   * alle Luecken im Zeitraum, die frueheste hat Vorrang und wird zuerst angeboten;
//   * Lisa ruft die Patienten an, die am laengsten nicht da waren, zuerst; wer in einem frueheren Zeitraum schon
//     angerufen wurde (abgelehnt, nicht erreicht), steht hinten;
//   * keiner wird in einem Zeitraum zweimal angerufen; der Pool wird vor jeder neuen Runde frisch gelesen, wer gebucht
//     hat oder einen Termin vor sich hat, ist draussen;
//   * passt die angebotene Luecke nicht, nennt Lisa im selben Gespraech die anderen offenen Luecken (Terminangebote),
//     sonst vereinbart sie einen anderen Termin;
//   * es wird nicht aufgehoert, bevor alles gefuellt ist: ausserhalb der Anrufzeiten wird gewartet; eine Luecke bleibt
//     nur offen, wenn sie zu kurzfristig wird oder fuer sie niemand mehr im Pool ist. Beides steht im Bericht.
//   * Zeitraum hoechstens MAS_ZEITRAUM_TAGE Tage (Vorgabe 14).
//
// Je Zeitraum laeuft immer genau EINE Aktion der Plattform (fuer die frueheste offene Luecke, bis zu 20 Patienten).
// Der Takt (server.js, jede Minute) wertet sie aus und startet die naechste Runde. Stand in Firestore
// clients/<id>/mas_luecken_zeitraum/<id>.

import { berlinMs } from "../brain/zurueckstellen.js";

const s = (v) => (v == null ? "" : String(v).trim());
const TZ = "Europe/Berlin";
export const RUNDE_HOECHSTENS = 20;
export const ALTERNATIVEN_HOECHSTENS = 5;
/** Kuerzer vor Beginn wird fuer eine Luecke nicht mehr angerufen (die Plattform verlangt 20 Minuten). */
export const VORLAUF_MS = 30 * 60_000;
export const zeitraumTageHoechstens = () => Math.max(1, Math.min(31, Number(process.env.MAS_ZEITRAUM_TAGE) || 14));

const ymd = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const tagPlus = (tag, n) => ymd(berlinMs(tag, 12 * 60) + n * 86_400_000);

/** Pure: Zeitraum pruefen. Liefert { von, bis, tage } oder { fehler }. */
export function zeitraumPruefen(von, bis, heute, max = zeitraumTageHoechstens()) {
  const ok = (t) => /^\d{4}-\d{2}-\d{2}$/.test(s(t));
  const v = ok(von) ? s(von) : heute;
  const b = ok(bis) ? s(bis) : v;
  if (b < v) return { fehler: "Das Ende des Zeitraums liegt vor dem Anfang." };
  if (b < heute) return { fehler: "Der Zeitraum liegt in der Vergangenheit." };
  const start = v < heute ? heute : v;
  const tage = Math.round((berlinMs(b, 720) - berlinMs(start, 720)) / 86_400_000) + 1;
  if (tage > max) return { fehler: `Ich fülle höchstens ${max} Tage auf einmal. Bitte nennen Sie mir einen kürzeren Zeitraum.` };
  return { von: start, bis: b, tage };
}

/** Pure: Luecken aus dem Fund in die Form des Zeitraums, frueheste zuerst. */
export function lueckenAus(gaps, { von, bis }) {
  return (gaps || [])
    .filter((g) => s(g.date) >= von && s(g.date) <= bis && Number(g.minutes) > 0 && s(g.calendarId))
    .map((g) => {
      const startMs = berlinMs(s(g.date), Number(g.startMin) || 0);
      return {
        date: s(g.date), startMin: Number(g.startMin) || 0, endMin: Number(g.endMin) || 0, minutes: Number(g.minutes) || 0,
        calendarId: s(g.calendarId), calendarName: s(g.calendarName), startMs, endMs: startMs + Number(g.minutes) * 60_000,
        status: "offen", wer: "", grund: "",
      };
    })
    .sort((a, b) => a.startMs - b.startMs);
}

/** Pure: offene Luecken, die zu kurzfristig geworden sind, abschliessen; die frueheste noch offene liefern. */
export function naechsteLuecke(luecken, jetzt) {
  for (const l of luecken) {
    if (l.status === "offen" && l.startMs - VORLAUF_MS <= jetzt) { l.status = "zu_kurzfristig"; }
  }
  return luecken.find((l) => l.status === "offen") || null;
}

/** Pure: Pool fuer eine Runde. Ohne die in diesem Zeitraum schon Angerufenen und die in laufenden Aktionen;
 * wer in frueheren Zeitraeumen angerufen wurde, hinten; sonst am laengsten nicht da zuerst. */
export function poolFuerRunde(kandidaten, { angerufen = [], belegt = [], frueher = [], ganzHinten = [] } = {}, max = RUNDE_HOECHSTENS) {
  const raus = new Set([...angerufen, ...belegt].map(s));
  const hinten = new Set(frueher.map(s));
  // Abgewaehlte (Michael 11.12.2026: "die abgewaehlten kommen ganz nach hinten"): nach allen anderen, auch nach den
  // frueher Angerufenen.
  const zuletzt = new Set(ganzHinten.map(s));
  return (kandidaten || [])
    .filter((p) => !raus.has(s(p.patientId)))
    .map((p, i) => ({ p, i, hinten: zuletzt.has(s(p.patientId)) ? 2 : hinten.has(s(p.patientId)) || p.kuerzlichAngerufen ? 1 : 0 }))
    .sort((a, b) => a.hinten - b.hinten || (Number(b.p.overdueDays) || 0) - (Number(a.p.overdueDays) || 0) || a.i - b.i)
    .slice(0, max)
    .map((x) => x.p);
}

/** Pure: weitere offene Luecken desselben Kalenders, die Lisa im Gespraech anbieten darf. */
export function alternativenFuer(luecken, haupt, jetzt) {
  return luecken
    .filter((l) => l !== haupt && l.status === "offen" && l.calendarId === haupt.calendarId && l.startMs - VORLAUF_MS > jetzt)
    .slice(0, ALTERNATIVEN_HOECHSTENS)
    .map((l) => ({ startMs: l.startMs, endMs: l.endMs }));
}

const PUNKT = /(\d{2})\.(\d{2})\.(\d{4}) um (\d{1,2}):(\d{2})/;

/**
 * Pure: eine Aktion der Plattform in den Zeitraum uebernehmen. Angerufene merken; Zusage in der Luecke schliesst sie;
 * ein anderer gebuchter Termin, der in einer offenen Luecke des Zeitraums liegt, schliesst diese.
 * Gibt zurueck, ob die Aktion zu Ende ist.
 */
export function aktionUebernehmen(z, aktion, jetzt) {
  const angerufen = new Set(z.angerufen || []);
  const gebucht = new Set(z.gebucht || []);
  for (const p of aktion?.patienten || []) {
    const id = s(p.patientId);
    if (p.status && p.status !== "wartet" && p.status !== "nicht_angerufen") angerufen.add(id);
    if (p.status === "termin_anders" && !gebucht.has(id)) {
      const m = PUNKT.exec(s(p.hinweis));
      if (m) {
        gebucht.add(id);
        const ms = berlinMs(`${m[3]}-${m[2]}-${m[1]}`, Number(m[4]) * 60 + Number(m[5]));
        const l = (z.luecken || []).find((x) => x.status === "offen" && x.startMs <= ms && ms < x.endMs);
        if (l) { l.status = "zu"; l.wer = s(p.name); l.grund = s(p.grundName); }
        else z.andereTage = [...(z.andereTage || []), { patientId: id, name: s(p.name), ms }];
      }
    }
  }
  z.angerufen = [...angerufen];
  z.gebucht = [...gebucht];
  const haupt = (z.luecken || []).find((l) => l.startMs === aktion?.startMs && l.calendarId === aktion?.calendarId);
  const fertig = aktion && aktion.status !== "laeuft";
  if (fertig && haupt && haupt.status === "offen") {
    const drin = (aktion.patienten || []).find((p) => p.status === "termin");
    if (aktion.status === "gefuellt" && drin) { haupt.status = "zu"; haupt.wer = s(drin.name); haupt.grund = s(drin.grundName); }
    else if (aktion.status === "gefuellt" || aktion.status === "belegt") { haupt.status = "zu"; haupt.wer = ""; }
    else if (aktion.status === "vorbei" || haupt.startMs - VORLAUF_MS <= jetzt) haupt.status = "zu_kurzfristig";
  }
  if (fertig && aktion.status === "gestoppt") z.status = "gestoppt";
  return !!fertig;
}

const tagZeit = (ms) => {
  const d = new Date(ms);
  return `${new Intl.DateTimeFormat("de-DE", { timeZone: TZ, weekday: "long", day: "numeric", month: "numeric" }).format(d)} um `
    + `${new Intl.DateTimeFormat("de-DE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(d)} Uhr`;
};
const liste = (x) => (x.length <= 1 ? x.join("") : `${x.slice(0, -1).join(", ")} und ${x[x.length - 1]}`);

/** Pure: Bericht ueber einen Zeitraum, sprechfertig. */
export function zeitraumBericht(z) {
  const L = z.luecken || [];
  const zu = L.filter((l) => l.status === "zu");
  const offen = L.filter((l) => l.status !== "zu");
  // Eine einzelne Luecke laeuft seit 10.12.2026 auf demselben Weg (Nachladen bis voll, Flipscreen, Stand).
  const kopf = z.einzeln && L.length
    ? `Zur Lücke ${tagZeit(L[0].startMs)}: ${zu.length ? "sie ist zu." : z.status === "laeuft" ? "Lisa ruft gerade an." : "sie ist offen geblieben."}`
    : `Zum Zeitraum ${tagKurz(z.von)} bis ${tagKurz(z.bis)}: ${zu.length} von ${L.length} ${L.length === 1 ? "Lücke ist" : "Lücken sind"} zu.`;
  const kommen = zu.filter((l) => l.wer).map((l) => `${l.wer} am ${tagZeit(l.startMs)}`);
  const teile = [kopf];
  if (kommen.length) teile.push(`Es ${kommen.length === 1 ? "kommt" : "kommen"} ${liste(kommen)}.`);
  const anders = (z.andereTage || []).map((a) => `${a.name} am ${tagZeit(a.ms)}`);
  if (anders.length) teile.push(`Einen anderen Termin gebucht ${anders.length === 1 ? "hat" : "haben"} ${liste(anders)}.`);
  const grund = { zu_kurzfristig: "zu kurzfristig", pool_leer: "niemand mehr im Pool", offen: z.status === "laeuft" ? "Lisa ruft noch an" : "offen" };
  if (offen.length) teile.push(`Offen: ${liste(offen.slice(0, 6).map((l) => `${tagZeit(l.startMs)} (${grund[l.status] || "offen"})`))}${offen.length > 6 ? ` und ${offen.length - 6} weitere` : ""}.`);
  const n = z.angerufen?.length || 0;
  teile.push(`Angerufen hat Lisa ${n === 1 ? "einen Patienten" : `${n} Patienten`}.`);
  if (z.trocken) teile.push("Das war ein Probelauf ohne echte Anrufe.");
  return teile.join(" ");
}
function tagKurz(tag) {
  const [, m, t] = s(tag).split("-");
  return t && m ? `${Number(t)}.${Number(m)}.` : s(tag);
}

/** Pure: Vorschau vor dem Ja. */
export function zeitraumVorschau({ von, bis, luecken, erste, pool, thema }) {
  if (!luecken.length) return { start: false, text: `Zwischen ${tagKurz(von)} und ${tagKurz(bis)} sehe ich keine Lücke. Angelegt ist nichts.` };
  if (!pool.length) return { start: false, text: `Ich sehe ${luecken.length} ${luecken.length === 1 ? "Lücke" : "Lücken"}, aber für die erste, ${tagZeit(erste.startMs)}, ist niemand im Pool, den Lisa anrufen kann. Angelegt ist nichts.` };
  const vorn = pool.slice(0, 3).map((p) => p.name);
  return {
    start: true,
    text: `Zwischen ${tagKurz(von)} und ${tagKurz(bis)} sehe ich ${luecken.length} ${luecken.length === 1 ? "Lücke" : "Lücken"}. `
      + `Lisa fängt mit der frühesten an, ${tagZeit(erste.startMs)}${erste.calendarName ? ` bei ${erste.calendarName}` : ""}${thema ? `, Thema: ${thema}` : "."} `
      + `Zuerst ruft sie ${liste(vorn)} an, wer am längsten nicht da war, zuerst. Jeder wird höchstens einmal angerufen, passt die Lücke nicht, bietet sie die anderen an. `
      + "Sie macht weiter, bis alles gefüllt ist, auch an den nächsten Tagen in den Anrufzeiten. Soll Lisa loslegen?",
  };
}

const ZEIT_KURZ = (ms) => new Intl.DateTimeFormat("de-DE", { timeZone: TZ, weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
const PATIENT_WORT = {
  wartet: "wartet", wird_angerufen: "wird gerade angerufen", termin: "Termin gebucht", termin_anders: "anderer Termin gebucht",
  rueckruf: "will zurückrufen", erreicht: "erreicht, kein Termin", nicht_erreicht: "nicht erreicht", nicht_angerufen: "nicht mehr angerufen",
};
const LUECKE_WORT = { offen: "offen", zu: "gefüllt", zu_kurzfristig: "zu kurzfristig", pool_leer: "niemand mehr im Pool" };

/**
 * Pure: Live-Ansicht fuer den Flipscreen (Michael 07.12.2026: "die Telefonliste in real-time wie beim FillR",
 * auch nach Auflegen und Neustart von Clara). `aktion` ist die laufende Lisa-Aktion (oder null).
 */
export function liveAnsicht(z, aktion, jetzt = Date.now()) {
  if (!z) return { ok: true, zeitraum: null };
  const L = z.luecken || [];
  const lauf = aktion && s(aktion.status) ? aktion : null;
  const haupt = lauf ? L.find((l) => l.startMs === lauf.startMs && s(l.calendarId) === s(lauf.calendarId)) : null;
  return {
    ok: true,
    zeitraum: {
      id: s(z.id), von: s(z.von), bis: s(z.bis), status: s(z.status), trocken: !!z.trocken,
      titel: z.einzeln && L.length ? `Lücke füllen ${ZEIT_KURZ(L[0].startMs)}` : `Kalender füllen ${tagKurz(z.von)} bis ${tagKurz(z.bis)}`,
      einzeln: !!z.einzeln,
      zuZahl: L.filter((l) => l.status === "zu").length, lueckenZahl: L.length, angerufen: (z.angerufen || []).length,
      warteGrund: s(z.warteGrund),
      luecken: L.map((l) => ({
        zeit: ZEIT_KURZ(l.startMs), wer: s(l.wer), status: s(l.status) || "offen",
        wort: l.wer ? `${LUECKE_WORT.zu}: ${l.wer}` : (LUECKE_WORT[l.status] || "offen"),
        jetzt: !!haupt && l === haupt,
      })),
      aktuell: lauf ? {
        zeit: ZEIT_KURZ(lauf.startMs), status: s(lauf.status), trocken: !!lauf.trocken,
        patienten: (lauf.patienten || []).map((p) => ({
          name: s(p.name), grund: s(p.grundName), status: s(p.status),
          wort: PATIENT_WORT[p.status] || s(p.status), hinweis: s(p.hinweis).slice(0, 160),
        })),
      } : null,
      andereTage: (z.andereTage || []).map((a) => ({ name: s(a.name), zeit: ZEIT_KURZ(a.ms) })),
      bericht: z.status === "laeuft" ? "" : zeitraumBericht(z),
      geaendertMs: Number(z.geaendertMs) || 0,
      stand: jetzt,
    },
  };
}

/**
 * Pure: frisch gelesene Luecken nach einer Buchung dazunehmen (Michael 07.12.2026: ein leerer Tag ist EINE grosse
 * Luecke; nach jeder Buchung den Tag neu einlesen und weiterfuellen, bis er voll ist oder niemand mehr passt).
 * Neu ist eine Luecke, deren Beginn und Kalender es noch nicht gibt; bekannte (auch die ohne Pool) kommen nie doppelt.
 * Gibt die Zahl der neuen Luecken zurueck und aendert `z.luecken`.
 */
export function lueckenErgaenzen(z, frisch) {
  // Einzelne Luecke: nur der Rest derselben Luecke kommt dazu, nicht die anderen Luecken des Tages.
  const f = z.einzeln && z.fenster ? { von: Number(z.fenster.startMs) || 0, bis: Number(z.fenster.endMs) || 0 } : null;
  if (f) frisch = (frisch || []).filter((l) => s(l.calendarId) === s(z.calendarId) && l.startMs >= f.von && l.startMs < f.bis);
  const bekannt = new Set((z.luecken || []).map((l) => `${s(l.calendarId)}|${l.startMs}`));
  const neu = (frisch || []).filter((l) => !bekannt.has(`${s(l.calendarId)}|${l.startMs}`));
  if (neu.length) z.luecken = [...(z.luecken || []), ...neu].sort((a, b) => a.startMs - b.startMs);
  return neu.length;
}

/** Pure: Zahl der Tage von `von` bis `bis` einschliesslich. */
export function tageVon(von, bis) {
  return Math.max(1, Math.round((berlinMs(bis, 12 * 60) - berlinMs(von, 12 * 60)) / 86_400_000) + 1);
}

/** Pure: was die FillR-Maske vom Zeitraum einer Luecke braucht (Stand, laufende Runde, Aktionen aller Runden). */
export function maskenSicht(z) {
  return {
    id: s(z?.id), status: s(z?.status), aktionId: s(z?.aktionId), aktionen: (z?.aktionen || []).map(s).filter(Boolean),
    angerufen: (z?.angerufen || []).length, ausgenommen: (z?.ausser || []).length, hinten: (z?.hinten || []).length, warteGrund: s(z?.warteGrund),
    lueckeStatus: s(z?.luecken?.[0]?.status), quelle: s(z?.quelle),
  };
}

/**
 * Pure: der Zeitraum fuer eine Luecke, deren erste Runde die FillR-Maske gestartet hat (Michael 10.12.2026: die Maske
 * laedt wie der Sprachweg nach, bis die Luecke voll ist). Die laufende Aktion der Maske ist die erste Runde; wer darin
 * steht, gilt als angerufen (niemand zweimal), wen die Praxis abgewaehlt hat, ist ausgenommen.
 */
export function maskenZeitraum({ id, clientId, locationId, luecke, aktionId, angerufen = [], ausser = [], hinten = [], text = "", wer = "" }, jetzt = Date.now()) {
  const luecken = lueckenAus([luecke], { von: s(luecke?.date), bis: s(luecke?.date) });
  if (!luecken.length || !s(aktionId) || !s(locationId)) return null;
  const l = luecken[0];
  return {
    id, clientId, locationId: s(locationId), von: l.date, bis: l.date, calendarId: l.calendarId, luecken,
    angerufen: [...new Set(angerufen.map(s).filter(Boolean))], andereTage: [], aktionId: s(aktionId), aktionen: [s(aktionId)],
    status: "laeuft", wer: s(wer).slice(0, 60), einzeln: true, fenster: { startMs: l.startMs, endMs: l.endMs }, quelle: "maske",
    ausser: [...new Set(ausser.map(s).filter(Boolean))], hinten: [...new Set(hinten.map(s).filter(Boolean))], text: s(text).slice(0, 600),
    erstelltMs: jetzt, geaendertMs: jetzt, berichtetMs: 0, trocken: false, warteGrund: "",
  };
}
