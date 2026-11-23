import { test } from "node:test";
import assert from "node:assert/strict";
import {
  searchDirections,
  normalizeSearch,
} from "../src/lib/destinations/search";
import { destinations, tariffCount } from "../src/lib/destinations/countries";
import { plans } from "../src/lib/catalog";
test("country and city search accepts Russian, English, aliases and small typos", () => {
  const available = new Set(["TR", "TH", "AE", "FR"]);
  for (const [query, code] of [
    ["Турция", "TR"],
    ["Turkey", "TR"],
    ["Tukrey", "TR"],
    ["Труция", "TR"],
    ["Thailnad", "TH"],
    ["Turkiye", "TR"],
    ["Турцыя", "TR"],
    ["Стамбул", "TR"],
    ["Istambul", "TR"],
    ["Дубай", "AE"],
    ["Dubai", "AE"],
    ["ОАЭ", "AE"],
    ["UAE", "AE"],
    ["Тайланд", "TH"],
    ["Thailland", "TH"],
    ["Пхукет", "TH"],
    ["Phuket", "TH"],
    ["Париж", "FR"],
    ["Paris", "FR"],
  ]) {
    const results = searchDirections(query, available);
    assert.equal(results[0]?.code, code, query);
    assert.equal(results[0]?.available, true, query);
  }
});
test("ambiguous cities retain multiple countries, unavailable countries are not sold", () => {
  const matches = searchDirections("Paris", new Set(["FR"]));
  assert.ok(new Set(matches.map((m) => m.code)).size > 1);
  assert.equal(matches.find((m) => m.code !== "FR")?.available, false);
  assert.equal(searchDirections("Турция", new Set())[0].available, false);
  assert.deepEqual(searchDirections("zxqvnotacityzz", new Set()), []);
  assert.deepEqual(searchDirections("a", new Set()), []);
  assert.equal(normalizeSearch("  ЁлКа  "), "елка");
});
test("country totals count unique eligible plans in every covered country", () => {
  const p = plans[0];
  const grouped = destinations([
    p,
    {
      ...p,
      id: "regional",
      coverages: [
        { code: "TR", name: "Турция", region: "Азия" },
        { code: "TH", name: "Таиланд", region: "Азия" },
      ],
    },
    {
      ...p,
      id: "regional",
      coverages: [{ code: "TR", name: "Турция", region: "Азия" }],
    },
    { ...p, id: "blocked", purchasable: false },
  ]);
  assert.equal(grouped.find((c) => c.code === "TR")?.plans.length, 2);
  assert.equal(grouped.find((c) => c.code === "TH")?.plans.length, 1);
  assert.equal(tariffCount(1), "1 тариф");
  assert.equal(tariffCount(12), "12 тарифов");
  assert.equal(tariffCount(23), "23 тарифа");
});
