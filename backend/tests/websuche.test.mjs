// Schnelle Websuche (04.12.2026): ohne Netz, mit nachgestelltem fetch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { webSuche, standortMerken, standortLesen, entfernungKm } from "../src/clara/websuche.js";

const antwort = (j) => async () => ({ ok: true, json: async () => j });

test("naechster Ort: ohne Standort fragt Clara nach dem Ort", async () => {
  const r = await webSuche({ frage: "McDonald's", naehe: true, clientId: "ohne" }, { fetcher: async () => { throw new Error("darf nicht fragen"); } });
  assert.equal(r.status, "rueckfrage");
  assert.match(r.sagen, /Standort/);
});

test("naechster Ort: sortiert nach Entfernung vom Handy, mit Telefon und Karte", async () => {
  standortMerken("k1", { lat: 51.2277, lon: 6.7735 }); // Duesseldorf Mitte
  let url = "";
  const roh = [
    { name: "McDonald's", lat: "51.30", lon: "6.85", osm_type: "node", osm_id: 1, address: { road: "Fernstraße", house_number: "1", postcode: "40000", city: "Düsseldorf" } },
    { name: "McDonald's", lat: "51.2290", lon: "6.7740", osm_type: "node", osm_id: 2, address: { road: "Nahweg", house_number: "2", postcode: "40213", city: "Düsseldorf" }, extratags: { phone: "+49 211 123456", opening_hours: "Mo-Su 07:00-23:00" } },
  ];
  const r = await webSuche({ frage: "McDonald's", naehe: true, clientId: "k1" }, { fetcher: async (u) => { url = u; return antwort(roh)(); } });
  assert.match(url, /bounded=1/);
  assert.match(url, /viewbox=/);
  assert.match(r.sagen, /Nahweg 2, 40213 Düsseldorf/);
  assert.match(r.sagen, /Meter entfernt/);
  assert.match(r.sagen, /Telefon \+49 211 123456/);
  assert.match(r.sagen, /Geöffnet laut OpenStreetMap: Montag bis Sonntag 7 bis 23 Uhr\./);
  assert.equal(r.card.items[0].href, "https://www.openstreetmap.org/directions?to=51.229,6.774");
  assert.ok(r.card.items.some((i) => i.href === "tel:+49211123456"));
});

test("Adresse ohne Naehe: kein Standort noetig", async () => {
  const r = await webSuche({ frage: "Dentallabor Beispiel", ort: "Neuss" }, { fetcher: antwort([{ name: "Dentallabor Beispiel", lat: "51.2", lon: "6.69", osm_type: "way", osm_id: 3, address: { road: "Laborweg", house_number: "5", postcode: "41460", city: "Neuss" } }]) });
  assert.equal(r.status, "ok");
  assert.match(r.sagen, /^Dentallabor Beispiel: Laborweg 5, 41460 Neuss\./);
});

test("Wissen: Wikipedia mit Quelle", async () => {
  const f = async (u) => antwort(u.includes("/search/")
    ? { pages: [{ key: "Zahnschmelz", title: "Zahnschmelz" }] }
    : { title: "Zahnschmelz", extract: "Der Zahnschmelz ist die äußerste Schicht. Er ist sehr hart. Dritter Satz.", content_urls: { desktop: { page: "https://de.wikipedia.org/wiki/Zahnschmelz" } } })();
  const r = await webSuche({ frage: "Zahnschmelz", art: "wissen" }, { fetcher: f });
  assert.equal(r.sagen, "Laut Wikipedia: Der Zahnschmelz ist die äußerste Schicht. Er ist sehr hart.");
  assert.equal(r.card.items[0].href, "https://de.wikipedia.org/wiki/Zahnschmelz");
});

test("Standort verfaellt nach 30 Minuten; Unsinn wird abgelehnt", () => {
  assert.equal(standortMerken("k2", { lat: 999, lon: 0 }), false);
  standortMerken("k2", { lat: 50, lon: 7 }, 0);
  assert.ok(standortLesen("k2", 29 * 60 * 1000));
  assert.equal(standortLesen("k2", 31 * 60 * 1000), null);
  assert.ok(Math.abs(entfernungKm({ lat: 51.2277, lon: 6.7735 }, { lat: 50.9375, lon: 6.9603 }) - 34.5) < 2);
});
