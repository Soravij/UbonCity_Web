import { initAuthBox } from "./auth-box.js";
import {
  getFieldPackPromptGroups,
  buildFieldAnswerPayload,
  answerLookup,
  sanitizeUrl,
  getPackList,
  api,
  buildAssignmentRequestedCheckReturnSectionHtml,
  buildAssignmentCaptureSlotKey,
  createAssignmentSyncBatchId,
  uploadAssignmentSubmissionFiles,
  getAssignmentAssetSlotTypeKeyFromAsset,
  getCurationReturnPayload,
  FIELD_WORK_SUBMITTABLE_STATES,
  buildFieldWorkSubmitBody,
} from "./field-work-core.js";

function qs(id) {
  return document.getElementById(id);
}

function esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function setBanner(text, kind = "") {
  const el = qs("fw-status"); if (!el) return;
  el.textContent = text || "";
  el.className = `result-banner${kind ? ` is-${kind}` : ""}${text ? "" : " hidden"}`;
}

const assignmentId = Number(new URLSearchParams(location.search).get("assignment_id") || 0);
const STATE_LABEL = { assigned: "รอเริ่ม", in_progress: "กำลังทำ", revision_requested: "ต้องแก้" };
const state = { job: null, fieldPack: null, groups: { mustVerify: [], mustCapture: [], mustAsk: [] }, handoffPackage: null, assets: [], saveTimer: 0, lastSaved: "" };
const LOCAL_KEY = () => `fw-draft-${assignmentId}`;
const CURATION_KEY = () => `fw-curation-${assignmentId}`;
const uploadingSlotKeys = new Set();
let submitting = false;
let submitted = false;
let submitBtn = null;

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
      <div class="bulk-merge-title"><span data-check></span>${esc(p)}</div>
      <textarea data-group="${esc(group)}" data-prompt="${esc(p)}" rows="2" style="margin-top:6px;font:inherit;min-height:0;resize:none;overflow:hidden">${esc(lookup.get(`${group}::${p}`) || "")}</textarea>
    </div>`).join("") : `<p class="muted">ไม่มี</p>`;
}

function autoGrow(t) { t.style.height = "auto"; t.style.height = `${t.scrollHeight}px`; }

function renderBrief(job, f) {
  const lat = job.latitude, lng = job.longitude;
  const rows = [
    ["สรุปโจทย์", f.editor_summary || f.ai_summary || ""],
    ["มุมเล่าเรื่อง", f.story_angle || ""],
    ["หมายเหตุหน้างาน", f.field_notes || ""],
    ["Hook", f.social_hook || ""],
    ["แนวทาง Caption", f.social_caption_angle || ""],
    ["ช็อตที่ควรเน้น", getPackList(f, "social_shot_emphasis", "")],
    ["ประเด็นที่พูดหน้ากล้อง", getPackList(f, "social_on_camera_points", "")],
    ["พิกัด", lat != null && lng != null ? `${lat}, ${lng}` : ""],
    ["กำหนดส่ง", job.due_at ? fmtDate(job.due_at) : ""],
    ["หมายเหตุผู้มอบหมาย", job.note || ""],
  ].filter(([, v]) => (Array.isArray(v) ? v.length : String(v).trim()));
  qs("fw-summary").innerHTML = rows.length ? rows.map(([k, v]) => `<p style="overflow-wrap:anywhere"><strong>${esc(k)}</strong><br>${
    Array.isArray(v) ? v.map((x) => `• ${esc(x)}`).join("<br>") : esc(v)}</p>`).join("") : `<p class="muted">ยังไม่มีบทสรุปงาน</p>`;
  const hints = (Array.isArray(f.media_hints) ? f.media_hints : []).filter((h) => Number(h?.selected) === 1 && sanitizeUrl(h?.url));
  qs("fw-hints").innerHTML = hints.map((h) => {
    const u = esc(sanitizeUrl(h.url));
    return `<a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="${esc(h.caption || "")}" loading="lazy" style="width:100%;border-radius:8px"></a>`;
  }).join("");
}

// --- Curation (CTA + taxonomy requested checks), rendered via field-work-core.js's
// copy of app.js's Assignment Work Curation renderer. ---

function loadCurationLocalDraft() {
  try { return JSON.parse(localStorage.getItem(CURATION_KEY()) || "null"); } catch { return null; }
}
function writeCurationLocalDraft(draft) {
  try { localStorage.setItem(CURATION_KEY(), JSON.stringify(draft)); } catch {}
}

async function loadHandoffPackage(job) {
  if (job?.handoff_package_json && typeof job.handoff_package_json === "object") {
    return job.handoff_package_json;
  }
  try {
    const r = await api(`/api/assignments/${assignmentId}/handoff-source`);
    return (r?.handoff?.handoff_package_json && typeof r.handoff.handoff_package_json === "object")
      ? r.handoff.handoff_package_json
      : null;
  } catch {
    return null;
  }
}

function renderCuration(handoffPackage, draft) {
  qs("assignment-submission-requested-checks-fields").innerHTML = buildAssignmentRequestedCheckReturnSectionHtml(state.job, handoffPackage, draft)
    || `<p class="muted">ไม่มีรายการให้ตรวจ</p>`;
}

function readCurationDraftFromDom() {
  const requested_check_returns = {};
  document.querySelectorAll("#assignment-submission-requested-checks-fields [data-requested-check-row]").forEach((rowEl) => {
    const returnKey = rowEl.getAttribute("data-requested-check-return-key") || "";
    if (!returnKey) return;
    const answerType = rowEl.getAttribute("data-requested-check-answer-type") || "text";
    const checked = rowEl.querySelector("[data-requested-check-field='checked']")?.checked === true;
    const conditionNote = rowEl.querySelector("[data-requested-check-field='condition_note']")?.value || "";
    let value;
    if (answerType === "number_with_unit") {
      value = {
        number: rowEl.querySelector("[data-requested-check-field='value-number']")?.value || "",
        unit: rowEl.querySelector("[data-requested-check-field='value-unit']")?.value || "",
      };
    } else if (answerType === "multi_select") {
      const raw = rowEl.querySelector("[data-requested-check-field='value']")?.value || "";
      value = raw.split("\n").map((v) => v.trim()).filter(Boolean);
    } else {
      const field = rowEl.querySelector("[data-requested-check-field='value']");
      value = field ? field.value : "";
    }
    requested_check_returns[returnKey] = { checked, value, condition_note: conditionNote, answer_type: answerType };
  });
  return { requested_check_returns };
}

function updateCurationCount() {
  const rows = Array.from(document.querySelectorAll("#assignment-submission-requested-checks-fields [data-requested-check-row]"));
  const done = rows.filter((r) => r.querySelector("[data-requested-check-field='checked']")?.checked === true).length;
  const el = qs("fw-curation-count");
  if (el) el.textContent = `${done}/${rows.length}`;
  return { done, total: rows.length };
}

function persistCurationDraft() {
  writeCurationLocalDraft(readCurationDraftFromDom());
  updateCurationCount();
}

// --- Capture / upload, one file-picker per brief shot. ---

function captureSlotsForItem(item, index) {
  const itemOrder = Number.isFinite(Number(item?.item_order)) ? Number(item.item_order) : index;
  const captureType = ["photo", "video", "both"].includes(item?.capture_type) ? item.capture_type : "photo";
  const prompt = item?.item_text || "";
  if (captureType === "both") {
    return [
      { mediaType: "image", accept: "image/*", label: "เลือกรูป", slotKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType: "image", captureType }) },
      { mediaType: "video", accept: "video/*", label: "เลือกวิดีโอ", slotKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType: "video", captureType }) },
    ];
  }
  const mediaType = captureType === "video" ? "video" : "image";
  return [{
    mediaType,
    accept: mediaType === "video" ? "video/*" : "image/*",
    label: mediaType === "video" ? "เลือกวิดีโอ" : "เลือกรูป",
    slotKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType, captureType }),
  }];
}

function assetsForSlotKeys(slotKeys) {
  return (state.assets || []).filter((a) => {
    const key = getAssignmentAssetSlotTypeKeyFromAsset(a);
    return key && slotKeys.includes(key.split("|")[0]);
  });
}

function renderCapture() {
  const items = state.groups.mustCapture;
  qs("fw-capture").innerHTML = items.length ? items.map((c, i) => {
    const slots = captureSlotsForItem(c, i);
    return `
    <div class="bulk-merge-card" style="min-width:0;overflow-wrap:anywhere" data-capture-card="${i}">
      <div class="bulk-merge-title">${i + 1}. ${esc(c.item_text)}</div>
      <div class="toolbar" style="margin-top:8px">
        ${slots.map((s) => `
          <label class="utility-action" style="cursor:pointer">${esc(s.label)}
            <input type="file" multiple accept="${esc(s.accept)}" data-capture-input data-slot-key="${esc(s.slotKey)}" style="display:none" />
          </label>`).join("")}
      </div>
      <p class="muted" data-capture-status></p>
      <div class="bulk-merge-list" data-capture-thumbs style="margin-top:8px;grid-template-columns:repeat(auto-fill,minmax(100px,1fr))"></div>
    </div>`;
  }).join("") : `<p class="muted">ไม่มี</p>`;
  renderCaptureThumbs();
}

function renderCaptureThumbs() {
  document.querySelectorAll("[data-capture-card]").forEach((card) => {
    const index = Number(card.dataset.captureCard);
    const item = state.groups.mustCapture[index];
    if (!item) return;
    const slotKeys = captureSlotsForItem(item, index).map((s) => s.slotKey);
    const thumbs = assetsForSlotKeys(slotKeys);
    const container = card.querySelector("[data-capture-thumbs]");
    if (!container) return;
    container.innerHTML = thumbs.map((a) => {
      const isVideo = String(a.mime_type || "").trim().toLowerCase().startsWith("video/");
      const src = sanitizeUrl(a.public_url || "");
      return `<div class="bulk-merge-card" style="padding:4px;min-width:0">
        ${isVideo
          ? `<p class="muted" style="overflow-wrap:anywhere;margin:0">${esc(a.file_name || "วิดีโอ")}</p>`
          : (src ? `<img src="${esc(src)}" alt="" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:8px;display:block" />` : `<p class="muted">ไม่มีภาพ</p>`)}
      </div>`;
    }).join("");
  });
}

function updateCaptureCount() {
  const items = state.groups.mustCapture;
  const done = items.filter((c, i) => assetsForSlotKeys(captureSlotsForItem(c, i).map((s) => s.slotKey)).length > 0).length;
  const el = qs("fw-capture-count");
  if (el) el.textContent = `${done}/${items.length}`;
  return { done, total: items.length };
}

async function refreshAssets() {
  let ok = true;
  try {
    const rows = await api(`/api/assets?assignment_id=${assignmentId}`);
    state.assets = Array.isArray(rows) ? rows : [];
  } catch {
    state.assets = state.assets || [];
    ok = false;
  }
  renderCaptureThumbs();
  updateCaptureCount();
  return ok;
}

async function handleCaptureFiles(input) {
  const files = Array.from(input.files || []);
  if (!files.length) return;
  const slotKey = input.dataset.slotKey || "";
  if (uploadingSlotKeys.has(slotKey)) {
    input.value = "";
    return;
  }
  const card = input.closest("[data-capture-card]");
  const statusEl = card?.querySelector("[data-capture-status]");
  const index = Number(card?.dataset.captureCard);
  const item = Number.isFinite(index) ? state.groups.mustCapture[index] : null;
  const hasExisting = assetsForSlotKeys([slotKey]).length > 0;
  if (hasExisting && !window.confirm("อัปใหม่จะแทนไฟล์เดิมของช็อตนี้")) {
    input.value = "";
    return;
  }
  uploadingSlotKeys.add(slotKey);
  input.disabled = true;
  const syncBatchId = createAssignmentSyncBatchId(assignmentId);
  const fileQueue = files.map((file) => ({ file, slug: slotKey, prompt: item?.item_text || "" }));
  if (statusEl) statusEl.textContent = `กำลังอัป 0/${files.length} · 0%`;
  try {
    await uploadAssignmentSubmissionFiles(assignmentId, fileQueue, {
      syncBatchId,
      onProgress: ({ done, total, pct }) => {
        if (statusEl) statusEl.textContent = `กำลังอัป ${done + 1}/${total} · ${pct}%`;
      },
    });
    if (statusEl) statusEl.textContent = `อัปแล้ว ${files.length}/${files.length} · 100%`;
    await refreshAssets();
  } catch (e) {
    if (statusEl) statusEl.textContent = `อัปโหลดไม่สำเร็จ: ${e.message}`;
  } finally {
    uploadingSlotKeys.delete(slotKey);
    input.disabled = false;
    input.value = "";
  }
}

function updateProgress() {
  const count = (group) => {
    const els = Array.from(document.querySelectorAll("textarea[data-group]")).filter((t) => t.dataset.group === group);
    els.forEach((t) => { const c = t.closest(".bulk-merge-card")?.querySelector("[data-check]"); if (c) c.textContent = t.value.trim() ? "✓ " : ""; });
    return { done: els.filter((t) => t.value.trim()).length, total: els.length };
  };
  const v = count("verified_answers"), a = count("question_answers");
  const cap = updateCaptureCount();
  qs("fw-verify-count").textContent = `${v.done}/${v.total}`;
  qs("fw-ask-count").textContent = `${a.done}/${a.total}`;
  qs("fw-progress").textContent = `ตอบ ${v.done + a.done}/${v.total + a.total} · ถ่าย ${cap.done}/${cap.total}`;
  return { v, a, cap };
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
  if (submitted) return;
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
function scheduleSave() { if (submitted || submitting) return; clearTimeout(state.saveTimer); state.saveTimer = setTimeout(saveDraft, 1000); }

async function submitWork() {
  if (submitting || submitted) return;
  submitting = true;
  if (submitBtn) submitBtn.disabled = true;
  try {
    const p = updateProgress();
    const answered = p.v.done + p.a.done;
    const answeredTotal = p.v.total + p.a.total;
    if (answered < answeredTotal || p.cap.done < p.cap.total) {
      setBanner(`ยังตอบ/ถ่ายไม่ครบ (ตอบ ${answered}/${answeredTotal} · ถ่าย ${p.cap.done}/${p.cap.total})`, "error");
      return;
    }
    if (!confirm("ส่งงานแล้วจะแก้ไม่ได้ จนกว่าจะถูกส่งกลับมาให้แก้ ยืนยันส่ง?")) return;
    clearTimeout(state.saveTimer);
    await saveDraft();
    if (!(await refreshAssets())) {
      setBanner("โหลดรายการไฟล์ไม่สำเร็จ กรุณาลองส่งใหม่อีกครั้ง", "error");
      return;
    }
    const { body, error } = buildFieldWorkSubmitBody({
      jobState: state.job.state,
      articlePayload: readPayload(),
      assets: state.assets,
      mustCapture: state.groups.mustCapture,
      curation: getCurationReturnPayload(assignmentId, state.handoffPackage),
    });
    if (error) { setBanner(error, "error"); return; }
    await api(`/api/assignments/${assignmentId}/submissions`, { method: "POST", body: JSON.stringify(body) });
    submitted = true;
    localStorage.removeItem(LOCAL_KEY());
    localStorage.removeItem(CURATION_KEY());
    setBanner("ส่งงานแล้ว", "success");
    location.href = "/field-work.html";
  } catch (e) {
    setBanner(e?.message || "ส่งงานไม่สำเร็จ", "error");
  } finally {
    submitting = false;
    if (!submitted && submitBtn) submitBtn.disabled = false;
  }
}

async function loadJob() {
  qs("fw-job").classList.remove("hidden");
  const r = await api("/api/field-work/mine");
  const job = (Array.isArray(r?.assignments) ? r.assignments : []).find((a) => Number(a.id) === assignmentId);
  if (!job) throw new Error("ไม่พบงานนี้ในรายการงานของคุณ");
  state.job = job;
  qs("fw-title").textContent = job.item_title || `#${job.content_item_id}`;
  qs("fw-meta").textContent = [STATE_LABEL[job.state] || job.state, job.item_category, job.due_at ? `ส่ง ${fmtDate(job.due_at)}` : ""].filter(Boolean).join(" · ");
  qs("fw-nav").classList.toggle("hidden", !job.map_url);
  qs("fw-submit")?.classList.toggle("hidden", !FIELD_WORK_SUBMITTABLE_STATES.includes(job.state));

  const fp = await api(`/api/items/${Number(job.content_item_id)}/field-pack/current`);
  state.fieldPack = fp?.field_pack || null;
  state.groups = getFieldPackPromptGroups(state.fieldPack);
  const f = state.fieldPack || {};
  renderBrief(job, f);

  state.handoffPackage = await loadHandoffPackage(job);
  renderCuration(state.handoffPackage, loadCurationLocalDraft());
  updateCurationCount();

  renderCapture();
  await refreshAssets();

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
  qs("fw-additional").value = String(draft?.additional_text || "");
  state.lastSaved = useLocal ? "" : JSON.stringify(readPayload());
  if (useLocal) {
    qs("fw-draft-status").textContent = "ใช้ร่างที่เก็บในเครื่อง กำลังบันทึกขึ้นระบบ";
    scheduleSave();
  }
  const p = updateProgress();
  const started = p.v.done + p.a.done > 0 || qs("fw-additional").value.trim();
  qs("fw-brief-sec").open = !started;
  if (started) {
    const first = [["fw-verify-sec", p.v], ["fw-ask-sec", p.a], ["fw-capture-sec", p.cap]].find(([, x]) => x.done < x.total);
    if (first) qs(first[0]).open = true;
  }
  document.querySelectorAll("#fw-job textarea").forEach(autoGrow);
}

function wire() {
  qs("fw-list").addEventListener("click", (ev) => {
    const t = ev.target.closest("button"); if (!t) return;
    if (t.dataset.open) location.href = `/field-work.html?assignment_id=${t.dataset.open}`;
    else if (t.dataset.nav) window.open(t.dataset.nav, "_blank", "noopener");
  });
  qs("fw-back").addEventListener("click", () => { location.href = "/field-work.html"; });
  qs("fw-nav").addEventListener("click", () => { if (state.job?.map_url) window.open(state.job.map_url, "_blank", "noopener"); });
  submitBtn = qs("fw-submit");
  submitBtn?.addEventListener("click", submitWork);
  qs("fw-job").addEventListener("input", (ev) => {
    if (ev.target.matches("textarea[data-group]")) { autoGrow(ev.target); updateProgress(); scheduleSave(); }
    else if (ev.target.closest("#assignment-submission-requested-checks-fields")) { persistCurationDraft(); }
  });
  qs("fw-job").addEventListener("change", (ev) => {
    const captureInput = ev.target.closest("[data-capture-input]");
    if (captureInput) { handleCaptureFiles(captureInput); return; }
    const checkbox = ev.target.closest("[data-requested-check-field='checked']");
    if (checkbox) {
      const row = checkbox.closest("[data-requested-check-row]");
      row?.querySelectorAll("[data-requested-check-field]").forEach((el) => {
        if (el !== checkbox) el.disabled = !checkbox.checked;
      });
    }
    if (ev.target.closest("#assignment-submission-requested-checks-fields")) persistCurationDraft();
  });
  document.querySelectorAll("#fw-job details").forEach((d) => d.addEventListener("toggle", () => d.querySelectorAll("textarea").forEach(autoGrow)));
  window.addEventListener("pagehide", () => { if (submitted) return; if (assignmentId) saveDraft({ keepalive: true }); });
}

(async () => {
  try {
    const user = await initAuthBox({ statusId: "fw-auth-status", bannerId: "fw-status", allowRoles: ["owner", "admin", "user", "freelance"] });
    if (!user) return;
    wire();
    if (assignmentId) await loadJob(); else await loadList();
  } catch (e) { setBanner(e.message, "error"); }
})();
