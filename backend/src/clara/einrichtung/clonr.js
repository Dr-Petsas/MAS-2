// Praxis-Einrichtung mit Clara: Teil "clonr" (Aufteilung in Module 04.12.2026, Michael: "Einrichtung modular halten").
// Einstieg und Ueberblick: ../einrichtung.js
import { auswahlKarte, hauptStandort, istJa, kurz, listeSatzDe, meineKalender, s, zeitMs, zimmerSchluessel } from "./basis.js";
import { zugangFehlt } from "./melden.js";
import { PROFIL_ARTEN, profilKarte } from "./profil.js";

// ── ClonR je Behandler (04.12.2026, Michael: "Der ClonR muss eingerichtet werden") ──────────────
// Drei Schritte wie im ClonR-Studio: Foto -> Avatar, Stimmprobe -> geklonte Stimme, je Besuchsgrund ein Video.
// Das Foto nimmt Clara am Handy auf; Stimme und Videos zeigt sie vorerst nur an (Entscheidung Michael offen).

/** Mein ClonR-Stand. Rein, damit testbar. */
export function clonrMeinStand({ ich, kalender, stand }) {
  const kalIds = meineKalender(kalender, ich).map((k) => k.id);
  const neu = (a, b) => zeitMs(b.createdAt) - zeitMs(a.createdAt);
  const avatar = [...(stand?.avatare || [])].sort(neu).find((a) => (kalIds.includes(s(a.calendarId)) || s(a.userId) === s(ich.id))
    && (s(a.originalPhotoUrl) || s(a.videoUrl)) && a.status !== "error") || null;
  const stimmen = [...(stand?.stimmen || [])].sort(neu).filter((v) => s(v.userId) === s(ich.id) || s(v.createdBy) === s(ich.id));
  const stimme = stimmen.find((v) => v.status === "completed") || stimmen[0] || null;
  const gruende = stand?.besuchsgruende || [];
  const mitVideo = gruende.filter((g) => (Array.isArray(g.videoGroups) ? g.videoGroups : [])
    .some((v) => kalIds.includes(s(v?.calendarId)) && s(v?.videoGroupId) && s(v.videoGroupId) !== "external"));
  return {
    kalender: kalIds[0] || "", avatar, stimme, stimmeFertig: stimme?.status === "completed",
    videos: mitVideo.length, online: gruende.filter((g) => g.online).length,
    ohneVideo: gruende.filter((g) => g.online && !mitVideo.includes(g)),
    gruendeOnline: gruende.filter((g) => g.online),
  };
}

export function clonrKarte(m, { name = "" } = {}) {
  const punkte = [
    { punkt: "clonr_foto", titel: "Foto für den Avatar", erledigt: !!m.avatar, wert: m.avatar ? "hinterlegt" : "noch keines",
      sagen: "Nimm mein Foto für ClonR auf." },
    { punkt: "clonr_stimme", titel: "Deine Stimme", erledigt: m.stimmeFertig,
      wert: m.stimmeFertig ? "geklont" : m.stimme ? "in Arbeit" : "noch nicht aufgenommen", sagen: "Nimm meine Stimme für ClonR auf." },
    { punkt: "clonr_videos", titel: "Videos", erledigt: m.videos > 0,
      wert: m.videos ? `${m.videos} von ${m.online} Besuchsgründen` : "noch keine", sagen: "Erzeuge meine ClonR-Videos." },
  ];
  const naechster = punkte.find((p) => !p.erledigt);
  return {
    kind: "einrichtung", tag: "ClonR", title: name ? `ClonR · ${name}` : "Dein ClonR",
    gruppen: [{ titel: "In drei Schritten", punkte }],
    erledigt: punkte.filter((p) => p.erledigt).length, gesamt: punkte.length, naechster: naechster ? naechster.punkt : "",
    footer: "Punkt antippen oder Clara fragen · Feinschliff am PC im ClonR-Studio",
  };
}

export function clonrSagen(m) {
  // Foto und Stimme sind unabhaengig (Michael 04.12.2026: Stimmklon auch ohne Foto); erst die Videos brauchen beides.
  if (!m.avatar && !m.stimmeFertig) return "Dein ClonR braucht drei Dinge: ein Foto, deine Stimme und dann die Videos. Foto und Stimme gehen in beliebiger Reihenfolge. Womit wollen wir anfangen, mit dem Foto oder mit deiner Stimme?";
  if (!m.avatar) return "Deine Stimme ist da. Für die Videos fehlt noch ein Foto. Soll ich auf deinem Handy Kamera oder Galerie öffnen?";
  if (!m.stimmeFertig) return "Dein Foto ist da. Als Nächstes deine Stimme: Du liest auf dem Handy etwa 30 Sekunden einen kurzen Text vor. Soll ich die Aufnahme öffnen?";
  if (m.ohneVideo.length) return `Foto und Stimme sind fertig. ${m.ohneVideo.length} online buchbare Besuchsgründe haben noch kein Video von dir. Soll ich sie erzeugen?`;
  return `Dein ClonR ist eingerichtet: ${m.videos} von ${m.online} online buchbaren Besuchsgründen haben ein Video von dir. Vervollständigen, etwa Skripte anpassen oder Videos prüfen, geht am besten am PC im ClonR-Studio.`;
}

// Sprachen, die Qwen-TTS spricht (docgendaweb textToSpeechService.qwenLanguage); andere fielen still auf Deutsch zurueck.
export const CLONR_SPRACHEN = { de: "Deutsch", en: "Englisch", fr: "Französisch", es: "Spanisch", it: "Italienisch", pt: "Portugiesisch", ru: "Russisch", ja: "Japanisch", ko: "Koreanisch", zh: "Chinesisch" };

/** Grobe Credit-Schaetzung wie creditPolicy.getVideoCreditsPrice: je angefangene 4 Sekunden; Laenge aus dem Text (~140 Woerter/Minute). */
export function clonrCreditsSchaetzen(text, { sekunden = 0, jeVierSek = 5 } = {}) {
  const sek = sekunden > 0 ? sekunden : (s(text).split(/\s+/).filter(Boolean).length / 140) * 60;
  return sek > 0 ? Math.ceil(sek / 4) * jeVierSek : 0;
}

/** Auftraege je Besuchsgrund und Sprache, ohne die schon vorhandenen. Rein, damit testbar. */
export function clonrAuftraege({ m, skripte, videos, sprachen }) {
  const auftraege = [];
  let ohneSkript = 0;
  for (const g of m.gruendeOnline || []) {
    const sk = skripte.find((x) => x.motiv === g.id);
    if (!sk) { ohneSkript += 1; continue; }
    for (const lang of sprachen) {
      const da = videos.some((v) => v.scriptId === sk.id && s(v.language || "de") === lang && v.status !== "error")
        || (lang === "de" && !m.ohneVideo.some((x) => x.id === g.id));
      if (!da) auftraege.push({ grund: g, skript: sk, lang });
    }
  }
  return { auftraege, ohneSkript };
}

export const laufendeVideos = new Set(); // cid|uid, damit ein zweites Ja nicht doppelt erzeugt

export async function clonrVideos(cid, body, d, { ich, standort, m }) {
  if (!m.avatar) return { ok: false, status: "rueckfrage", grund: "foto_fehlt", sagen: "Für die Videos brauche ich zuerst dein Foto. Soll ich die Kamera öffnen?" };
  if (!m.stimmeFertig) return { ok: false, status: "rueckfrage", grund: "stimme_fehlt", sagen: "Für die Videos brauche ich zuerst deine Stimme. Soll ich die Aufnahme öffnen?" };
  const schluessel = `${cid}|${ich.id}`;
  if (laufendeVideos.has(schluessel)) return { ok: true, status: "ok", laeuft: true, sagen: "Deine Videos werden gerade erzeugt. Sie erscheinen nach und nach auf den Landingpages." };
  const roh = Array.isArray(body.sprachen) && body.sprachen.length ? body.sprachen : ["de"];
  const sprachen = [...new Set(roh.map((x) => s(x).toLowerCase()))];
  const falsch = sprachen.filter((x) => !CLONR_SPRACHEN[x]);
  if (falsch.length) return { ok: false, status: "rueckfrage", grund: "sprache", sprachen: Object.values(CLONR_SPRACHEN), sagen: `Videos kann ich in diesen Sprachen erzeugen: ${Object.values(CLONR_SPRACHEN).join(", ")}.` };
  const [skripte, videos, credits] = await Promise.all([
    d.clonrSkripte(cid), d.clonrVideosVon(cid, m.avatar.id), d.creditsStand ? d.creditsStand(cid).catch(() => null) : null,
  ]);
  let { auftraege, ohneSkript } = clonrAuftraege({ m, skripte, videos, sprachen });
  const gewuenscht = Array.isArray(body.gruende) ? body.gruende : [];
  if (gewuenscht.length) {
    const namen = gewuenscht.map((n) => zimmerSchluessel(n));
    const unbekannt = gewuenscht.filter((n) => !auftraege.some((a) => zimmerSchluessel(a.grund.name) === zimmerSchluessel(n))).map((n) => kurz(n, 80));
    if (unbekannt.length) return { ok: false, status: "rueckfrage", unbekannt, gruende: [...new Set(auftraege.map((a) => a.grund.name))], sagen: `Für ${unbekannt.join(" und ")} kann ich kein neues Video erzeugen: entweder gibt es schon eines, der Besuchsgrund ist nicht online buchbar oder es fehlt das Sprechskript.` };
    auftraege = auftraege.filter((a) => namen.includes(zimmerSchluessel(a.grund.name)));
  }
  if (!auftraege.length) return { ok: true, status: "ok", sagen: ohneSkript ? "Für die fehlenden Besuchsgründe gibt es noch kein Sprechskript. Das legst du im ClonR-Studio am PC an." : clonrSagen(m) };
  const jeVier = credits?.jeVierSek || 5;
  const summe = auftraege.reduce((n, a) => n + clonrCreditsSchaetzen(a.skript.text, { sekunden: a.lang === "de" ? a.skript.sekunden : 0, jeVierSek: jeVier }), 0);
  const gruende = [...new Map(auftraege.map((a) => [a.grund.id, a.grund])).values()];
  const sprachText = listeSatzDe(sprachen.map((x) => CLONR_SPRACHEN[x]));
  let creditText = `Das kostet etwa ${summe} Credits.`;
  if (credits) {
    const da = Number(credits.uebrig ?? credits.freiUebrig) || 0;
    const ueber = Math.max(0, summe - da);
    creditText += ` Ihr habt noch ${da} Credits${ueber ? `; etwa ${ueber} Credits, also rund ${String((ueber * credits.euroJeCredit).toFixed(2)).replace(".", ",")} Euro, kämen auf die Monatsrechnung` : ""}.`;
  }
  const ja = istJa(body.bestaetigt);
  const karte = auswahlKarte({
    tag: ja ? "ClonR" : "ClonR · Vorschau", title: "Videos erzeugen",
    heading: `${auftraege.length} ${auftraege.length === 1 ? "Video" : "Videos"} · ${sprachText} · etwa ${summe} Credits`,
    mehrfach: true, satz: "Erzeuge ClonR-Videos für: {liste}.",
    optionen: gruende.map((g) => ({ text: g.name, gewaehlt: true })),
    footer: ja ? "Feinschliff am PC im ClonR-Studio" : "Clara mit Ja bestätigen · am PC im ClonR-Studio komfortabler",
  });
  if (!ja) {
    return {
      ok: true, status: "vorschau", bestaetigungNoetig: true, gruende: gruende.map((g) => g.name), sprachen, videos: auftraege.length, credits: summe, card: karte,
      sagen: `Ich erzeuge ${auftraege.length === 1 ? "ein Video" : `${auftraege.length} Videos`} mit deinem Gesicht und deiner Stimme, ${gruende.length === 1 ? `für ${gruende[0].name}` : `für ${gruende.length} Besuchsgründe`} auf ${sprachText}. ${creditText}${ohneSkript ? ` Für ${ohneSkript} weitere fehlt noch das Sprechskript.` : ""} Am PC im ClonR-Studio geht das komfortabler, hier geht es aber auch. Soll ich?`,
    };
  }
  laufendeVideos.add(schluessel);
  (async () => {
    for (const a of auftraege) {
      try {
        if (a.lang !== "de" && !a.skript.sprachen?.includes(a.lang)) {
          const text = await d.clonrUebersetzen(a.skript.text, a.lang);
          if (!s(text)) throw new Error(`Übersetzung nach ${a.lang} leer`);
          await d.clonrSkriptSprache(cid, a.skript.id, a.lang, s(text));
          a.skript.sprachen = [...(a.skript.sprachen || []), a.lang];
        }
        await d.clonrVideoStarten({
          clientId: cid, avatarId: m.avatar.id, voiceId: m.stimme.id, scriptId: a.skript.id, targetLanguage: a.lang, userId: ich.id,
          visitMotiveId: a.grund.id, locationId: standort.id, calendarId: m.kalender,
        });
      } catch (e) { console.warn(`[einrichtung] ClonR-Video ${a.grund.id}/${a.lang} fehlgeschlagen: ${e?.message || e}`); }
    }
  })().finally(() => laufendeVideos.delete(schluessel));
  return {
    ok: true, status: "ok", gestartet: auftraege.length, gruende: gruende.map((g) => g.name), sprachen, card: karte,
    sagen: `Gestartet. ${auftraege.length === 1 ? "Das Video erscheint" : `Die ${auftraege.length} Videos erscheinen`} nach und nach auf den Landingpages; das dauert einige Minuten. Vervollständigen, etwa Skripte anpassen oder Videos prüfen, geht am besten am PC im ClonR-Studio.`,
  };
}

export async function clonrMein(cid, body, d) {
  const uid = s(body.userId);
  if (!uid) return { ok: false, status: "fehler", grund: "sprecher_unbekannt", sagen: "Ich weiß nicht, wer gerade spricht. ClonR richte ich nur für den eigenen Zugang ein; bitte das Gerät mit deinem Zugang koppeln." };
  const standort = await hauptStandort(cid, d);
  if (!standort) return { ok: false, status: "fehler", grund: "kein_standort", sagen: "Ich finde für diese Praxis noch keinen Standort." };
  const [mitarbeiter, kalender, stand] = await Promise.all([d.mitarbeiter(cid), d.kalender(cid, standort.id), d.clonrStand(cid, standort.id)]);
  const ich = mitarbeiter.find((u) => u.id === uid);
  if (!ich) return zugangFehlt(cid, uid, d);
  const m = clonrMeinStand({ ich, kalender, stand });
  if (body.aktion === "clonr_videos") return clonrVideos(cid, body, d, { ich, standort, m });
  if (body.aktion === "clonr_stimme") {
    return {
      ok: true, status: "ok", art: "clonr_stimme", vorhanden: m.stimmeFertig, card: profilKarte("clonr_stimme", { vorhanden: m.stimmeFertig }),
      sagen: `${PROFIL_ARTEN.clonr_stimme.sagen}${m.stimmeFertig ? " Die bisherige Stimme ersetze ich beim Speichern." : ""}`,
    };
  }
  if (body.aktion === "clonr_foto") {
    if (!m.kalender) return { ok: false, status: "fehler", grund: "kein_eigener_kalender", sagen: "Für ClonR brauchst du einen eigenen Kalender. Den legt ein Praxis-Admin an." };
    return {
      ok: true, status: "ok", art: "clonr_foto", vorhanden: !!m.avatar, card: profilKarte("clonr_foto", { vorhanden: !!m.avatar }),
      sagen: `${PROFIL_ARTEN.clonr_foto.sagen}${m.avatar ? " Das bisherige Foto ersetze ich beim Speichern." : ""}`,
    };
  }
  return { ok: true, status: "ok", clonr: { foto: !!m.avatar, stimme: m.stimmeFertig, videos: m.videos }, card: clonrKarte(m, { name: s(ich.lastName) }), sagen: clonrSagen(m) };
}
