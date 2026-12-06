import { initAuthBox } from "./auth-box.js";
import { getPreparationQueueItems, sortRawItems, rawItemMatchesSearch } from "./raw-queue.js";
import { reportUnknownWorkflowState } from "./workflow-state-catalog.js";

function qs(id) {
  return document.getElementById(id);
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const token = sessionStorage.getItem("collector_token") || localStorage.getItem("collector_token") || "";
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(path, { ...options, headers, credentials: "same-origin" });
  if (res.status === 401) {
    sessionStorage.removeItem("collector_token");
    localStorage.removeItem("collector_token");
    window.location.reload();
    return;
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({ error: "คำขอไม่สำเร็จ" }));
    throw new Error(data.error || "เกิดข้อผิดพลาด");
  }

  const contentType = res.headers.get("content-type") || "";
  return contentType.includes("application/json") ? res.json() : null;
}

const state = { itemId: 0, pending: null, forceTarget: 0, lastUrl: "", busy: false, workflowStates: null, workflowStateLogKeys: new Set(), prepItems: [], searchTimer: 0 };
const REASON_LABEL = { place_id: "place_id ตรง", cid: "CID ตรง", title: "ชื่อคล้าย", near: "ใกล้กัน" };
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function prettyUrl(u) { try { return decodeURI(String(u || "")); } catch { return String(u || ""); } }
function setBanner(text, kind = "") {
  const el = qs("qa-status"); if (!el) return;
  el.textContent = text || "";
  el.className = `result-banner${kind ? ` is-${kind}` : ""}${text ? "" : " hidden"}`;
}
function activePreview() { return state.itemId ? qs("qa-attach-preview") : qs("qa-preview"); }

function setCurrentItem(id, title) {
  if (!id) return;
  state.itemId = Number(id);
  qs("qa-start-section").classList.add("hidden");
  qs("qa-item-section").classList.remove("hidden");
  qs("qa-item-title").textContent = `#${id} ${title || ""}`;
  qs("qa-open-clean").dataset.href = `/quick-clean.html?id=${id}`;
  history.replaceState(null, "", `?item_id=${id}`);
}
function resetItem() {
  state.itemId = 0; state.pending = null; state.forceTarget = 0; state.prepItems = [];
  qs("qa-item-section").classList.add("hidden");
  qs("qa-start-section").classList.remove("hidden");
  qs("qa-preview").innerHTML = ""; qs("qa-attach-preview").innerHTML = ""; qs("qa-attached-list").innerHTML = "";
  history.replaceState(null, "", "/quick-add.html");
}

function isUnknownWorkflow(item) {
  return reportUnknownWorkflowState(item, state.workflowStates, state.workflowStateLogKeys, "quick-add");
}

async function loadPrepItems() {
  const list = qs("qa-existing-list");
  list.innerHTML = `<p class="muted">กำลังโหลด...</p>`;
  try {
    if (!state.workflowStates) state.workflowStates = await api("/api/workflow-states").catch(() => null);
    const items = await api("/api/items");
    state.prepItems = sortRawItems(getPreparationQueueItems(items || [], { isUnknown: isUnknownWorkflow }), "interestingness");
    renderPrepItems();
  } catch (e) {
    list.innerHTML = `<p class="muted">${esc(e.message)}</p>`;
  }
}

function renderPrepItems() {
  const q = qs("qa-search").value;
  const rows = state.prepItems.filter((it) => rawItemMatchesSearch(it, q));
  const shown = rows.slice(0, 30);
  qs("qa-existing-list").innerHTML = shown.length ? shown.map((it) => `
    <div class="bulk-merge-card">
      <div class="bulk-merge-title">#${Number(it.id)} ${esc(it.title || "")}</div>
      <div class="bulk-merge-preview">
        <span>${esc(it.category || "-")}</span>
        ${it.interestingness?.label ? `<span>${esc(it.interestingness.label)}</span>` : ""}
      </div>
      <div class="toolbar" style="margin-top:8px">
        <button type="button" data-open-id="${Number(it.id)}" data-open-title="${esc(it.title || "")}">เติมลิงก์</button>
        <button type="button" class="utility-action" data-clean-id="${Number(it.id)}">เปิดหน้า clean</button>
      </div>
    </div>`).join("") + (rows.length > shown.length ? `<p class="muted">แสดง ${shown.length} จาก ${rows.length} — พิมพ์ค้นหาเพื่อกรอง</p>` : "")
    : `<p class="muted">ไม่พบรายการ</p>`;
}
function appendAttached(label, url) {
  const div = document.createElement("div");
  div.className = "bulk-merge-card";
  div.innerHTML = `<div class="bulk-merge-title">${esc(label)}</div><div class="bulk-merge-meta">${esc(prettyUrl(url))}</div>`;
  qs("qa-attached-list").prepend(div);
}

function renderCandidates(data) {
  const p = data.preview || {};
  const coords = p.latitude != null && p.longitude != null
    ? `${Number(p.latitude).toFixed(5)}, ${Number(p.longitude).toFixed(5)}` : "ไม่มีพิกัด";
  const cands = (data.candidates || []).map((c) => `
    <div class="bulk-merge-card">
      <div class="bulk-merge-title">#${c.id} ${esc(c.title)}</div>
      <div class="bulk-merge-preview">${c.reasons.map((r) => `<span>${esc(REASON_LABEL[r] || r)}</span>`).join("")}${c.distance_m != null ? `<span>${c.distance_m} ม.</span>` : ""}</div>
      <div class="toolbar" style="margin-top:8px"><button type="button" data-merge-id="${c.id}">ใช้ item นี้</button></div>
    </div>`).join("");
  qs("qa-preview").innerHTML = `
    <div class="bulk-merge-card">
      <div class="bulk-merge-title">${esc(p.title || "(ไม่มีชื่อ)")}</div>
      <div class="bulk-merge-meta">${esc(coords)}${p.google_place_id ? " · มี place_id" : ""}</div>
      <div class="bulk-merge-meta">${esc(prettyUrl(p.source_url || ""))}</div>
    </div>
    ${cands ? `<p class="muted">อาจซ้ำกับรายการเดิม</p><div class="bulk-merge-list">${cands}</div>` : `<p class="muted">ไม่พบรายการเดิมที่คล้ายกัน</p>`}
    <div class="toolbar" style="margin-top:8px"><button type="button" class="primary" id="btn-qa-new">สร้าง item ใหม่</button></div>`;
}

function handleImportResult(r, itemId) {
  const box = activePreview();
  if (r.mode === "new" || r.mode === "merge" || r.mode === "duplicate") {
    state.pending = null; state.forceTarget = 0;
    if (box) box.innerHTML = "";
    const label = r.mode === "new" ? "สร้าง item ใหม่แล้ว"
      : r.mode === "merge" ? "รวมเข้า item แล้ว" : "มี item นี้อยู่แล้ว (place_id ตรง) — เปิด item เดิมให้";
    setCurrentItem(r.item?.id, r.item?.title);
    setBanner(`${label}: #${r.item?.id}`, "success");
    appendAttached(label, state.lastUrl);
    return;
  }
  if (r.mode === "place_id_conflict" || r.mode === "location_conflict") {
    const why = r.mode === "location_conflict" ? `ห่างจาก item ${r.distance_m} ม.` : "place_id/CID ไม่ตรงกับ item";
    setBanner(`ยังไม่รวม: ${why}`, "error");
    state.forceTarget = Number(itemId || 0);
    if (box) box.innerHTML = `<div class="toolbar" style="margin-top:8px"><button type="button" class="fail" data-force="1">รวมแม้ไม่ตรง</button></div>`;
    return;
  }
  setBanner(`ไม่สำเร็จ: ${r.mode}${r.fetch_error ? ` — ${r.fetch_error}` : ""}`, "error");
}

async function collect(body) {
  if (state.busy) return;
  state.busy = true;
  try {
    setBanner("กำลังดึงข้อมูล...", "loading");
    try {
      const r = await api("/api/quick/collect", { method: "POST", body: JSON.stringify({ ...body, item_id: state.itemId || 0 }) });
      if (!r) return;
      if (r.preview?.source_url) state.lastUrl = r.preview.source_url;
      state.pending = { batch_uid: r.batch_uid, raw_item_id: r.raw_item_id };
      if (state.itemId) { handleImportResult(r, state.itemId); return; }
      renderCandidates(r);
      setBanner("ตรวจรายการซ้ำก่อนสร้าง", "");
    } catch (e) { setBanner(e.message, "error"); }
  } finally {
    state.busy = false;
  }
}

async function decide(decision, itemId = 0, allowConflict = false) {
  if (state.busy) return;
  state.busy = true;
  try {
    const p = state.pending; if (!p) return;
    setBanner("กำลังบันทึก...", "loading");
    try {
      const r = await api("/api/quick/decide", { method: "POST", body: JSON.stringify({
        batch_uid: p.batch_uid, raw_item_id: p.raw_item_id, decision, item_id: itemId, allow_conflict: allowConflict,
      }) });
      if (r) handleImportResult(r, itemId);
    } catch (e) { setBanner(e.message, "error"); }
  } finally {
    state.busy = false;
  }
}

function onPreviewClick(ev) {
  const t = ev.target.closest("button"); if (!t) return;
  if (t.id === "btn-qa-new") { decide("new"); return; }
  if (t.dataset.mergeId) { decide("merge", Number(t.dataset.mergeId)); return; }
  if (t.dataset.force) { decide("merge", state.forceTarget, true); }
}

function wire() {
  qs("btn-qa-collect").addEventListener("click", () => {
    const url = qs("qa-url").value.trim();
    if (!url) { setBanner("วางลิงก์ก่อน", "error"); return; }
    state.lastUrl = url; collect({ url });
  });
  qs("btn-qa-manual").addEventListener("click", () => {
    const title = qs("qa-m-title").value.trim();
    const latitude = Number(qs("qa-m-lat").value.trim());
    const longitude = Number(qs("qa-m-lng").value.trim());
    if (!title) { setBanner("กรอกชื่อสถานที่", "error"); return; }
    if (!qs("qa-m-lat").value.trim() || !qs("qa-m-lng").value.trim() || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      setBanner("กรอกพิกัดให้ครบ", "error"); return;
    }
    state.lastUrl = "(กรอกเอง)";
    collect({ manual: { title, category: qs("qa-m-category").value, latitude, longitude, description: qs("qa-m-desc").value.trim() } });
  });
  qs("btn-qa-attach").addEventListener("click", () => {
    const url = qs("qa-attach-url").value.trim();
    if (!url) { setBanner("วางลิงก์ก่อน", "error"); return; }
    state.lastUrl = url; qs("qa-attach-url").value = ""; collect({ url });
  });
  qs("btn-qa-reset").addEventListener("click", resetItem);
  qs("qa-preview").addEventListener("click", onPreviewClick);
  qs("qa-attach-preview").addEventListener("click", onPreviewClick);
  qs("qa-open-clean").addEventListener("click", () => {
    const h = qs("qa-open-clean").dataset.href;
    if (h) location.href = h;
  });
  const fillCoord = (lat, lng) => {
    qs("qa-m-lat").value = String(lat);
    qs("qa-m-lng").value = String(lng);
    setBanner(`ได้พิกัด ${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`, "success");
  };
  function extractLatLngFromUrl(text) {
    let decoded = text;
    try { decoded = decodeURIComponent(text); } catch { /* keep raw */ }
    const m = decoded.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
      || decoded.match(/[?&](?:q|query|ll|center|destination)=(?:loc:)?(-?\d+(?:\.\d+)?)\s*,\s*\+?(-?\d+(?:\.\d+)?)/)
      || decoded.match(/\/(?:maps\/)?search\/(-?\d+(?:\.\d+)?),\s*\+?(-?\d+(?:\.\d+)?)/)
      || decoded.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (!m) return null;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    return (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) ? { lat, lng } : null;
  }
  qs("btn-qa-coord-resolve").addEventListener("click", async () => {
    const v = qs("qa-m-coord-src").value.trim();
    if (!v) { setBanner("วางลิงก์หรือพิกัดก่อน", "error"); return; }
    const m = v.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m) { fillCoord(m[1], m[2]); return; }
    setBanner("กำลังแปลงลิงก์...", "loading");
    try {
      const kind = /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(v) ? "short_link" : "plus_code_short";
      const r = await api("/api/geo/resolve-coordinate", { method: "POST", body: JSON.stringify({ kind, text: v }) });
      let pair = null;
      if (r && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng))) {
        pair = { lat: Number(r.lat), lng: Number(r.lng) };
      } else if (r && r.url) {
        pair = extractLatLngFromUrl(r.url);
      }
      if (!pair) { setBanner("แปลงลิงก์ไม่ได้", "error"); return; }
      fillCoord(pair.lat, pair.lng);
    } catch (e) { setBanner(e.message, "error"); }
  });
  qs("btn-qa-gps").addEventListener("click", () => {
    if (!navigator.geolocation) { setBanner("เครื่องนี้ไม่รองรับ GPS", "error"); return; }
    setBanner("กำลังหาตำแหน่ง...", "loading");
    navigator.geolocation.getCurrentPosition(
      (pos) => fillCoord(pos.coords.latitude, pos.coords.longitude),
      (err) => setBanner(`หาตำแหน่งไม่ได้: ${err.message}`, "error"),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  });
  qs("qa-existing").addEventListener("toggle", () => {
    if (qs("qa-existing").open && !state.prepItems.length) loadPrepItems();
  });
  qs("qa-search").addEventListener("input", () => {
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(renderPrepItems, 250);
  });
  qs("qa-existing-list").addEventListener("click", (ev) => {
    const t = ev.target.closest("button"); if (!t) return;
    if (t.dataset.openId) {
      setCurrentItem(Number(t.dataset.openId), t.dataset.openTitle || "");
      setBanner(`เปิด item #${t.dataset.openId}`, "success");
      return;
    }
    if (t.dataset.cleanId) location.href = `/quick-clean.html?id=${t.dataset.cleanId}`;
  });
}

(async () => {
  try {
    const user = await initAuthBox({ statusId: "qa-auth-status", bannerId: "qa-status", allowRoles: ["owner", "admin"] });
    if (!user) return;
    wire();
    const id = Number(new URLSearchParams(location.search).get("item_id") || 0);
    if (id) {
      const it = await api(`/api/items/${id}`);
      if (it) setCurrentItem(it.id, it.title);
    }
  } catch (e) { setBanner(e.message, "error"); }
})();
