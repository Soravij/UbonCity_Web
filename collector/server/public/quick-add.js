import { initAuthBox } from "./auth-box.js";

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

const state = { itemId: 0, pending: null, forceTarget: 0, lastUrl: "", busy: false };
const REASON_LABEL = { place_id: "place_id ตรง", cid: "CID ตรง", title: "ชื่อคล้าย", near: "ใกล้กัน" };
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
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
  qs("qa-open-clean").href = `/clean-item.html?id=${id}`;
  history.replaceState(null, "", `?item_id=${id}`);
}
function resetItem() {
  state.itemId = 0; state.pending = null; state.forceTarget = 0;
  qs("qa-item-section").classList.add("hidden");
  qs("qa-start-section").classList.remove("hidden");
  qs("qa-preview").innerHTML = ""; qs("qa-attach-preview").innerHTML = ""; qs("qa-attached-list").innerHTML = "";
  history.replaceState(null, "", "/quick-add.html");
}
function appendAttached(label, url) {
  const div = document.createElement("div");
  div.className = "bulk-merge-card";
  div.innerHTML = `<div class="bulk-merge-title">${esc(label)}</div><div class="bulk-merge-meta">${esc(url)}</div>`;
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
      <div class="toolbar"><button type="button" data-merge-id="${c.id}">ใช้ item นี้</button></div>
    </div>`).join("");
  qs("qa-preview").innerHTML = `
    <div class="bulk-merge-card">
      <div class="bulk-merge-title">${esc(p.title || "(ไม่มีชื่อ)")}</div>
      <div class="bulk-merge-meta">${esc(coords)}${p.google_place_id ? " · มี place_id" : ""}</div>
      <div class="bulk-merge-meta">${esc(p.source_url || "")}</div>
    </div>
    ${cands ? `<p class="muted">อาจซ้ำกับรายการเดิม</p><div class="bulk-merge-list">${cands}</div>` : `<p class="muted">ไม่พบรายการเดิมที่คล้ายกัน</p>`}
    <div class="toolbar"><button type="button" class="primary" id="btn-qa-new">สร้าง item ใหม่</button></div>`;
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
    if (box) box.innerHTML = `<div class="toolbar"><button type="button" class="fail" data-force="1">รวมแม้ไม่ตรง</button></div>`;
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
