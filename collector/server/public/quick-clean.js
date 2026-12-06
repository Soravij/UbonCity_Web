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

function sanitizeUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";

  if (raw.startsWith("/")) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/\s/.test(raw)) return "";
  if (/^(?:www\.)?[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:[\/?#].*)?$/i.test(raw)) {
    return `https://${raw.replace(/^\/+/, "")}`;
  }
  return "";
}

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function setBanner(text, kind = "") {
  const el = qs("qc-status"); if (!el) return;
  el.textContent = text || "";
  el.className = `result-banner${kind ? ` is-${kind}` : ""}${text ? "" : " hidden"}`;
  const runEl = qs("qc-run-status");
  if (runEl) {
    runEl.textContent = text || "";
    runEl.className = `result-banner${kind ? ` is-${kind}` : ""}${text ? "" : " hidden"}`;
  }
}

const itemId = Number(new URLSearchParams(location.search).get("id") || 0);
const state = { user: null, item: null, assets: [], maxRefs: 10, evidence: [], contexts: [], busy: false };

function isMine() {
  const claimedByUserId = Number(state.item?.claimed_by_user_id || 0) || 0;
  return Boolean(claimedByUserId) && claimedByUserId === Number(state.user?.id || 0);
}
function claimHolderLabel() {
  const claimedBy = state.item?.claimed_by_user || null;
  if (claimedBy) {
    return String(claimedBy.display_name || claimedBy.email || `user #${Number(claimedBy.id || 0)}`).trim();
  }
  const claimedByUserId = Number(state.item?.claimed_by_user_id || 0) || 0;
  return claimedByUserId ? `user #${claimedByUserId}` : "คนอื่น";
}
function isSelected(a) { return Number(a?.selected_for_ai || 0) === 1; }
function refIdOf(a) {
  return String(a?.reference_media_id || "").trim();
}
function activeContext(evId) {
  return state.contexts.find((c) => Number(c.evidence_block_id) === Number(evId) && c.status === "active") || null;
}
function inactiveContext(evId) {
  return state.contexts.find((c) => Number(c.evidence_block_id) === Number(evId) && c.status !== "active") || null;
}
function evidenceValue(e) {
  const parts = [];
  if (e.text_value) parts.push(String(e.text_value));
  if (e.numeric_value != null && e.numeric_value !== "") parts.push(String(e.numeric_value));
  if (Array.isArray(e.list_value_json) && e.list_value_json.length) parts.push(e.list_value_json.join(", "));
  return parts.join(" · ");
}
function shortenUrl(u) {
  let s; try { s = decodeURI(u); } catch { s = u; }
  s = s.replace(/^https?:\/\/(www\.)?/i, "");
  return s.length > 40 ? `${s.slice(0, 40)}…` : s;
}
function compactText(t) {
  return String(t || "").replace(/https?:\/\/[^\s·,]+/g, (m) => shortenUrl(m));
}

async function loadAssets() {
  const [wf, refs] = await Promise.all([
    api(`/api/items/${itemId}/image-workflow`),
    api(`/api/items/${itemId}/reference-media`),
  ]);
  state.maxRefs = Number(wf?.max_reference_media_for_ai || 10);
  state.assets = Array.isArray(refs) ? refs : [];
}
async function loadEvidence() {
  const [ev, ctx] = await Promise.all([
    api(`/api/items/${itemId}/evidence-blocks`),
    api(`/api/items/${itemId}/approved-context`),
  ]);
  state.evidence = Array.isArray(ev?.blocks) ? ev.blocks : [];
  state.contexts = Array.isArray(ctx?.blocks) ? ctx.blocks : [];
}

function renderHead() {
  const it = state.item || {};
  qs("qc-title").textContent = `#${itemId} ${it.title || ""}`;
  const coords = it.latitude != null && it.longitude != null
    ? `${Number(it.latitude).toFixed(5)}, ${Number(it.longitude).toFixed(5)}` : "ไม่มีพิกัด";
  qs("qc-meta").textContent = `${it.category || "-"} · ${coords}`;
  const box = qs("qc-claim");
  if (isMine()) { box.innerHTML = `<p class="muted">รับงานแล้ว</p>`; return; }
  if (!it.claimed_by_user_id) {
    box.innerHTML = `<button type="button" class="primary" data-claim="claim">รับงานนี้</button>`;
  } else {
    box.innerHTML = `<p class="muted">รับงานโดย ${esc(claimHolderLabel())}</p>
      <button type="button" class="fail" data-claim="takeover">Take over</button>`;
  }
}

function renderImages() {
  const sel = state.assets.filter(isSelected).length;
  qs("qc-img-count").textContent = `เลือก ${sel}/${state.maxRefs}`;
  const mine = isMine();
  qs("qc-images").innerHTML = state.assets.length ? state.assets.map((a) => {
    const on = isSelected(a);
    const src = sanitizeUrl(a.preview_url || a.url || a.public_url || "");
    return `<div class="bulk-merge-card" data-ref-card="${esc(refIdOf(a))}" role="button"
      style="padding:4px;min-width:0;position:relative;cursor:pointer;${on ? "border-color:var(--accent);border-width:3px;" : ""}${mine ? "" : "opacity:.6;"}">
      ${src ? `<img src="${esc(src)}" alt="" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;display:block" />` : `<p class="muted">ไม่มีภาพ</p>`}
      ${on ? `<span style="position:absolute;top:8px;right:8px;background:var(--accent);color:#fff;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:700">✓</span>` : ""}
    </div>`;
  }).join("") : `<p class="muted">ยังไม่มีรูป</p>`;
}

const BLOCK_TYPE_LABEL = {
  fact: "ข้อเท็จจริง",
  mention: "ข้อความอ้างอิง",
  review_snippet: "รีวิวย่อ",
  social_proof: "สัญญาณความนิยม",
  editor_note: "บันทึกเพิ่มเติม",
  media: "สื่อ",
};
function renderEvidence() {
  const activeCount = state.evidence.filter((e) => activeContext(e.id)).length;
  qs("qc-ev-count").textContent = `เลือก ${activeCount}/${state.evidence.length}`;
  const mine = isMine();
  qs("qc-evidence").innerHTML = state.evidence.length ? state.evidence.map((e) => {
    const ctx = activeContext(e.id);
    const on = Boolean(ctx);
    const val = compactText(evidenceValue(e));
    const body = val.length > 120
      ? `<details style="margin-top:4px"><summary class="bulk-merge-meta" style="overflow-wrap:anywhere;white-space:normal">${esc(val.slice(0, 120))}…</summary><div class="bulk-merge-meta">${esc(val)}</div></details>`
      : `<div class="bulk-merge-meta" style="margin-top:4px">${esc(val || "-")}</div>`;
    return `<div class="bulk-merge-card" data-ev-card="${Number(e.id)}" data-ctx-id="${on ? Number(ctx.id) : ""}"
      style="padding:8px 10px;min-width:0;overflow-wrap:anywhere;${on ? "border-color:var(--accent);border-width:2px;" : ""}${mine ? "" : "opacity:.6;"}">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px">
        <div class="bulk-merge-preview" style="margin-top:0"><span>${esc(BLOCK_TYPE_LABEL[e.block_type] || e.block_type || "-")}</span><span>${esc(e.source_type || "-")}</span></div>
        <button type="button" class="${on ? "primary" : "utility-action"}" data-ev-toggle="1" ${mine ? "" : "disabled"}
          style="flex:none;padding:4px 10px;font-size:12px">${on ? "✓ เลือกแล้ว" : "เลือก"}</button>
      </div>
      ${body}
    </div>`;
  }).join("") : `<p class="muted">ยังไม่มีข้อมูลอ้างอิง</p>`;
}

function toDisplayList(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}
function hasApprovedContextForAgent() {
  return (Array.isArray(state.contexts) ? state.contexts : []).some((row) => {
    if (String(row?.status || "") !== "active") return false;
    const text = String(row?.selected_text || "").trim();
    const list = toDisplayList(row?.selected_list_json || row?.selected_list);
    return Boolean(text) || row?.selected_numeric != null || list.length > 0;
  });
}
function blockers() {
  const it = state.item || {};
  const out = [];
  if (!String(it.title || "").trim()) out.push("ต้องมีชื่อเรื่อง");
  if (!hasApprovedContextForAgent()) out.push("ต้องเลือกข้อมูลส่งให้ Agent อย่างน้อย 1 รายการ");
  const hasRef = Boolean(String(it.source_url || "").trim() || String(it.map_url || "").trim()
    || String(it.google_place_id || "").trim() || (it.latitude != null && it.longitude != null));
  if (!hasRef) out.push("ต้องมีลิงก์ แผนที่ หรือพิกัดอย่างน้อย 1 อย่าง");
  if (!isMine()) out.push("ต้องรับงานก่อน");
  return out;
}
function renderGuard() {
  const ps = String(state.item?.production_state || "").trim().toLowerCase();
  const generated = ps === "generated";
  qs("qc-run").classList.toggle("hidden", generated);
  qs("qc-start-field").classList.toggle("hidden", !generated);
  if (generated) {
    qs("qc-guard").textContent = isMine() ? "Agent ทำ field pack แล้ว — พร้อมออกไปทำงาน" : "ต้องรับงานก่อน";
    qs("qc-start-field").disabled = !isMine();
    return;
  }
  const b = blockers();
  qs("qc-guard").textContent = b.length ? `ยังส่งไม่ได้: ${b.join(" / ")}` : "พร้อมส่งให้ Agent";
  qs("qc-run").disabled = b.length > 0;
}
function renderAll() { renderHead(); renderImages(); renderEvidence(); renderGuard(); }

async function runBusy(label, fn) {
  if (state.busy) return;
  state.busy = true;
  setBanner(label, "loading");
  try { await fn(); } catch (e) { setBanner(e.message, "error"); } finally { state.busy = false; }
}

async function approveEvidence(e) {
  const inactive = inactiveContext(e.id);
  if (inactive) {
    await api(`/api/items/${itemId}/approved-context/${Number(inactive.id)}`, { method: "PATCH", body: JSON.stringify({ status: "active" }) });
    return;
  }
  const payload = {
    evidence_block_id: e.id,
    context_type: e.block_type || "fact",
    selected_text: e.text_value || "",
    selected_numeric: e.numeric_value ?? null,
    selected_list: Array.isArray(e.list_value_json) ? e.list_value_json : [],
    note: "อนุมัติจากหน้า Clean",
    status: "active",
  };
  await api(`/api/items/${itemId}/approved-context`, { method: "POST", body: JSON.stringify(payload) });
}

function wire() {
  qs("qc-back-quick").addEventListener("click", () => { location.href = `/quick-add.html?item_id=${itemId}`; });
  qs("qc-open-full").addEventListener("click", () => { location.href = `/clean-item.html?id=${itemId}`; });
  qs("qc-open-editor").addEventListener("click", () => { location.href = `/item-editor.html?id=${itemId}`; });

  qs("qc-claim").addEventListener("click", (ev) => {
    const t = ev.target.closest("button[data-claim]"); if (!t) return;
    const takeover = t.dataset.claim === "takeover";
    runBusy(takeover ? "กำลัง take over..." : "กำลังรับงาน...", async () => {
      const r = await api(`/api/items/${itemId}/${takeover ? "takeover" : "claim"}`, {
        method: "POST", body: JSON.stringify(takeover ? { confirm: true } : {}),
      });
      state.item = r?.item || await api(`/api/items/${itemId}`);
      renderAll();
      setBanner("รับงานแล้ว", "success");
    });
  });

  qs("qc-images").addEventListener("click", (ev) => {
    const card = ev.target.closest("[data-ref-card]"); if (!card) return;
    if (!isMine()) { setBanner("ต้องรับงานก่อน", "error"); return; }
    const refId = card.dataset.refCard;
    const a = state.assets.find((x) => String(refIdOf(x)) === refId); if (!a) return;
    const next = !isSelected(a);
    if (next && state.assets.filter(isSelected).length >= state.maxRefs) {
      setBanner(`เลือกรูปได้สูงสุด ${state.maxRefs} รูป`, "error"); return;
    }
    runBusy("กำลังบันทึก...", async () => {
      await api(`/api/items/${itemId}/reference-media/${encodeURIComponent(refId)}/selected`, {
        method: "PATCH", body: JSON.stringify({ selected: next }),
      });
      await loadAssets(); renderImages(); setBanner("", "");
    });
  });

  qs("qc-evidence").addEventListener("click", (ev) => {
    const btn = ev.target.closest("button[data-ev-toggle]"); if (!btn || btn.disabled) return;
    const card = btn.closest("[data-ev-card]"); if (!card) return;
    if (!isMine()) { setBanner("ต้องรับงานก่อน", "error"); return; }
    const ctxId = Number(card.dataset.ctxId || 0);
    if (ctxId) {
      runBusy("กำลังบันทึก...", async () => {
        await api(`/api/items/${itemId}/approved-context/${ctxId}`, { method: "PATCH", body: JSON.stringify({ status: "inactive" }) });
        await loadEvidence(); renderEvidence(); renderGuard(); setBanner("", "");
      });
      return;
    }
    const e = state.evidence.find((x) => Number(x.id) === Number(card.dataset.evCard)); if (!e) return;
    runBusy("กำลังบันทึก...", async () => {
      await approveEvidence(e);
      await loadEvidence(); renderEvidence(); renderGuard(); setBanner("", "");
    });
  });

  qs("qc-select-all").addEventListener("click", () => {
    if (!isMine()) { setBanner("ต้องรับงานก่อน", "error"); return; }
    runBusy("กำลังเลือกทั้งหมด...", async () => {
      for (const e of state.evidence) {
        if (!activeContext(e.id)) await approveEvidence(e);
      }
      await loadEvidence(); renderEvidence(); renderGuard();
      setBanner("เลือกทั้งหมดแล้ว", "success");
    });
  });

  qs("qc-run").addEventListener("click", () => {
    const b = blockers();
    if (b.length) { setBanner(b.join(" / "), "error"); return; }
    runBusy("กำลังส่งให้ Agent...", async () => {
      if (String(state.item?.production_state || "").trim().toLowerCase() === "collected") {
        await api(`/api/items/${itemId}`, {
          method: "PUT",
          body: JSON.stringify({ id: itemId, workflow_action: "mark_cleaned" }),
        });
        state.item = await api(`/api/items/${itemId}`);
      }
      await api(`/api/items/${itemId}/draft-input-preview?snapshot=1`);
      await api("/api/run/ai-draft", {
        method: "POST",
        body: JSON.stringify({ mode: "ai", allowFallback: false, content_item_id: itemId }),
      });
      setBanner("ส่งให้ Agent แล้ว — รอผล field pack", "success");
      qs("qc-run").disabled = true;
      qs("qc-open-editor").classList.remove("hidden");
      state.item = await api(`/api/items/${itemId}`);
      renderGuard();
    });
  });

  qs("qc-start-field").addEventListener("click", () => {
    if (!isMine()) { setBanner("ต้องรับงานก่อน", "error"); return; }
    runBusy("กำลังเตรียมงานหน้างาน...", async () => {
      try {
        const r = await api("/api/quick/start-field", { method: "POST", body: JSON.stringify({ item_id: itemId }) });
        if (r?.assignment_id && r?.field_url) { location.href = r.field_url; return; }
        throw new Error("ไม่ได้ข้อมูลงานกลับมา");
      } finally {
        state.item = await api(`/api/items/${itemId}`).catch(() => state.item);
        renderGuard();
      }
    });
  });
}

(async () => {
  try {
    const user = await initAuthBox({ statusId: "qc-auth-status", bannerId: "qc-status", allowRoles: ["owner", "admin"] });
    if (!user) return;
    state.user = user;
    if (!itemId) throw new Error("ไม่มี item id");
    wire();
    state.item = await api(`/api/items/${itemId}`);
    await loadAssets();
    await loadEvidence();
    renderAll();
  } catch (e) { setBanner(e.message, "error"); }
})();
