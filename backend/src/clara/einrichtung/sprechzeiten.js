// Praxis-Einrichtung mit Clara: Teil "sprechzeiten" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { hatZeiten, hauptStandort, istJa, meineKalender, s } from "./basis.js";

// ── Sprechzeiten (persoenliche Ebene) ────────────────────────────────────────
// Format wie docgendaweb shared/src/models/availabilitySlot.ts und functions/src/services/availabilitySlotsSetup.ts:
// woechentlich wiederkehrend, Startdatum = erster passender Wochentag im Januar 2026.

export const WOCHENTAGE = [
  { key: "montag", label: "Montag", js: 1, start: "2026-01-05", oh: "monday" },
  { key: "dienstag", label: "Dienstag", js: 2, start: "2026-01-06", oh: "tuesday" },
  { key: "mittwoch", label: "Mittwoch", js: 3, start: "2026-01-07", oh: "wednesday" },
  { key: "donnerstag", label: "Donnerstag", js: 4, start: "2026-01-08", oh: "thursday" },
  { key: "freitag", label: "Freitag", js: 5, start: "2026-01-09", oh: "friday" },
  { key: "samstag", label: "Samstag", js: 6, start: "2026-01-10", oh: "saturday" },
  { key: "sonntag", label: "Sonntag", js: 0, start: "2026-01-11", oh: "sunday" },
];
export const SPRECHZEIT_TAGE = WOCHENTAGE.map((w) => w.key);

/** "08:30" -> { hour: 8, minute: 30 }; nur das feste Format, das das Sprachmodell liefert. */
export function uhrzeit(x) {
  // Das Sprachmodell liefert die Uhrzeit fertig als "HH:MM"; hier wird nur die Form geprueft, nichts verstanden.
  const teile = s(x).split(":");
  if (teile.length !== 2 || !teile[0] || teile[1].length !== 2) return null;
  const hour = Number(teile[0]), minute = Number(teile[1]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || minute < 0) return null;
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) return null;
  return { hour, minute };
}
export const minuten = (t) => t.hour * 60 + t.minute;
export function uhrSagen(t) { return t.minute ? `${t.hour}:${String(t.minute).padStart(2, "0")}` : `${t.hour}`; }

/** Eintraege [{ tage | tag, von, bis }] auf einzelne Tage verteilen und die Form pruefen. */
export function tagesBloecke(liste, fehlt) {
  const aus = [];
  for (const z of liste) {
    if (!z || typeof z !== "object") continue;
    const tage = [...new Set((Array.isArray(z.tage) ? z.tage : [z.tag]).map((x) => s(x).toLowerCase()).filter(Boolean))];
    const von = uhrzeit(z.von), bis = uhrzeit(z.bis);
    const unbekannt = tage.filter((x) => !SPRECHZEIT_TAGE.includes(x));
    if (!tage.length || unbekannt.length) { fehlt.push("die Wochentage"); continue; }
    if (!von || !bis) { fehlt.push("die Uhrzeiten von und bis"); continue; }
    if (minuten(bis) <= minuten(von)) { fehlt.push(`eine Endzeit nach ${uhrSagen(von)} Uhr`); continue; }
    for (const tag of tage) aus.push({ tag, von, bis });
  }
  return aus;
}
export const ausMinuten = (m) => ({ hour: Math.floor(m / 60), minute: m % 60 });

/**
 * Eingabe vom Sprachmodell, fertig verstanden:
 *   zeiten = [{ tage: ["montag", ...], von: "08:00", bis: "18:00" }, ...]   Sprechzeiten
 *   pausen = [{ tage: [...], von: "12:00", bis: "13:00" }, ...]               werden aus den Sprechzeiten herausgeschnitten
 * Liefert { bloecke: [{ tag, von, bis }] nach Wochentag und Uhrzeit sortiert, fehlt, konflikte: [Wochentage],
 * pauseDaneben: [Wochentage, an denen die Pause keine Sprechzeit trifft] }. Rein, damit testbar.
 */
export function sprechzeitenEingabe(zeiten, pausen = []) {
  const liste = Array.isArray(zeiten) ? zeiten.slice(0, 40) : [];
  const fehlt = [];
  const konflikte = [];
  const pauseDaneben = [];
  let bloecke = tagesBloecke(liste, fehlt);
  if (!liste.length) fehlt.push("die Sprechzeiten (Wochentage mit Uhrzeit von und bis)");
  const rang = (tag) => SPRECHZEIT_TAGE.indexOf(tag);
  const sortieren = (l) => l.sort((a, b) => rang(a.tag) - rang(b.tag) || minuten(a.von) - minuten(b.von));
  sortieren(bloecke);
  for (let i = 1; i < bloecke.length; i++) {
    const a = bloecke[i - 1], b = bloecke[i];
    if (a.tag === b.tag && minuten(b.von) < minuten(a.bis)) konflikte.push(WOCHENTAGE[rang(a.tag)].label);
  }
  // Pausen herausschneiden: aus 8-18 mit Pause 12-13 werden 8-12 und 13-18.
  for (const p of tagesBloecke(Array.isArray(pausen) ? pausen.slice(0, 40) : [], fehlt)) {
    const pa = minuten(p.von), pz = minuten(p.bis);
    let getroffen = false;
    bloecke = bloecke.flatMap((b) => {
      const a = minuten(b.von), z = minuten(b.bis);
      if (b.tag !== p.tag || pz <= a || pa >= z) return [b];
      getroffen = true;
      const teile = [];
      if (pa > a) teile.push({ tag: b.tag, von: b.von, bis: ausMinuten(pa) });
      if (pz < z) teile.push({ tag: b.tag, von: ausMinuten(pz), bis: b.bis });
      return teile;
    });
    if (!getroffen) pauseDaneben.push(WOCHENTAGE[rang(p.tag)].label);
  }
  sortieren(bloecke);
  return { bloecke, fehlt: [...new Set(fehlt)], konflikte: [...new Set(konflikte)], pauseDaneben: [...new Set(pauseDaneben)] };
}

/** "Montag bis Freitag 8 bis 12 und 14 bis 18 Uhr, Samstag 9 bis 12 Uhr". Rein, damit testbar. */
export function sprechzeitenSagen(bloecke) {
  const proTag = new Map();
  for (const b of bloecke) {
    const teil = `${uhrSagen(b.von)} bis ${uhrSagen(b.bis)}`;
    proTag.set(b.tag, [...(proTag.get(b.tag) || []), teil]);
  }
  const gruppen = [];
  for (const w of WOCHENTAGE) {
    if (!proTag.has(w.key)) continue;
    const text = `${proTag.get(w.key).join(" und ")} Uhr`;
    const letzte = gruppen[gruppen.length - 1];
    const folgt = letzte && letzte.text === text && WOCHENTAGE.indexOf(letzte.bis) === WOCHENTAGE.indexOf(w) - 1;
    if (folgt) letzte.bis = w;
    else gruppen.push({ von: w, bis: w, text });
  }
  return gruppen.map((g) => {
    const tage = g.von === g.bis ? g.von.label : WOCHENTAGE.indexOf(g.bis) - WOCHENTAGE.indexOf(g.von) === 1 ? `${g.von.label} und ${g.bis.label}` : `${g.von.label} bis ${g.bis.label}`;
    return `${tage} ${g.text}`;
  }).join(", ");
}

/** Bloecke -> availabilitySlots (toJSON-Form). Rein, damit testbar. */
/** Rosa wie die erste Vorschlagsfarbe im Sprechzeiten-Dialog der Plattform (#e91e63, zu 85 % aufgehellt). */
export const SPRECHZEIT_ROSA = "#fcdde8";

/** Farbe der neuen Sprechzeiten: die bisherige des Kalenders, sonst Rosa (Wiedererkennung Kalender = Karte). */
export function sprechzeitFarbe(slots) {
  const alt = (Array.isArray(slots) ? slots : []).map((x) => s(x?.color)).find((c) => /^#[0-9a-fA-F]{6}$/.test(c) && c.toLowerCase() !== "#ffffff");
  return alt || SPRECHZEIT_ROSA;
}

export function sprechzeitenSlots(bloecke, { cid, kid, userId, buchbar, farbe = SPRECHZEIT_ROSA, jetzt = new Date() }) {
  const zaehler = {};
  const stempel = jetzt.getTime().toString(36);
  return bloecke.map((b) => {
    const w = WOCHENTAGE.find((x) => x.key === b.tag);
    const i = (zaehler[b.tag] = (zaehler[b.tag] ?? -1) + 1);
    return {
      id: `clara-${w.js}-${i}-${stempel}`,
      calendarId: kid,
      clientId: cid,
      title: "Sprechzeit",
      color: farbe,
      startDate: w.start,
      startTime: { hour: b.von.hour, minute: b.von.minute },
      endTime: { hour: b.bis.hour, minute: b.bis.minute },
      isRepeating: true,
      recurrenceIntervalWeeks: 1,
      representationId: "",
      maxPrivateSelfPayerSlots: -1,
      maxPublicInsuranceSlots: -1,
      allowedVisitMotives: buchbar.map((id) => ({ visitMotiveId: id, patientTypes: ["all"] })),
      createdAt: jetzt.toJSON(),
      createdByUserId: s(userId),
      updatedAt: jetzt.toJSON(),
      updatedByUserId: s(userId),
    };
  });
}

/**
 * Arbeitszeiten (openingHours) aus den Sprechzeiten, damit der Kalender nicht ausgegraut ist: je Tag vom ersten
 * Beginn bis zum letzten Ende, bei genau zwei Bloecken die Luecke als Pause. Rein, damit testbar.
 */
export function arbeitszeitenAus(bloecke) {
  const t = (x) => ({ hour: x.hour, minute: x.minute });
  const oh = { enabled: true };
  for (const w of WOCHENTAGE) {
    const tag = bloecke.filter((b) => b.tag === w.key);
    if (!tag.length) {
      oh[w.oh] = { hasOpen: false, hasPause: false, open: { start: { hour: 8, minute: 0 }, end: { hour: 18, minute: 0 } }, pause: { start: { hour: 12, minute: 0 }, end: { hour: 13, minute: 0 } } };
      continue;
    }
    const zwei = tag.length === 2;
    oh[w.oh] = {
      hasOpen: true,
      hasPause: zwei,
      open: { start: t(tag[0].von), end: t(tag[tag.length - 1].bis) },
      pause: zwei ? { start: t(tag[0].bis), end: t(tag[1].von) } : { start: { hour: 12, minute: 0 }, end: { hour: 13, minute: 0 } },
    };
  }
  return oh;
}

export const hhmm = (x) => `${String(x.hour).padStart(2, "0")}:${String(x.minute).padStart(2, "0")}`;

/**
 * Karte fuer die Kartenseite der Clara-App (Flipscreen): die Woche Montag bis Sonntag wie in den Einstellungen,
 * je Tag die Zeitbloecke als Balken (clara-chat.js zeichnet kind "sprechzeiten"). Rein, damit testbar.
 */
/** Bisherige woechentliche Sprechzeiten eines Kalenders als Text je Wochentag ("08:00-12:00 14:00-18:00"). */
export function bisherigeJeTag(slots) {
  const je = {};
  for (const sl of Array.isArray(slots) ? slots : []) {
    if (!sl?.isRepeating || !sl.startTime || !sl.endTime) continue;
    const d = new Date(`${s(sl.startDate)}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) continue;
    const w = WOCHENTAGE.find((x) => x.js === d.getUTCDay());
    if (!w) continue;
    (je[w.key] = je[w.key] || []).push(`${hhmm(sl.startTime)}-${hhmm(sl.endTime)}`);
  }
  return Object.fromEntries(Object.entries(je).map(([k, v]) => [k, v.sort().join(" ")]));
}

export function sprechzeitenKarte(bloecke, { kalenderName = "", vorschau = false, ersetzt = false, bisher = null, farbe = SPRECHZEIT_ROSA } = {}) {
  return {
    kind: "sprechzeiten",
    tag: vorschau ? "Einrichtung · Vorschau" : "Einrichtung · eingetragen",
    title: kalenderName ? `Sprechzeiten ${kalenderName}` : "Ihre Sprechzeiten",
    subtitle: vorschau ? `Bitte prüfen und Clara mit Ja bestätigen${ersetzt ? " (ersetzt die bisherigen)" : ""}` : "Im Kalender eingetragen, online buchbar",
    heading: "Woche",
    // Vorschau: Kanten der Tagesleiste lassen sich ziehen; der neue Stand geht als Satz an Clara zurueck.
    bearbeitbar: !!vorschau,
    farbe,
    // Vorschau: Tage, die sich gegenueber dem Kalender aendern, markiert (die Karte laeuft beim Sprechen mit).
    woche: WOCHENTAGE.map((w) => {
      const eigene = bloecke.filter((b) => b.tag === w.key).map((b) => ({ von: hhmm(b.von), bis: hhmm(b.bis) }));
      // Wie in den Pickadoc-Einstellungen (Arbeitszeiten): je Tag "Geöffnet von-bis" und "Pause von/bis".
      const offen = eigene.length ? { von: eigene[0].von, bis: eigene[eigene.length - 1].bis } : null;
      const pausen = eigene.slice(1).map((b, i) => ({ von: eigene[i].bis, bis: b.von }));
      const tag = { tag: w.label, bloecke: eigene, offen, pausen };
      if (vorschau && bisher) tag.geaendert = eigene.map((b) => `${b.von}-${b.bis}`).sort().join(" ") !== (bisher[w.key] || "");
      return tag;
    }),
    footer: vorschau ? "Noch nichts gespeichert" : "Rückgängig: „doch nicht“ zu Clara sagen",
  };
}

// Letzte Vorschau je Sprecher (nur im Speicher, 15 Minuten): welcher Tag hat sich per Stimme gerade geaendert?
// Den holt die Karte auf dem Handy nach vorne (Michael 04.12.2026: "nach Diktat kommt der Tag nach vorne").
export const letzteVorschau = new Map();
export const VORSCHAU_MS = 15 * 60 * 1000;

/** Tage (0 = Montag), deren Bloecke sich gegenueber der letzten Vorschau geaendert haben. Rein, damit testbar. */
export function geaenderteTage(vorher, bloecke) {
  if (!vorher) return [];
  const jetzt = jeTagText(bloecke);
  return WOCHENTAGE.map((w, i) => ((vorher[w.key] || "") !== (jetzt[w.key] || "") ? i : -1)).filter((i) => i >= 0);
}
export function jeTagText(bloecke) {
  const je = {};
  for (const b of bloecke) (je[b.tag] = je[b.tag] || []).push(`${hhmm(b.von)}-${hhmm(b.bis)}`);
  return Object.fromEntries(Object.entries(je).map(([k, v]) => [k, v.join(" ")]));
}
export function vorschauMerken(schluessel, bloecke) {
  const jetzt = Date.now();
  for (const [k, v] of letzteVorschau) if (jetzt - v.amMs > VORSCHAU_MS) letzteVorschau.delete(k);
  const alt = letzteVorschau.get(schluessel);
  letzteVorschau.set(schluessel, { tage: jeTagText(bloecke), amMs: jetzt });
  return alt ? alt.tage : null;
}

export async function sprechzeiten(cid, body, d, { mitUndo }) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. Sprechzeiten trage ich nur im eigenen Kalender ein; bitte das Gerät mit Ihrem Zugang koppeln." };
  const { bloecke, fehlt, konflikte, pauseDaneben } = sprechzeitenEingabe(body.zeiten, body.pausen);
  if (fehlt.length) return { ok: false, status: "rueckfrage", fehlt, sagen: `Dafür brauche ich noch ${fehlt.join(" und ")}.` };
  if (pauseDaneben.length) return { ok: false, status: "rueckfrage", pauseDaneben, sagen: `Am ${pauseDaneben.join(" und am ")} liegt die Pause außerhalb der Sprechzeit. Welche Pause meinen Sie dort?` };
  if (!bloecke.length) return { ok: false, status: "rueckfrage", sagen: "Nach den Pausen bleibt keine Sprechzeit übrig. Welche Zeiten soll ich eintragen?" };
  if (konflikte.length) return { ok: false, status: "rueckfrage", konflikte, sagen: `Am ${konflikte.join(" und am ")} überschneiden sich zwei Zeiten. Bitte sagen Sie mir die Zeiten für ${konflikte.length > 1 ? "diese Tage" : "diesen Tag"} noch einmal.` };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const [mitarbeiter, kalender] = await Promise.all([d.mitarbeiter(cid), d.kalender(cid, standort.id)]);
  const ich = mitarbeiter.find((u) => u.id === uid);
  const meine = ich ? meineKalender(kalender, ich) : [];
  if (!meine.length) return { ok: false, status: "fehler", grund: "kein_eigener_kalender", sagen: "Sie haben noch keinen eigenen Kalender. Den legt ein Praxis-Admin an, dann trage ich Ihre Sprechzeiten ein." };
  const k = meine[0];
  const buchbar = await d.buchbareBesuchsgruende(cid, standort.id);
  if (!buchbar.length) return { ok: false, status: "fehler", grund: "keine_besuchsgruende", sagen: "Die Praxis hat noch keine online buchbaren Besuchsgründe. Zuerst die Fachgruppe einspielen, dann trage ich die Sprechzeiten ein." };

  const text = sprechzeitenSagen(bloecke);
  const ersetzt = hatZeiten(k);
  const arbeitszeitenNeu = !(k.openingHours && k.openingHours.enabled === true);
  const kalenderName = s(k.name);
  const farbe = sprechzeitFarbe(k.availabilitySlots);
  if (!istJa(body.bestaetigt)) {
    // Ein oder zwei Tage per Stimme geaendert: den ersten holt die Karte gross nach vorne.
    const neu = geaenderteTage(vorschauMerken(`${cid}|${uid}`, bloecke), bloecke);
    const card = sprechzeitenKarte(bloecke, { kalenderName, vorschau: true, ersetzt, bisher: bisherigeJeTag(k.availabilitySlots), farbe });
    if (neu.length >= 1 && neu.length <= 2) { card.fokus = neu[0]; card.fokusId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }
    return {
      ok: true, status: "vorschau", bestaetigungNoetig: true, zeiten: bloecke, kalender: kalenderName,
      card,
      sagen: `Ich trage in Ihrem Kalender${kalenderName ? ` ${kalenderName}` : ""} diese Sprechzeiten ein: ${text}.${ersetzt ? " Die bisherigen Sprechzeiten ersetze ich." : ""} Patienten können dann online alle ${buchbar.length} Besuchsgründe buchen. Soll ich?`,
    };
  }
  const sicherung = await d.sicherungAnlegen(cid, {
    art: "sprechzeiten", userId: uid, locationId: standort.id, kalenderId: k.id,
    availabilitySlots: Array.isArray(k.availabilitySlots) ? k.availabilitySlots : [],
    openingHours: arbeitszeitenNeu ? (k.openingHours || null) : null, arbeitszeitenNeu,
  });
  const patch = { availabilitySlots: sprechzeitenSlots(bloecke, { cid, kid: k.id, userId: uid, buchbar, farbe }) };
  if (arbeitszeitenNeu) patch.openingHours = arbeitszeitenAus(bloecke);
  await d.kalenderAendern(cid, standort.id, k.id, patch);
  letzteVorschau.delete(`${cid}|${uid}`);
  return {
    ok: true, status: "ok", zeiten: bloecke, kalender: kalenderName,
    // schliessId: die Karte auf dem Handy schliesst eine offene Tagesansicht genau einmal.
    card: { ...sprechzeitenKarte(bloecke, { kalenderName, farbe }), schliessId: Date.now().toString(36) },
    sagen: `Erledigt. Ihre Sprechzeiten sind ${text}.`,
    ...mitUndo("einrichtung", { id: `sprechzeiten:${sicherung}`, label: "die Sprechzeiten" }),
  };
}
