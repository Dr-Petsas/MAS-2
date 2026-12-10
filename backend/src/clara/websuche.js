// Schnelle Websuche fuer Clara, kostenfrei (Michael 04.12.2026: "Machen wir nur schnelle Suche bitte rein",
// "Kriegen wir das kostenfrei hin", Beispiele: Adresse, Telefonnummer, "wo ist der naechste McDonald's";
// "der naechste" ab dem Standort des Handys, nicht der Praxis).
//
// Ohne Schluessel und ohne eigenen Server:
// - Orte, Adressen, Telefonnummern, Oeffnungszeiten: OpenStreetMap Nominatim (Nutzungsregeln: hoechstens eine
//   Anfrage je Sekunde, erkennbarer User-Agent, Ergebnisse zwischenspeichern;
//   https://operations.osmfoundation.org/policies/nominatim/).
// - Wissensfragen: Wikipedia (de), Suche + Kurzfassung der Seite.
// Nach aussen geht nur die Suchfrage, nie Patientendaten. Ob Ort oder Wissen, entscheidet das Sprachmodell (Feld art).
//
// Brave Search davor (Michael 08.12.2026: "ich will gpt level", "jedenfalls ohne kosten", "wenn das frei kontigent
// aufgebraucht ist im monat gibt es nur noch unsere bisherige suche"): mit BRAVE_SEARCH_API_KEY fragt die Suche zuerst
// Brave (Wissen: Textstellen aus mehreren Webseiten, die Clara selbst zusammenfasst; Orte: Ortssuche mit Telefon und
// Oeffnungszeiten). MAS zaehlt die Anfragen je Monat selbst und hoert unter dem Freikontingent auf
// (BRAVE_MONATS_GRENZE, Vorgabe 950 von rund 1.000). Danach, ohne Schluessel und bei jedem Fehler von Brave gilt die
// bisherige Suche unten. Rueckweg: BRAVE_SEARCH_API_KEY leeren.
import fs from "node:fs";

const UA = "Pickadoc-Clara/1.0 (+https://pickadoc.de)";
const s = (x) => (x == null ? "" : String(x).trim());

// ── Standort des Handys (nur im Speicher, 30 Minuten gueltig) ─────────────────────────────────────────────
const STANDORTE = new Map();
const STANDORT_MS = 30 * 60 * 1000;
export function standortMerken(clientId, { lat, lon, genau } = {}, jetzt = Date.now()) {
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return false;
  STANDORTE.set(String(clientId), { lat: la, lon: lo, genau: Number(genau) || null, zeit: jetzt });
  return true;
}
export function standortLesen(clientId, jetzt = Date.now()) {
  const x = STANDORTE.get(String(clientId));
  return x && jetzt - x.zeit < STANDORT_MS ? x : null;
}

// ── Hilfen ────────────────────────────────────────────────────────────────────────────────────────────
export function entfernungKm(a, b) {
  const r = (g) => (g * Math.PI) / 180;
  const d = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(d));
}
const kmSagen = (km) => (km < 1 ? `${Math.max(50, Math.round(km * 20) * 50)} Meter` : `${km.toFixed(1).replace(".", ",")} Kilometer`);

export function adresseSagen(a = {}) {
  const strasse = [a.road || a.pedestrian || a.footway, a.house_number].filter(Boolean).join(" ");
  const ort = [a.postcode, a.city || a.town || a.village || a.suburb].filter(Boolean).join(" ");
  return [strasse, ort].filter(Boolean).join(", ");
}

// Oeffnungszeiten aus OSM ("Mo-Th 08:00-01:00; Su off") sprechbar machen; Unbekanntes bleibt wie es ist.
const TAGE = { Mo: "Montag", Tu: "Dienstag", We: "Mittwoch", Th: "Donnerstag", Fr: "Freitag", Sa: "Samstag", Su: "Sonntag", PH: "Feiertag" };
export function zeitenSagen(oh) {
  const x = s(oh);
  if (!x) return "";
  if (x === "24/7") return "rund um die Uhr";
  const uhrzeit = (h, m) => (m === "00" ? `${Number(h)}` : `${Number(h)}:${m}`);
  return x.split(/\s*;\s*/).map((teil) => teil
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (t) => TAGE[t])
    .replace(/(\p{L})-(\p{L})/gu, "$1 bis $2")
    .replace(/(\d{2}):(\d{2})-(\d{2}):(\d{2})/g, (_, a, b, c, d) => `${uhrzeit(a, b)} bis ${uhrzeit(c, d)} Uhr`)
    .replace(/\boff\b/g, "geschlossen")
    .replace(/,\s*/g, ", ")).join("; ");
}

// Nominatim: hoechstens eine Anfrage je Sekunde, kleiner Zwischenspeicher.
let letzte = 0;
const CACHE = new Map();
async function holen(url, fetcher) {
  if (CACHE.has(url)) return CACHE.get(url);
  if (url.includes("nominatim")) {
    const warten = letzte + 1100 - Date.now();
    if (warten > 0) await new Promise((r) => setTimeout(r, warten));
    letzte = Date.now();
  }
  const antwort = await fetcher(url, { headers: { "User-Agent": UA, "Accept-Language": "de" }, signal: AbortSignal.timeout(6000) });
  if (!antwort.ok) throw new Error(`HTTP ${antwort.status}`);
  const j = await antwort.json();
  if (CACHE.size > 200) CACHE.clear();
  CACHE.set(url, j);
  return j;
}

// Photon (komoot, OpenStreetMap-Daten, kostenfrei, fehlertolerant: "McDonalds" findet "McDonald's", Standort-Bias).
// Live 05.12.2026 00:30: Nominatim fand "McDonalds" ohne Apostroph gar nicht. Photon findet, Nominatim /lookup liefert
// danach Telefon, Webseite und Oeffnungszeiten (extratags) der besten Treffer in einer Anfrage.
const KEIN_ORT = new Set(["highway", "boundary", "place", "landuse", "natural", "waterway", "railway"]);
function ausPhoton(f) {
  const x = f.properties || {};
  const [lon, lat] = f.geometry?.coordinates || [];
  return {
    name: x.name, osm_type: { N: "node", W: "way", R: "relation" }[x.osm_type] || x.osm_type, osm_id: x.osm_id, osm_kurz: `${x.osm_type}${x.osm_id}`,
    lat, lon, poi: !KEIN_ORT.has(x.osm_key),
    address: { road: x.street, house_number: x.housenumber, postcode: x.postcode, city: x.city || x.town || x.village, suburb: x.district },
    display_name: [x.name, x.street, x.city].filter(Boolean).join(", "),
  };
}

// ── Brave Search: Zaehler je Monat, Sperre nach Ablehnung ─────────────────────────────────────────────────
const BRAVE = "https://api.search.brave.com/res/v1";
const ZAEHLER_DATEI = new URL("../../data/brave-zaehler.json", import.meta.url);
let zaehlerStand = null;
const dateiZaehler = {
  lesen(monat) {
    if (!zaehlerStand) { try { zaehlerStand = JSON.parse(fs.readFileSync(ZAEHLER_DATEI, "utf8")); } catch { zaehlerStand = {}; } }
    return zaehlerStand.monat === monat ? Number(zaehlerStand.n) || 0 : 0;
  },
  hoch(monat) {
    zaehlerStand = { monat, n: this.lesen(monat) + 1 };
    try { fs.mkdirSync(new URL("./", ZAEHLER_DATEI), { recursive: true }); fs.writeFileSync(ZAEHLER_DATEI, JSON.stringify(zaehlerStand)); } catch { /* zaehlt im Speicher weiter */ }
  },
};
let braveZuBis = 0;
export const braveSperreLoesen = () => { braveZuBis = 0; antwortZuBis = 0; };
export function braveStand(jetzt = Date.now()) {
  const monat = new Date(jetzt).toISOString().slice(0, 7);
  return { monat, anfragen: dateiZaehler.lesen(monat), grenze: Number(process.env.BRAVE_MONATS_GRENZE || 950), gesperrt: jetzt < braveZuBis };
}

// Eine Anfrage an Brave. null heisst: nicht gefragt oder nicht bekommen, dann sucht der Aufrufer wie bisher.
async function braveHolen(pfad, params, { fetcher, jetzt, brave = {} }) {
  const key = s(brave.key ?? process.env.BRAVE_SEARCH_API_KEY);
  if (!key || jetzt < braveZuBis) return null;
  const url = `${BRAVE}${pfad}?${new URLSearchParams(params)}`;
  if (CACHE.has(url)) return CACHE.get(url);
  const zaehler = brave.zaehler || dateiZaehler;
  const monat = new Date(jetzt).toISOString().slice(0, 7);
  if (zaehler.lesen(monat) >= Number(brave.grenze ?? process.env.BRAVE_MONATS_GRENZE ?? 950)) return null;
  zaehler.hoch(monat); // vor der Anfrage: lieber eine zu viel gezaehlt als eine bezahlt
  try {
    const antwort = await fetcher(url, { headers: { "X-Subscription-Token": key, Accept: "application/json" }, signal: AbortSignal.timeout(4000) });
    if (!antwort.ok) {
      // Schluessel falsch, Guthaben leer oder zu viele Anfragen: eine Stunde nur die bisherige Suche.
      if ([401, 402, 403, 429].includes(antwort.status)) braveZuBis = jetzt + 60 * 60 * 1000;
      return null;
    }
    const j = await antwort.json();
    if (CACHE.size > 200) CACHE.clear();
    CACHE.set(url, j);
    return j;
  } catch { return null; }
}

const hostVon = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const ohneAuszeichnung = (t) => s(t).replace(/\*\*|__|`/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

async function braveWissen(q, opt) {
  const j = await braveHolen("/llm/context", { q, country: "DE", search_lang: "de", maximum_number_of_tokens: "4096", context_threshold_mode: "balanced" }, opt);
  const liste = (j?.grounding?.generic || []).filter((x) => x?.url && Array.isArray(x.snippets) && x.snippets.length).slice(0, 5);
  if (!liste.length) return null;
  let context = "";
  for (const x of liste) {
    const block = `Quelle ${hostVon(x.url)}: ${ohneAuszeichnung(x.title)}\n${x.snippets.map(ohneAuszeichnung).join("\n").slice(0, 1400)}`;
    if (context.length + block.length > 5600) break;
    context += (context ? "\n\n" : "") + block;
  }
  // Notsatz, falls das Sprachmodell nicht selbst formuliert: die ersten zwei Saetze der ersten Textstelle (keine Tabelle).
  let sagen = "Dazu habe ich im Internet etwas gefunden. Die Quellen stehen auf dem Handy.";
  for (const x of liste) {
    const prosa = x.snippets.map((t) => ohneAuszeichnung(t).replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim()).find((t) => t.length > 40 && !/^[|{[]/.test(t));
    if (!prosa) continue;
    sagen = `Laut ${hostVon(x.url)}: ${prosa.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/).slice(0, 2).join(" ").slice(0, 400)}`;
    break;
  }
  return {
    ok: true, status: "ok", sagen, context: context || undefined, formulieren: true,
    card: { kind: "websuche", tag: "Websuche", title: q, subtitle: "Quelle: Internet (Brave Search)",
      items: liste.slice(0, 3).map((x) => ({ text: `${ohneAuszeichnung(x.title)} (${hostVon(x.url)})`, level: "info", href: x.url })) },
  };
}

// Brave Answers (Michael 10.12.2026): fertige Antwort mit Quellen fuer Faktenfragen (Ergebnis, Tabelle, Gegner), damit
// die Kolleginnen im Pruefgespraech keine Suchauszuege verwechseln. Eigener Zaehler (teurer als die Suche); fehlt
// Answers im Tarif, eine Stunde gar nicht fragen, dann die bisherige Suche.
const ANTWORT_ZAEHLER_DATEI = new URL("../../data/brave-antworten-zaehler.json", import.meta.url);
let antwortZaehlerStand = null;
const antwortZaehler = {
  lesen(monat) {
    if (!antwortZaehlerStand) { try { antwortZaehlerStand = JSON.parse(fs.readFileSync(ANTWORT_ZAEHLER_DATEI, "utf8")); } catch { antwortZaehlerStand = {}; } }
    return antwortZaehlerStand.monat === monat ? Number(antwortZaehlerStand.n) || 0 : 0;
  },
  hoch(monat) {
    antwortZaehlerStand = { monat, n: this.lesen(monat) + 1 };
    try { fs.mkdirSync(new URL("./", ANTWORT_ZAEHLER_DATEI), { recursive: true }); fs.writeFileSync(ANTWORT_ZAEHLER_DATEI, JSON.stringify(antwortZaehlerStand)); } catch { /* im Speicher */ }
  },
};
let antwortZuBis = 0;

async function braveAntwort(q, { fetcher, jetzt, brave = {} }) {
  const key = s(brave.key ?? process.env.BRAVE_SEARCH_API_KEY);
  if (!key || jetzt < antwortZuBis) return null;
  const zaehler = brave.antwortZaehler || antwortZaehler;
  const monat = new Date(jetzt).toISOString().slice(0, 7);
  if (zaehler.lesen(monat) >= Number(brave.antwortGrenze ?? process.env.BRAVE_ANTWORTEN_GRENZE ?? 600)) return null;
  zaehler.hoch(monat);
  try {
    const antwort = await fetcher(`${BRAVE}/chat/completions`, {
      method: "POST",
      headers: { "X-Subscription-Token": key, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ model: "brave", stream: false, country: "DE", language: "de",
        messages: [{ role: "user", content: `${q}\n\nAntworte auf Deutsch, knapp, nur mit belegten Fakten.` }] }),
      signal: AbortSignal.timeout(20000),
    });
    if (!antwort.ok) {
      if ([400, 401, 402, 403, 429].includes(antwort.status)) antwortZuBis = jetzt + 60 * 60 * 1000;
      return null;
    }
    const j = await antwort.json();
    const text = ohneAuszeichnung(j?.choices?.[0]?.message?.content).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    if (!text) return null;
    return {
      ok: true, status: "ok", sagen: text.slice(0, 600), context: `Quelle: Brave Answers (Websuche)\n${text.slice(0, 3000)}`, formulieren: true,
      card: { kind: "websuche", tag: "Websuche", title: q, subtitle: "Quelle: Internet (Brave Answers)", items: [{ text: text.slice(0, 200), level: "info" }] },
    };
  } catch { return null; }
}

const uhrSagen = (hhmm) => { const [h, m] = (s(hhmm) === "00:00" ? "24:00" : s(hhmm)).split(":"); return m === "00" || m == null ? `${Number(h)}` : `${Number(h)}:${m}`; };
async function braveOrte(q, ort, von, opt) {
  const params = { q, country: "DE", search_lang: "de", count: "5" };
  if (von) Object.assign(params, { latitude: von.lat.toFixed(4), longitude: von.lon.toFixed(4) });
  else if (s(ort)) params.location = s(ort);
  const j = await braveHolen("/local/place_search", params, opt);
  const treffer = (Array.isArray(j?.results) ? j.results : []).filter((x) => s(x?.title) && Array.isArray(x.coordinates)).map((x) => {
    const [lat, lon] = x.coordinates.map(Number);
    const heute = Array.isArray(x.opening_hours?.current_day) ? x.opening_hours.current_day.filter((z) => z?.opens && z?.closes) : [];
    return {
      name: s(x.title), adresse: s(x.postal_address?.displayAddress).replace(/,\s*(Germany|Deutschland)$/, ""), lat, lon,
      km: von ? entfernungKm(von, { lat, lon }) : null,
      telefon: s(x.contact?.telephone), web: s(x.url), zeiten: "",
      heute: heute.map((z) => `${uhrSagen(z.opens)} bis ${uhrSagen(z.closes)} Uhr`).join(" und "),
      karte: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}`,
    };
  }).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon));
  return treffer.length ? treffer : null;
}

function ortErgebnis(t, von) {
  const x = t.extratags || {};
  const name = s(t.name) || s(t.display_name).split(",")[0];
  return {
    name, adresse: adresseSagen(t.address) || s(t.display_name),
    lat: Number(t.lat), lon: Number(t.lon),
    km: von ? entfernungKm(von, { lat: Number(t.lat), lon: Number(t.lon) }) : null,
    telefon: s(x.phone || x["contact:phone"]), web: s(x.website || x["contact:website"]), zeiten: s(x.opening_hours),
    karte: `https://www.openstreetmap.org/${t.osm_type}/${t.osm_id}`,
  };
}

/**
 * frage: wonach gesucht wird ("McDonald's", "Zahntechnik Müller Düsseldorf"); art: ort | wissen;
 * naehe: true fuer "der naechste ..." (Standort des Handys); ort: optional ein genannter Ort.
 */
export async function webSuche({ frage, art = "ort", naehe = false, ort = "", clientId = "" } = {}, { fetcher = fetch, jetzt = Date.now(), brave } = {}) {
  const q = s(frage);
  if (!q) return { ok: false, status: "rueckfrage", sagen: "Wonach soll ich suchen?" };
  const braveOpt = { fetcher, jetzt, brave };

  if (art === "antwort") {
    const fertig = await braveAntwort([q, s(ort)].filter(Boolean).join(" "), braveOpt);
    if (fertig) return fertig;
    art = "wissen"; // Answers nicht im Tarif oder Grenze erreicht: die bisherige Suche
  }

  if (art === "wissen") {
    const ausBrave = await braveWissen([q, s(ort)].filter(Boolean).join(" "), braveOpt);
    if (ausBrave) return ausBrave;
    const such = await holen(`https://de.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(q)}&limit=1`, fetcher);
    const seite = such?.pages?.[0];
    if (!seite) return { ok: true, status: "ok", sagen: `Dazu finde ich nichts Verlässliches.` };
    const kurz = await holen(`https://de.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(seite.key)}`, fetcher);
    const text = s(kurz?.extract);
    const saetze = text.split(/(?<=[.!?])\s+(?=[A-ZÄÖÜ])/).slice(0, 2).join(" ");
    const link = kurz?.content_urls?.desktop?.page || `https://de.wikipedia.org/wiki/${encodeURIComponent(seite.key)}`;
    return {
      ok: true, status: "ok", sagen: saetze ? `Laut Wikipedia: ${saetze}` : "Dazu finde ich nichts Verlässliches.",
      context: text.slice(0, 3000),
      card: { kind: "websuche", tag: "Websuche", title: s(kurz?.title || seite.title), subtitle: "Quelle: Wikipedia", items: [{ text: "Artikel öffnen", level: "info", href: link }] },
    };
  }

  // Orte
  let von = null;
  if (naehe && !s(ort)) {
    von = standortLesen(clientId, jetzt);
    if (!von) {
      // Die Karte laesst das Handy den Standort anfragen (call.html); erlaubt der Arzt ihn, fragt es danach nicht mehr.
      return { ok: true, status: "rueckfrage", standortFehlt: true,
        sagen: "Dafür brauche ich deinen Standort. Ich frage ihn jetzt auf dem Handy an. Erlaube ihn bitte und frag mich dann noch einmal, oder sag mir den Ort.",
        card: { kind: "standort_anfrage", tag: "Websuche", title: "Standort für die Suche", items: [{ text: "Bitte den Standort einmal erlauben. Danach fragt das Handy nicht mehr.", level: "info" }] } };
    }
  }
  let treffer = await braveOrte(q, ort, von, braveOpt);
  const quelle = treffer ? "Brave Search" : "OpenStreetMap";
  if (treffer) {
    if (von) treffer = treffer.sort((a, b) => a.km - b.km).filter((x, i) => i < 3 || x.km < 30);
  } else {
  const photonUrl = `https://photon.komoot.io/api/?lang=de&limit=${von ? 15 : 8}&q=${encodeURIComponent([q, s(ort)].filter(Boolean).join(" "))}`
    + (von ? `&lat=${von.lat.toFixed(4)}&lon=${von.lon.toFixed(4)}` : "");
  let roh = ((await holen(photonUrl, fetcher))?.features || []).map(ausPhoton).filter((x) => x.name && Number.isFinite(x.lat));
  // Geschaefte, Praxen, Labore vor Strassen und Ortsnamen; in der Naehe nach Entfernung, sonst in Photons Reihenfolge.
  if (roh.some((x) => x.poi)) roh = roh.filter((x) => x.poi);
  treffer = roh.map((t) => ortErgebnis(t, von));
  if (von) treffer = treffer.sort((a, b) => a.km - b.km).filter((x, i) => i < 3 || x.km < 30);
  treffer = treffer.slice(0, 5);
  // Telefon, Webseite, Oeffnungszeiten der ersten drei aus Nominatim (eine Anfrage).
  const ids = roh.filter((x) => treffer.slice(0, 3).some((t) => t.karte.endsWith(`/${x.osm_type}/${x.osm_id}`))).map((x) => x.osm_kurz).filter((x) => /^[NWR]\d+$/.test(x));
  if (ids.length) {
    try {
      const extra = await holen(`https://nominatim.openstreetmap.org/lookup?format=jsonv2&extratags=1&osm_ids=${ids.join(",")}`, fetcher);
      for (const e of Array.isArray(extra) ? extra : []) {
        const t = treffer.find((x) => x.karte.endsWith(`/${e.osm_type}/${e.osm_id}`));
        const x = e.extratags || {};
        if (t) Object.assign(t, { telefon: s(x.phone || x["contact:phone"]), web: s(x.website || x["contact:website"]), zeiten: s(x.opening_hours) });
      }
    } catch { /* ohne Telefon weiter */ }
  }
  }
  if (!treffer.length) {
    return { ok: true, status: "ok", sagen: von ? `In deiner Nähe finde ich kein ${q}.` : `Zu ${q} finde ich nichts.` };
  }
  const t = treffer[0];
  const satz = [
    von ? `${/^(der|die|das)\b/i.test(q) ? "" : "Am nächsten ist "}${t.name}, ${kmSagen(t.km)} entfernt` : `${t.name}`,
    t.adresse ? `: ${t.adresse}.` : ".",
    t.telefon ? ` Telefon ${t.telefon}.` : "",
    t.zeiten ? ` Geöffnet laut OpenStreetMap: ${zeitenSagen(t.zeiten)}.` : "",
    t.heute ? ` Heute geöffnet von ${t.heute}.` : "",
  ].join("");
  return {
    ok: true, status: "ok", sagen: `${satz} Die Karte mit dem Weg steht auf dem Handy.`,
    context: treffer.slice(0, 5).map((x) => `${x.name}: ${x.adresse}${x.km != null ? `, ${x.km.toFixed(1)} km` : ""}${x.telefon ? `, Tel. ${x.telefon}` : ""}${x.web ? `, ${x.web}` : ""}`).join("\n"),
    card: {
      kind: "websuche", tag: "Websuche", title: t.name, subtitle: `Quelle: ${quelle}`,
      items: treffer.slice(0, 3).flatMap((x, i) => [
        { text: `${x.name}: ${x.adresse}${x.km != null ? ` (${x.km.toFixed(1).replace(".", ",")} km)` : ""}`, level: i ? "info" : "ok", href: `https://www.openstreetmap.org/directions?to=${x.lat},${x.lon}` },
        ...(x.telefon ? [{ text: x.telefon, level: "info", href: `tel:${x.telefon.replace(/[^\d+]/g, "")}` }] : []),
      ]),
      footer: quelle === "OpenStreetMap" ? "Daten © OpenStreetMap-Mitwirkende" : "Orte: Brave Search",
    },
  };
}
