import assert from "node:assert/strict";
import test from "node:test";

import { normalizeQuickTitle, rankQuickCandidates } from "../server/quick-dedupe.mjs";

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

test("normalizeQuickTitle strips spaces, hyphens and lowercases", () => {
  assert.equal(normalizeQuickTitle("Chamrus  Home-Cafe"), "chamrushomecafe");
});

test("normalizeQuickTitle treats Thai tone marks as equivalent", () => {
  assert.equal(normalizeQuickTitle("ข้าวหอม"), normalizeQuickTitle("ขาวหอม"));
});

test("rankQuickCandidates matches on title and proximity", () => {
  const rows = [
    { id: 1, title: "Chamrus Home Cafe", latitude: 15.2904, longitude: 104.8793 },
    { id: 2, title: "ร้านอื่น", latitude: 15.0, longitude: 104.0 },
  ];
  const input = { title: "Chamrus Home Cafe", latitude: 15.2905, longitude: 104.8794 };
  const result = rankQuickCandidates(rows, input, { distanceMeters: haversineMeters });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 1);
  assert.ok(result[0].reasons.includes("title"));
  assert.ok(result[0].reasons.includes("near"));
});

test("rankQuickCandidates ranks a google_place_id match first", () => {
  const rows = [
    { id: 1, title: "A cafe", google_place_id: "X" },
    { id: 2, title: "Chamrus Home Cafe" },
  ];
  const input = { title: "Chamrus Home Cafe", google_place_id: "X" };
  const result = rankQuickCandidates(rows, input, { distanceMeters: haversineMeters });
  assert.equal(result[0].id, 1);
});

test("rankQuickCandidates returns empty array for no rows", () => {
  assert.deepEqual(rankQuickCandidates([], { title: "x" }, { distanceMeters: haversineMeters }), []);
});
