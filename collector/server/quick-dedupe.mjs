export function normalizeQuickTitle(value) {
  return String(value || "").normalize("NFC").toLowerCase()
    .replace(/[็-๎]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

export function rankQuickCandidates(rows, input = {}, { cidFromUrl, distanceMeters, nearMeters = 150, limit = 5 } = {}) {
  const key = normalizeQuickTitle(input.title);
  const placeId = String(input.google_place_id || "").trim();
  const cid = cidFromUrl ? cidFromUrl(input.map_url || input.source_url || "") : "";
  const lat = Number(input.latitude);
  const lng = Number(input.longitude);
  const hasPt = input.latitude != null && input.longitude != null && Number.isFinite(lat) && Number.isFinite(lng);
  const out = [];
  for (const r of Array.isArray(rows) ? rows : []) {
    const reasons = [];
    if (placeId && String(r.google_place_id || "").trim() === placeId) reasons.push("place_id");
    if (cid && cidFromUrl && r.map_url && cidFromUrl(r.map_url) === cid) reasons.push("cid");
    const rk = normalizeQuickTitle(r.title);
    if (key.length >= 3 && rk.length >= 3 && (rk.includes(key) || key.includes(rk))) reasons.push("title");
    let distance_m = null;
    const rLat = Number(r.latitude);
    const rLng = Number(r.longitude);
    if (hasPt && distanceMeters && r.latitude != null && r.longitude != null && Number.isFinite(rLat) && Number.isFinite(rLng)) {
      distance_m = Math.round(distanceMeters(lat, lng, rLat, rLng));
      if (distance_m <= nearMeters) reasons.push("near");
    }
    if (reasons.length) out.push({ id: r.id, title: r.title || "", production_state: r.production_state || "", distance_m, reasons });
  }
  const score = (c) => (c.reasons.includes("place_id") || c.reasons.includes("cid") ? 100 : 0)
    + (c.reasons.includes("title") ? 10 : 0) + (c.reasons.includes("near") ? 5 : 0);
  return out.sort((a, b) => score(b) - score(a) || (a.distance_m ?? 1e9) - (b.distance_m ?? 1e9)).slice(0, limit);
}
