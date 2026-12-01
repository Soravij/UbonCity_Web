import { initAuthBox } from "./auth-box.js";
import { getFieldPackPromptGroups, buildFieldAnswerPayload, answerLookup } from "./field-work-core.js";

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

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function setBanner(text, kind = "") {
  const el = qs("fw-status"); if (!el) return;
  el.textContent = text || "";
  el.className = `result-banner${kind ? ` is-${kind}` : ""}${text ? "" : " hidden"}`;
}

const assignmentId = Number(new URLSearchParams(location.search).get("assignment_id") || 0);
const STATE_LABEL = { assigned: "รอเริ่ม", in_progress: "กำลังทำ", revision_requested: "ต้องแก้" };
const state = { job: null, fieldPack: null, groups: { mustVerify: [], mustCapture: [], mustAsk: [] }, saveTimer: 0, lastSaved: "" };
const LOCAL_KEY = () => `fw-draft-${assignmentId}`;

function fmtDate(v) { if (!v) return ""; const d = new Date(v); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("th-TH"); }

async function loadList() {
  qs("fw-list-section").classList.remove("hidden");
  const r = await api("/api/field-work/mine");
  const rows = Array.isArray(r?.assignments) ? r.assignments : [];
  qs("fw-list").innerHTML = rows.length ? rows.map((a) => `
    <div class="bulk-merge-card">
      <div class="bulk-merge-title">${esc(a.item_title || `#${Number(a.content_item_id)}`)}</div>
      <div class="bulk-merge-preview">
        <span>${esc(STATE_LABEL[a.state] || a.state || "-")}</span>
        ${a.item_category ? `<span>${esc(a.item_category)}</span>` : ""}
        ${a.due_at ? `<span>ส่ง ${esc(fmtDate(a.due_at))}</span>` : ""}
      </div>
      <div class="toolbar" style="margin-top:8px">
        <button type="button" class="primary" data-open="${Number(a.id)}">เปิดงาน</button>
        ${a.map_url ? `<button type="button" class="utility-action" data-nav="${esc(a.map_url)}">นำทาง</button>` : ""}
      </div>
    </div>`).join("") : `<p class="muted">ยังไม่มีงานที่ต้องทำ</p>`;
}

function promptCards(group, prompts, lookup) {
  return prompts.length ? prompts.map((p) => `
    <div class="bulk-merge-card" style="min-width:0;overflow-wrap:anywhere">
      <div class="bulk-merge-title">${esc(p)}</div>
      <textarea data-group="${esc(group)}" data-prompt="${esc(p)}" style="margin-top:6px">${esc(lookup.get(`${group}::${p}`) || "")}</textarea>
    </div>`).join("") : `<p class="muted">ไม่มี</p>`;
}

function readPayload() {
  const readAnswer = (group, prompt) => {
    const el = Array.from(document.querySelectorAll("textarea[data-group]"))
      .find((t) => t.dataset.group === group && t.dataset.prompt === prompt);
    return el ? el.value : "";
  };
  return buildFieldAnswerPayload(state.groups, readAnswer, qs("fw-additional").value);
}

function writeLocal(payload, synced) {
  try { localStorage.setItem(LOCAL_KEY(), JSON.stringify({ at: Date.now(), synced, payload })); } catch {}
}
async function saveDraft(opts = {}) {
  const payload = readPayload();
  const text = JSON.stringify(payload);
  if (text === state.lastSaved) return;
  writeLocal(payload, false);
  try {
    await api(`/api/assignments/${assignmentId}/draft`, { method: "PUT", keepalive: Boolean(opts.keepalive), body: JSON.stringify({ article_payload_json: payload }) });
    state.lastSaved = text;
    writeLocal(payload, true);
    qs("fw-draft-status").textContent = `บันทึกร่างแล้ว ${new Date().toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })}`;
  } catch (e) {
    qs("fw-draft-status").textContent = `ยังบันทึกขึ้นระบบไม่ได้ (เก็บไว้ในเครื่องแล้ว): ${e.message}`;
  }
}
function scheduleSave() { clearTimeout(state.saveTimer); state.saveTimer = setTimeout(saveDraft, 1000); }

async function loadJob() {
  qs("fw-job").classList.remove("hidden");
  const r = await api("/api/field-work/mine");
  const job = (Array.isArray(r?.assignments) ? r.assignments : []).find((a) => Number(a.id) === assignmentId);
  if (!job) throw new Error("ไม่พบงานนี้ในรายการงานของคุณ");
  state.job = job;
  qs("fw-title").textContent = job.item_title || `#${job.content_item_id}`;
  qs("fw-meta").textContent = [STATE_LABEL[job.state] || job.state, job.item_category, job.due_at ? `ส่ง ${fmtDate(job.due_at)}` : ""].filter(Boolean).join(" · ");
  qs("fw-nav").classList.toggle("hidden", !job.map_url);

  const fp = await api(`/api/items/${Number(job.content_item_id)}/field-pack/current`);
  state.fieldPack = fp?.field_pack || null;
  state.groups = getFieldPackPromptGroups(state.fieldPack);
  const f = state.fieldPack || {};
  const summary = [f.editor_summary || f.ai_summary || "", f.social_hook ? `ไอเดียเปิดคลิป: ${f.social_hook}` : "", f.social_caption_angle ? `มุมแคปชัน: ${f.social_caption_angle}` : ""].filter(Boolean);
  qs("fw-summary").innerHTML = summary.length ? summary.map((s) => `<p>${esc(s)}</p>`).join("") : `<p class="muted">ยังไม่มีสรุปงาน</p>`;

  let draft = null;
  try {
    const d = await api(`/api/assignments/${assignmentId}/draft`);
    const raw = d?.draft?.article_payload_json;
    draft = typeof raw === "string" ? JSON.parse(raw) : (raw || null);
  } catch {}
  let local = null;
  try { local = JSON.parse(localStorage.getItem(LOCAL_KEY()) || "null"); } catch {}
  const useLocal = Boolean(local?.payload) && (local.synced === false || !draft);
  if (useLocal) draft = local.payload;
  const lookup = answerLookup(draft);
  qs("fw-verify").innerHTML = promptCards("verified_answers", state.groups.mustVerify, lookup);
  qs("fw-ask").innerHTML = promptCards("question_answers", state.groups.mustAsk, lookup);
  qs("fw-capture").innerHTML = state.groups.mustCapture.length ? state.groups.mustCapture.map((c, i) => `
    <div class="bulk-merge-card" style="min-width:0;overflow-wrap:anywhere">
      <div class="bulk-merge-title">${i + 1}. ${esc(c.item_text)}</div>
      <div class="bulk-merge-preview"><span>${esc(c.capture_type === "video" ? "วิดีโอ" : c.capture_type === "both" ? "รูป + วิดีโอ" : "รูป")}</span></div>
    </div>`).join("") : `<p class="muted">ไม่มี</p>`;
  qs("fw-additional").value = String(draft?.additional_text || "");
  state.lastSaved = useLocal ? "" : JSON.stringify(readPayload());
  if (useLocal) {
    qs("fw-draft-status").textContent = "ใช้ร่างที่เก็บในเครื่อง กำลังบันทึกขึ้นระบบ";
    scheduleSave();
  }
}

function wire() {
  qs("fw-list").addEventListener("click", (ev) => {
    const t = ev.target.closest("button"); if (!t) return;
    if (t.dataset.open) location.href = `/field-work.html?assignment_id=${t.dataset.open}`;
    else if (t.dataset.nav) window.open(t.dataset.nav, "_blank", "noopener");
  });
  qs("fw-back").addEventListener("click", () => { location.href = "/field-work.html"; });
  qs("fw-nav").addEventListener("click", () => { if (state.job?.map_url) window.open(state.job.map_url, "_blank", "noopener"); });
  qs("fw-brief").addEventListener("click", () => {
    location.href = `/field-brief.html?id=${Number(state.job?.content_item_id || 0)}&assignment_id=${assignmentId}`;
  });
  qs("fw-job").addEventListener("input", (ev) => { if (ev.target.matches("textarea")) scheduleSave(); });
  window.addEventListener("pagehide", () => { if (assignmentId) saveDraft({ keepalive: true }); });
}

(async () => {
  try {
    const user = await initAuthBox({ statusId: "fw-auth-status", bannerId: "fw-status", allowRoles: ["owner", "admin", "user", "freelance"] });
    if (!user) return;
    wire();
    if (assignmentId) await loadJob(); else await loadList();
  } catch (e) { setBanner(e.message, "error"); }
})();
