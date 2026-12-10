// Privatplan mit Reglern (Michael 10.12.2026: "Privatpläne kriegen Regler jetzt"): Die Plan-KI schickt zum Privatplan
// eine Karte, die Clara-App flippt auf den Planer in PlanR. Der Schlüssel gilt nur für diesen Plan (PlanR planHandy.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

process.env.PLANR_HKP_KEY = "k";
process.env.PLANR_URL = "https://planr.example.org";
const { planFlipToken, privatplanKarte } = await import("../src/routes/hkp.js");

// So prüft PlanR (Start/planHandy.ts)
const planrPrueft = (c, m, n, t, jetzt = Date.now()) => {
  const [exp, sig] = String(t).split(".");
  if (Number(exp) * 1000 < jetzt || Number(exp) * 1000 > jetzt + 12 * 3600_000 + 60_000) return false;
  return createHmac("sha256", "k").update(`plan-flip:${c}/${m}/${n}:${exp}`).digest("base64url").slice(0, 24) === sig;
};

test("Schlüssel passt zu PlanR und gilt nur für diesen Plan", () => {
  const t = planFlipToken("praxis-1", "privat-kv", "ZE-2026-A004");
  assert.ok(planrPrueft("praxis-1", "privat-kv", "ZE-2026-A004", t));
  assert.ok(!planrPrueft("praxis-1", "privat-kv", "ZE-2026-A005", t));
  assert.equal(planFlipToken("praxis-1", "hkp", "123"), "");
});

test("Karte zum Privatplan: Link auf /plan-handy, die Clara-App erkennt ihn", () => {
  const k = privatplanKarte("praxis-1", { planart: "privat-impl", nummer: "IMPL-2026-A001", plan: "Implantatplan von Mario Bronckhorst", betrag: 4321.5, status: "entwurf" });
  assert.equal(k.kind, "privatplan");
  const u = new URL(k.url);
  assert.equal(u.origin + u.pathname, "https://planr.example.org/plan-handy");
  assert.equal(u.searchParams.get("plan"), "IMPL-2026-A001");
  assert.equal(u.searchParams.get("m"), "privat-impl");
  assert.ok(planrPrueft("praxis-1", "privat-impl", "IMPL-2026-A001", u.searchParams.get("t")));
  assert.match(k.items[0].text, /4\.321,50/);
});

test("kein Planer-Stand oder Notaus: keine Karte", () => {
  assert.equal(privatplanKarte("praxis-1", { planart: "privat-kv", nummer: "entwurf-abc" }), null);
  process.env.MAS_PLAN_KARTE = "0";
  assert.equal(privatplanKarte("praxis-1", { planart: "privat-kv", nummer: "ZE-2026-A004" }), null);
  delete process.env.MAS_PLAN_KARTE;
});
