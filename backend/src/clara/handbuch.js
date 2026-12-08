// Handbuch nachschlagen und am richtigen PC zeigen (Michael 07.12.2026: "Clara muss mich ueberall durch die Software
// fuehren koennen ... als Wissensdatenbank ... ohne den Prompt 10 GB werden zu lassen"; "Wenn Clara den falschen PC
// bedient ist das Kacke").
//
// Wissen: der Index des Handbuchs help.pickadoc.de (help/handbuch-index.json, erzeugt von
// help/scripts/handbuch-index.mjs im Repo pickadoc-platform). Je Frage gehen nur die ein bis zwei passenden
// Abschnitte ins Gespraech, nie das ganze Handbuch. Kein Sprachmodell hier: die Suche ist eine einfache
// Wortsuche (BM25), damit sie schnell ist und nichts erfindet.
//
// Zeigen am PC: Clara legt einen Fuehrungswunsch fuer den SPRECHER an (clients/{id}/mas_fuehrung). Nur Browser,
// in denen genau dieser Nutzer angemeldet ist, zeigen die Karte "Hier zeigen / Nicht hier"; der erste Klick
// gewinnt (Firestore-Regel: nur offen -> angenommen, nur der eigene Nutzer). Ist der Sprecher unbekannt, geht
// nichts an einen PC: die Schritte stehen dann nur auf dem Handy.

const s = (x) => (x == null ? "" : String(x).trim());

// ── Index laden ───────────────────────────────────────────────────────────────────────────────────────
const INDEX_URL = s(process.env.HANDBUCH_INDEX_URL) || "https://help.pickadoc.de/handbuch-index.json";
const INDEX_DATEI = s(process.env.HANDBUCH_INDEX_DATEI) || "F:/pickadoc-live-base-main/help/handbuch-index.json";
const CACHE_MS = 30 * 60 * 1000;
// Schalter fuer den Teil, der die neue Hilfe (help.pickadoc.de) und die Karte in der App braucht: Links aufs
// Handbuch und "am PC zeigen". Solange beides nicht veroeffentlicht ist (HANDBUCH_HILFE_LIVE != 1), erklaert Clara
// nur und legt die Schritte aufs Handy; sie bietet keinen PC an und verlinkt keine Seiten, die es noch nicht gibt.
export function hilfeLive() { return s(process.env.HANDBUCH_HILFE_LIVE) === "1"; }
// PIN je Fenster (Michael 07.12.2026): „Zeig es auf 4711“. Erst mit HANDBUCH_PIN_LIVE=1 (App mit PIN muss live sein).
export function pinLive() { return hilfeLive() && s(process.env.HANDBUCH_PIN_LIVE) === "1"; }
/** PIN aus Gesprochenem: „47 11“, „vier sieben eins eins“ -> "4711". Nur genau vier Ziffern, sonst "". */
export function pinLesen(x) {
  const Z = { null: 0, eins: 1, ein: 1, zwei: 2, zwo: 2, drei: 3, vier: 4, fuenf: 5, "fünf": 5, sechs: 6, sieben: 7, acht: 8, neun: 9 };
  const t = s(x).toLowerCase().split(/[^0-9a-zäöüß]+/).map((w) => (w in Z ? String(Z[w]) : w)).join("");
  const d = t.replace(/[^0-9]/g, "");
  return /^[1-9][0-9]{3}$/.test(d) ? d : "";
}
let _index = null;
let _geladen = 0;

/** Index ersetzen (Tests). */
export function indexSetzen(idx) { _index = idx ? vorbereiten(idx) : null; _geladen = idx ? Date.now() : 0; }

export async function indexLaden({ jetzt = Date.now() } = {}) {
  if (_index && jetzt - _geladen < CACHE_MS) return _index;
  let roh = null;
  // Zuerst die Datei auf diesem Rechner (der Stand, an dem gearbeitet wird), sonst die veroeffentlichte Hilfe.
  try {
    const { readFile } = await import("node:fs/promises");
    roh = JSON.parse(await readFile(INDEX_DATEI, "utf8"));
  } catch { roh = null; }
  if (!roh) {
    try {
      const r = await fetch(INDEX_URL, { signal: AbortSignal.timeout(8000) });
      if (r.ok) roh = await r.json();
    } catch { roh = null; }
  }
  if (roh && Array.isArray(roh.abschnitte)) { _index = vorbereiten(roh); _geladen = jetzt; }
  return _index; // bei Fehler der alte Stand (oder null)
}

// ── Suche ─────────────────────────────────────────────────────────────────────────────────────────────
const STOP = new Set(("der die das den dem des ein eine einen einem einer und oder aber wie wo was wer wann warum " +
  "ich du er sie es wir ihr mir mich dir dich mein meine dein deine ist sind bin bist hat habe hast haben " +
  "kann kannst koennen muss musst soll sollst will willst mach machen zeig zeige zeigen mal bitte doch noch " +
  "auf in im an am zu zum zur mit von vom fuer ueber unter bei nach aus ab bis um so da dann denn nicht kein " +
  "keine man sich gibt geht gehts geht's ja nein hier dort dass wenn ob clara pickadoc software app").split(" "));

export function norm(t) {
  return s(t).toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function stamm(w) {
  if (w.length <= 4) return w;
  return w.replace(/(ungen|ung|en|er|es|e|n|s)$/, "");
}
// Wenige Umschreibungen, die im Handbuch anders heissen (Frage -> Wort im Handbuch).
const AUCH = { kost: "preis", teuer: "preis", kostet: "preis", preise: "preis", grau: "ausgegraut", geht: "" };
export function woerter(t) {
  const aus = [];
  for (const w of norm(t).split(" ")) {
    if (!w || STOP.has(w)) continue;
    const st = stamm(w);
    if (st.length > 1) aus.push(st);
    const auch = AUCH[w] ?? AUCH[st];
    if (auch) aus.push(stamm(auch));
  }
  return aus;
}

function vorbereiten(roh) {
  const docs = [];
  for (const a of roh.abschnitte || []) {
    docs.push({ art: "abschnitt", a, felder: [[woerter(a.titel), 3], [woerter(a.artikel), 1.5], [woerter(a.text), 1]] });
  }
  for (const f of roh.fuehrungen || []) {
    const schritte = (f.schritte || []).map((x) => `${x.titel} ${x.text}`).join(" ");
    docs.push({ art: "fuehrung", f, felder: [[woerter(f.titel), 3], [woerter((f.stichworte || []).join(" ")), 2], [woerter(`${f.wo} ${schritte}`), 1]] });
  }
  const df = new Map();
  let laenge = 0;
  for (const d of docs) {
    const tf = new Map();
    let n = 0;
    for (const [ws, gewicht] of d.felder) for (const w of ws) { tf.set(w, (tf.get(w) || 0) + gewicht); n += 1; }
    d.tf = tf; d.n = n; laenge += n;
    for (const w of tf.keys()) df.set(w, (df.get(w) || 0) + 1);
  }
  return { roh, docs, df, avg: docs.length ? laenge / docs.length : 1 };
}

const KOLLEGINNEN = ["clara", "bianca", "lisa", "nadine", "sophie", "vera", "diana", "lena", "marie", "julia"];

/** Liefert die besten Treffer: [{ art, a|f, punkte }]. */
export function suchen(idx, frage, { bereich = "" } = {}) {
  if (!idx) return [];
  const q = [...new Set(woerter(frage))];
  if (!q.length) return [];
  const N = idx.docs.length;
  const k1 = 1.4, b = 0.75;
  const genannt = s(bereich).toLowerCase() || KOLLEGINNEN.find((k) => norm(frage).split(" ").includes(k)) || "";
  const treffer = [];
  for (const d of idx.docs) {
    let p = 0;
    for (const w of q) {
      const f = d.tf.get(w);
      if (!f) continue;
      const idf = Math.log(1 + (N - idx.df.get(w) + 0.5) / (idx.df.get(w) + 0.5));
      p += idf * (f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.n) / idx.avg));
    }
    if (p <= 0) continue;
    if (genannt && d.art === "abschnitt" && d.a.bereich === genannt) p *= 1.5;
    if (d.art === "abschnitt" && d.a.stand === "ungeprueft") p *= 0.8;
    treffer.push({ ...d, punkte: p });
  }
  return treffer.sort((x, y) => y.punkte - x.punkte);
}

// Unter dieser Punktzahl gilt ein Treffer als zufaellig (ein einzelnes haeufiges Wort).
const MIN_PUNKTE = 3;

/**
 * Antwort fuer Clara. frage = was der Nutzer wissen will.
 * Liefert { ok, status, sagen, context?, card?, fuehrung? }.
 */
export function nachschlagen(idx, frage, { bereich = "", live = hilfeLive() } = {}) {
  if (!idx) return { ok: false, status: "fehler", sagen: "Das Handbuch kann ich gerade nicht öffnen. Versuch es gleich noch einmal." };
  const alle = suchen(idx, frage, { bereich });
  const abschn = alle.filter((t) => t.art === "abschnitt");
  const fuehr = alle.filter((t) => t.art === "fuehrung");
  const erster = abschn[0];
  if (!erster || erster.punkte < MIN_PUNKTE) {
    return {
      ok: true, status: "nichts",
      sagen: "Dazu habe ich im Handbuch nichts gefunden.",
      context: "Im Handbuch steht dazu nichts. Sag das ehrlich in einem Satz und biete an, die Frage an das Pickadoc-Team weiterzugeben oder den Hilfe-Knopf unten rechts in der App zu nutzen. Erfinde keine Bedienschritte.",
    };
  }
  const gewaehlt = [erster, ...abschn.slice(1, 2).filter((t) => t.punkte >= erster.punkte * 0.7 && t.a.artikel !== erster.a.artikel)];
  // Passende Fuehrung: die am Abschnitt hinterlegte, sonst der beste Fuehrungstreffer mit genug Punkten.
  const amAbschnitt = (erster.a.fuehrung || [])[0];
  const fTreffer = (amAbschnitt && idx.roh.fuehrungen.find((f) => f.id === amAbschnitt))
    || (fuehr[0] && fuehr[0].punkte >= Math.max(MIN_PUNKTE, erster.punkte * 0.6) ? fuehr[0].f : null);
  const kontext = [
    "Aus dem Pickadoc-Handbuch (nur dieses Wissen verwenden, nichts dazuerfinden; kurz, in du, in eigenen Worten, " +
      "Knopfnamen woertlich; ist etwas als ungeprueft markiert, sag dazu, dass es noch nicht geprueft ist):",
    ...gewaehlt.map((t) => `### ${t.a.artikel} › ${t.a.titel}${t.a.stand === "ungeprueft" ? " (ungeprueft)" : ""}\n${t.a.text.slice(0, 1800)}`),
    fTreffer && live ? `Es gibt dazu eine Fuehrung am Bildschirm: "${fTreffer.titel}" (id ${fTreffer.id}). Biete an: "Soll ich es dir am PC zeigen?" Sagt er ja, rufe handbuch_nachschlagen mit aktion zeigen und fuehrung ${fTreffer.id}.${pinLive() ? " Nennt er dabei einen Bildschirm mit vier Ziffern (Support-PIN, steht unten im Menü oben rechts, z. B. \"auf 4711\"), gib sie als pin mit; sonst ohne pin." : ""}` : "",
    fTreffer && !live ? "Die Schritte stehen auf dem Handy. Biete NICHT an, es am PC zu zeigen." : "",
  ].filter(Boolean).join("\n\n");
  if (!live) {
    return {
      ok: true, status: "ok",
      sagen: `Im Handbuch steht dazu „${erster.a.titel}“.`,
      context: kontext.slice(0, 5500),
      card: fTreffer ? ohneLinks(schritteKarte(fTreffer)) : { kind: "handbuch", tag: "Handbuch", title: erster.a.titel, subtitle: erster.a.artikel, items: [] },
    };
  }
  return {
    ok: true, status: "ok",
    sagen: `Im Handbuch steht dazu „${erster.a.titel}“.`,
    context: kontext.slice(0, 5500),
    card: {
      kind: "handbuch", tag: "Handbuch", title: erster.a.titel, subtitle: erster.a.artikel,
      items: [
        ...gewaehlt.map((t, i) => ({ text: i ? `Auch: ${t.a.titel}` : "Im Handbuch lesen", level: i ? "info" : "ok", href: t.a.url })),
        ...(fTreffer ? [{ text: `Führung: ${fTreffer.titel}`, level: "info", href: fTreffer.url }] : []),
      ],
    },
    ...(fTreffer ? { fuehrung: { id: fTreffer.id, titel: fTreffer.titel } } : {}),
  };
}

// ── Am PC zeigen ──────────────────────────────────────────────────────────────────────────────────────
export const FUEHRUNG_GUELTIG_MS = 2 * 60 * 1000;

/** Schritte als Handy-Karte (zum Mitlesen, wenn kein PC uebernimmt). */
export function schritteKarte(f) {
  return {
    kind: "handbuch", tag: "So geht's", title: f.titel, subtitle: f.wo || "Schritt für Schritt",
    items: [
      ...(f.schritte || []).slice(0, 10).map((x, i) => ({ text: `${i + 1}. ${x.titel}: ${x.text}`, level: "info" })),
      { text: "Im Handbuch lesen", level: "ok", href: f.url },
    ],
  };
}

/**
 * Fuehrungswunsch fuer den Sprecher anlegen. deps.anlegen(clientId, doc) schreibt (Firestore; in Tests Attrappe).
 * userId = Plattform-Nutzer des Sprechers am gekoppelten Geraet. Ohne userId geht nichts an einen PC.
 */
const ohneLinks = (k) => ({ ...k, items: k.items.filter((x) => !x.href) });

export async function zeigen(idx, { clientId, userId, sprecherName = "", fuehrungId, pin = "" }, deps, jetzt = Date.now(), live = hilfeLive(), mitPin = pinLive()) {
  const f = idx?.roh?.fuehrungen?.find((x) => x.id === s(fuehrungId));
  if (!f) return { ok: false, status: "fehler", sagen: "Diese Führung kenne ich nicht. Sag mir noch einmal, was ich dir zeigen soll." };
  if (!live) return { ok: true, status: "nur_handy", card: ohneLinks(schritteKarte(f)), sagen: `Am PC kann ich es dir noch nicht zeigen. Die Schritte für „${f.titel}“ stehen hier auf dem Handy.` };
  const karte = schritteKarte(f);
  // Mit PIN: genau dieses Fenster der Praxis, egal wer dort angemeldet ist. Clara nennt den Bildschirm, damit ein
  // Verhörer sofort auffällt. Gestartet wird erst mit dem Klick „Hier zeigen“ dort.
  const p = mitPin ? pinLesen(pin) : "";
  if (s(pin) && mitPin) {
    if (!p) return { ok: true, status: "pin_unklar", card: karte, sagen: "Die PIN habe ich nicht verstanden. Sag mir die vier Ziffern noch einmal, sie stehen als Support-PIN unten im Menü oben rechts." };
    let g = null;
    try { g = await deps.geraetZuPin(s(clientId), p); } catch { g = null; }
    if (!g?.id) return { ok: true, status: "pin_unbekannt", card: karte, sagen: `Einen Bildschirm mit der PIN ${p.split("").join(" ")} gibt es in deiner Praxis nicht. Schau bitte unten im Menü oben rechts unter „Support-PIN“ nach.` };
    const doc = {
      userId: s(userId), geraetId: g.id, pin: p, fuehrungId: f.id, titel: f.titel, status: "offen", von: "clara",
      sprecher: s(sprecherName).slice(0, 80), erstelltMs: jetzt, gueltigBisMs: jetzt + FUEHRUNG_GUELTIG_MS,
    };
    const wo = g.name ? `am Bildschirm „${s(g.name)}“ (${p})` : `am Bildschirm ${p}`;
    try {
      const id = await deps.anlegen(s(clientId), doc);
      return { ok: true, status: "ok", card: karte, wunschId: id,
        sagen: `Ich zeige es ${wo}. Dort erscheint jetzt „Hier zeigen“, ein Klick startet „${f.titel}“.` };
    } catch {
      return { ok: true, status: "nur_handy", card: karte, sagen: `Den Bildschirm erreiche ich gerade nicht. Die Schritte für „${f.titel}“ stehen hier auf dem Handy.` };
    }
  }
  if (!s(userId)) {
    return {
      ok: true, status: "nur_handy", card: karte,
      sagen: `Ich weiß nicht sicher, an welchem PC du sitzt, deshalb steuere ich keinen. Die Schritte für „${f.titel}“ stehen hier auf dem Handy.`,
    };
  }
  const doc = {
    userId: s(userId), fuehrungId: f.id, titel: f.titel, status: "offen", von: "clara",
    sprecher: s(sprecherName).slice(0, 80), erstelltMs: jetzt, gueltigBisMs: jetzt + FUEHRUNG_GUELTIG_MS,
  };
  try {
    const id = await deps.anlegen(s(clientId), doc);
    return {
      ok: true, status: "ok", card: karte, wunschId: id,
      sagen: `Auf dem PC, an dem du angemeldet bist, erscheint jetzt „Hier zeigen“. Tipp dort drauf, dann zeige ich dir „${f.titel}“. Die Schritte stehen auch hier auf dem Handy.`,
    };
  } catch {
    return { ok: true, status: "nur_handy", card: karte, sagen: `Den PC erreiche ich gerade nicht. Die Schritte für „${f.titel}“ stehen hier auf dem Handy.` };
  }
}
