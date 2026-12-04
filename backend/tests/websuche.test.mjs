// Schnelle Websuche (04./05.12.2026): ohne Netz, mit nachgestelltem fetch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { webSuche, standortMerken, standortLesen, entfernungKm, zeitenSagen } from "../src/clara/websuche.js";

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
