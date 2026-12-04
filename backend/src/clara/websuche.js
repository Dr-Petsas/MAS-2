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
export async function webSuche({ frage, art = "ort", naehe = false, ort = "", clientId = "" } = {}, { fetcher = fetch, jetzt = Date.now() } = {}) {
  const q = s(frage);
  if (!q) return { ok: false, status: "rueckfrage", sagen: "Wonach soll ich suchen?" };

  if (art === "wissen") {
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
  const photonUrl = `https://photon.komoot.io/api/?lang=de&limit=${von ? 15 : 8}&q=${encodeURIComponent([q, s(ort)].filter(Boolean).join(" "))}`
    + (von ? `&lat=${von.lat.toFixed(4)}&lon=${von.lon.toFixed(4)}` : "");
  let roh = ((await holen(photonUrl, fetcher))?.features || []).map(ausPhoton).filter((x) => x.name && Number.isFinite(x.lat));
  // Geschaefte, Praxen, Labore vor Strassen und Ortsnamen; in der Naehe nach Entfernung, sonst in Photons Reihenfolge.
  if (roh.some((x) => x.poi)) roh = roh.filter((x) => x.poi);
  let treffer = roh.map((t) => ortErgebnis(t, von));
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
  if (!treffer.length) {
    return { ok: true, status: "ok", sagen: von ? `In deiner Nähe finde ich kein ${q}.` : `Zu ${q} finde ich nichts.` };
  }
  const t = treffer[0];
  const satz = [
    von ? `${/^(der|die|das)\b/i.test(q) ? "" : "Am nächsten ist "}${t.name}, ${kmSagen(t.km)} entfernt` : `${t.name}`,
    t.adresse ? `: ${t.adresse}.` : ".",
    t.telefon ? ` Telefon ${t.telefon}.` : "",
    t.zeiten ? ` Geöffnet laut OpenStreetMap: ${zeitenSagen(t.zeiten)}.` : "",
  ].join("");
  return {
    ok: true, status: "ok", sagen: `${satz} Die Karte mit dem Weg steht auf dem Handy.`,
    context: treffer.slice(0, 5).map((x) => `${x.name}: ${x.adresse}${x.km != null ? `, ${x.km.toFixed(1)} km` : ""}${x.telefon ? `, Tel. ${x.telefon}` : ""}${x.web ? `, ${x.web}` : ""}`).join("\n"),
    card: {
      kind: "websuche", tag: "Websuche", title: t.name, subtitle: "Quelle: OpenStreetMap",
      items: treffer.slice(0, 3).flatMap((x, i) => [
        { text: `${x.name}: ${x.adresse}${x.km != null ? ` (${x.km.toFixed(1).replace(".", ",")} km)` : ""}`, level: i ? "info" : "ok", href: `https://www.openstreetmap.org/directions?to=${x.lat},${x.lon}` },
        ...(x.telefon ? [{ text: x.telefon, level: "info", href: `tel:${x.telefon.replace(/[^\d+]/g, "")}` }] : []),
      ]),
      footer: "Daten © OpenStreetMap-Mitwirkende",
    },
  };
}
