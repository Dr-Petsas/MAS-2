// Schnelle Websuche (04./05.12.2026): ohne Netz, mit nachgestelltem fetch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { webSuche, standortMerken, standortLesen, entfernungKm, zeitenSagen, braveSperreLoesen } from "../src/clara/websuche.js";

const antwort = (j) => async () => ({ ok: true, json: async () => j });
const photon = (liste) => ({ features: liste.map(([name, lat, lon, id, x = {}]) => ({ properties: { osm_type: "N", osm_id: id, osm_key: x.key || "amenity", name, street: x.street, housenumber: x.nr, postcode: x.plz, city: x.city }, geometry: { coordinates: [lon, lat] } })) });

test("naechster Ort: ohne Standort fragt das Handy per Karte an", async () => {
  const r = await webSuche({ frage: "McDonald's", naehe: true, clientId: "ohne" }, { fetcher: async () => { throw new Error("darf nicht fragen"); } });
  assert.equal(r.status, "rueckfrage");
  assert.equal(r.card.kind, "standort_anfrage");
});

test("naechster Ort: Photon (auch ohne Apostroph), nach Entfernung, Telefon aus Nominatim", async () => {
  standortMerken("k1", { lat: 51.2277, lon: 6.7735 });
  const urls = [];
  const f = async (u) => {
    urls.push(u);
    if (u.includes("photon")) return antwort(photon([
      ["McDonald's", 51.30, 6.85, 1, { street: "Fernstraße", nr: "1", plz: "40000", city: "Düsseldorf" }],
      ["McDonaldstraße", 51.2278, 6.7736, 9, { key: "highway", city: "Düsseldorf" }],
      ["McDonald's", 51.2290, 6.7740, 2, { street: "Nahweg", nr: "2", plz: "40213", city: "Düsseldorf" }],
    ]))();
    return antwort([{ osm_type: "node", osm_id: 2, extratags: { phone: "+49 211 123456", opening_hours: "Mo-Su 07:00-23:00" } }])();
  };
  const r = await webSuche({ frage: "McDonalds", naehe: true, clientId: "k1" }, { fetcher: f });
  assert.match(urls[0], /photon\.komoot\.io\/api\/\?lang=de&limit=15&q=McDonalds&lat=51\.2277&lon=6\.7735/);
  assert.match(urls[1], /nominatim\.openstreetmap\.org\/lookup\?.*osm_ids=N1,N2/);
  assert.match(r.sagen, /^Am nächsten ist McDonald's, 150 Meter entfernt: Nahweg 2, 40213 Düsseldorf\. Telefon \+49 211 123456\./);
  assert.match(r.sagen, /Montag bis Sonntag 7 bis 23 Uhr/);
  assert.ok(r.card.items.some((i) => i.href === "tel:+49211123456"));
  assert.doesNotMatch(r.context, /straße:/);
});

test("Adresse mit Ort: kein Standort noetig", async () => {
  const f = async (u) => (u.includes("photon") ? antwort(photon([["Dentallabor Beispiel", 51.2, 6.69, 3, { street: "Laborweg", nr: "5", plz: "41460", city: "Neuss" }]]))() : antwort([])());
  const r = await webSuche({ frage: "Dentallabor Beispiel", ort: "Neuss" }, { fetcher: f });
  assert.match(r.sagen, /^Dentallabor Beispiel: Laborweg 5, 41460 Neuss\./);
});

test("Wissen: Wikipedia mit Quelle", async () => {
  const f = async (u) => antwort(u.includes("/search/")
    ? { pages: [{ key: "Zahnschmelz", title: "Zahnschmelz" }] }
    : { title: "Zahnschmelz", extract: "Der Zahnschmelz ist die äußerste Schicht. Er ist sehr hart. Dritter Satz.", content_urls: { desktop: { page: "https://de.wikipedia.org/wiki/Zahnschmelz" } } })();
  const r = await webSuche({ frage: "Zahnschmelz", art: "wissen" }, { fetcher: f });
  assert.equal(r.sagen, "Laut Wikipedia: Der Zahnschmelz ist die äußerste Schicht. Er ist sehr hart.");
});

test("Standort verfaellt nach 30 Minuten; Oeffnungszeiten sprechbar", () => {
  assert.equal(standortMerken("k2", { lat: 999, lon: 0 }), false);
  standortMerken("k2", { lat: 50, lon: 7 }, 0);
  assert.ok(standortLesen("k2", 29 * 60 * 1000));
  assert.equal(standortLesen("k2", 31 * 60 * 1000), null);
  assert.ok(Math.abs(entfernungKm({ lat: 51.2277, lon: 6.7735 }, { lat: 50.9375, lon: 6.9603 }) - 34.5) < 2);
  assert.equal(zeitenSagen("Mo-Fr 08:00-18:30; Su off"), "Montag bis Freitag 8 bis 18:30 Uhr; Sonntag geschlossen");
});

// ── Brave Search davor (08.12.2026) ───────────────────────────────────────────────────────────────────
const zaehlerNeu = (n = 0) => ({ n, lesen() { return this.n; }, hoch() { this.n += 1; } });

test("Brave Wissen: Textstellen als Kontext, Clara formuliert selbst", async () => {
  braveSperreLoesen();
  const urls = [];
  const z = zaehlerNeu();
  const f = async (u, o) => {
    urls.push(u);
    assert.equal(o.headers["X-Subscription-Token"], "test-key");
    return antwort({ grounding: { generic: [
      { url: "https://www.beispiel.de/pzr", title: "PZR **Kosten**", snippets: ["| Satz | Preis |\n| --- | --- |", "Eine Zahnreinigung kostet meist zwischen 80 und 120 Euro. Die Kasse zahlt oft einen Zuschuss. Dritter Satz."] },
      { url: "https://anders.de/x", title: "Zweite", snippets: ["Noch eine Stelle mit genug Text, damit sie zaehlt und im Kontext steht."] },
    ] } })();
  };
  const r = await webSuche({ frage: "Was kostet eine Zahnreinigung", art: "wissen" }, { fetcher: f, brave: { key: "test-key", zaehler: z } });
  assert.match(urls[0], /api\.search\.brave\.com\/res\/v1\/llm\/context\?q=Was\+kostet\+eine\+Zahnreinigung&country=DE&search_lang=de/);
  assert.equal(urls.length, 1);
  assert.equal(z.n, 1);
  assert.equal(r.formulieren, true);
  assert.equal(r.sagen, "Laut beispiel.de: Eine Zahnreinigung kostet meist zwischen 80 und 120 Euro. Die Kasse zahlt oft einen Zuschuss.");
  assert.match(r.context, /Quelle beispiel\.de: PZR Kosten\n/);
  assert.match(r.context, /Quelle anders\.de/);
  assert.equal(r.card.items[0].href, "https://www.beispiel.de/pzr");
});

test("Brave: Freikontingent aufgebraucht -> bisherige Suche (Wikipedia), Brave wird nicht gefragt", async () => {
  braveSperreLoesen();
  const urls = [];
  const f = async (u) => { urls.push(u); return (u.includes("search/page") ? antwort({ pages: [{ key: "Sinuslift", title: "Sinuslift" }] }) : antwort({ title: "Sinuslift", extract: "Der Sinuslift ist eine Operation. Zweiter Satz." }))(); };
  const r = await webSuche({ frage: "Sinuslift Kontingent", art: "wissen" }, { fetcher: f, brave: { key: "test-key", zaehler: zaehlerNeu(950), grenze: 950 } });
  assert.ok(urls.every((u) => !u.includes("brave.com")));
  assert.match(r.sagen, /^Laut Wikipedia: Der Sinuslift/);
  assert.equal(r.formulieren, undefined);
});

test("Brave lehnt ab (429): bisherige Suche, danach eine Stunde gar nicht mehr gefragt", async () => {
  braveSperreLoesen();
  const urls = [];
  const f = async (u) => {
    urls.push(u);
    if (u.includes("brave.com")) return { ok: false, status: 429, json: async () => ({}) };
    return (u.includes("search/page") ? antwort({ pages: [{ key: "A", title: "A" }] }) : antwort({ title: "A", extract: "Erster Satz hier. Zweiter Satz." }))();
  };
  const opt = { fetcher: f, brave: { key: "test-key", zaehler: zaehlerNeu() } };
  const r1 = await webSuche({ frage: "Ablehnung eins", art: "wissen" }, opt);
  const r2 = await webSuche({ frage: "Ablehnung zwei", art: "wissen" }, opt);
  assert.match(r1.sagen, /^Laut Wikipedia/);
  assert.match(r2.sagen, /^Laut Wikipedia/);
  assert.equal(urls.filter((u) => u.includes("brave.com")).length, 1);
  braveSperreLoesen();
});

test("Brave Orte: naechster ab Standort, Telefon und heutige Zeiten, ohne OpenStreetMap", async () => {
  braveSperreLoesen();
  standortMerken("kb", { lat: 51.2277, lon: 6.7735 });
  const urls = [];
  const f = async (u) => {
    urls.push(u);
    return antwort({ results: [
      { title: "Fern-Apotheke", coordinates: [51.30, 6.85], postal_address: { displayAddress: "Fernstraße 1, 40000 Düsseldorf, Germany" } },
      { title: "Licht-Apotheke", url: "https://licht.example", coordinates: [51.2290, 6.7740], postal_address: { displayAddress: "Bolkerstraße 56, 40213 Düsseldorf" },
        contact: { telephone: "+49211328461" }, opening_hours: { current_day: [{ opens: "08:00", closes: "19:00" }] } },
    ] })();
  };
  const r = await webSuche({ frage: "Apotheke", naehe: true, clientId: "kb" }, { fetcher: f, brave: { key: "test-key", zaehler: zaehlerNeu() } });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /local\/place_search\?q=Apotheke&country=DE&search_lang=de&count=5&latitude=51\.2277&longitude=6\.7735/);
  assert.match(r.sagen, /^Am nächsten ist Licht-Apotheke, 150 Meter entfernt: Bolkerstraße 56, 40213 Düsseldorf\. Telefon \+49211328461\. Heute geöffnet von 8 bis 19 Uhr\./);
  assert.equal(r.card.subtitle, "Quelle: Brave Search");
  assert.match(r.context, /Fern-Apotheke: Fernstraße 1, 40000 Düsseldorf, /);
});

test("Brave Orte ohne Treffer: OpenStreetMap wie bisher", async () => {
  braveSperreLoesen();
  const f = async (u) => (u.includes("brave.com") ? antwort({ results: [] })() : u.includes("photon") ? antwort(photon([["Dentallabor Ersatz", 51.2, 6.69, 33, { street: "Laborweg", nr: "5", plz: "41460", city: "Neuss" }]]))() : antwort([])());
  const r = await webSuche({ frage: "Dentallabor Ersatz", ort: "Neuss" }, { fetcher: f, brave: { key: "test-key", zaehler: zaehlerNeu() } });
  assert.match(r.sagen, /^Dentallabor Ersatz: Laborweg 5, 41460 Neuss\./);
  assert.equal(r.card.subtitle, "Quelle: OpenStreetMap");
});

// Brave Answers (Michael 10.12.2026): fertige Antwort fuer Faktenfragen; fehlt Answers im Tarif, die bisherige Suche
test("Brave Answers: fertige Antwort als Kontext, eigener Zaehler", async () => {
  braveSperreLoesen();
  const aufrufe = [];
  const az = zaehlerNeu();
  const f = async (u, o) => {
    aufrufe.push([u, o?.method || "GET"]);
    return antwort({ choices: [{ message: { content: "Bayern verlor **3:5** gegen Slavia Prag." } }] })();
  };
  const r = await webSuche({ frage: "Bayern letztes Spiel", art: "antwort" }, { fetcher: f, brave: { key: "test-key", zaehler: zaehlerNeu(), antwortZaehler: az } });
  assert.deepEqual(aufrufe, [["https://api.search.brave.com/res/v1/chat/completions", "POST"]]);
  assert.equal(az.n, 1);
  assert.equal(r.sagen, "Bayern verlor 3:5 gegen Slavia Prag.");
  assert.match(r.context, /Brave Answers/);
});

test("Brave Answers nicht im Tarif (400): bisherige Suche (LLM-Kontext), danach eine Stunde nicht mehr gefragt", async () => {
  braveSperreLoesen();
  const urls = [];
  const f = async (u) => {
    urls.push(u);
    if (u.endsWith("/chat/completions")) return { ok: false, status: 400, json: async () => ({}) };
    return antwort({ grounding: { generic: [{ url: "https://kicker.de/x", title: "Bayern", snippets: ["Bayern verlor gegen Slavia Prag mit drei zu fünf Toren, ein bitterer Abend."] }] } })();
  };
  const opt = { fetcher: f, brave: { key: "test-key", zaehler: zaehlerNeu(), antwortZaehler: zaehlerNeu() } };
  const r = await webSuche({ frage: "Bayern Spiel Tarif", art: "antwort" }, opt);
  assert.match(urls[1], /llm\/context/);
  assert.match(r.sagen, /^Laut kicker\.de/);
  await webSuche({ frage: "Bayern Spiel Tarif zwei", art: "antwort" }, opt);
  assert.equal(urls.filter((u) => u.endsWith("/chat/completions")).length, 1);
});
