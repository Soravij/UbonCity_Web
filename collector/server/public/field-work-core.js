export function getFieldPackPromptGroups(fieldPack = null) {
  const checklists = Array.isArray(fieldPack?.checklists) ? fieldPack.checklists : [];
  return {
    mustVerify: checklists
      .filter((row) => String(row?.checklist_type || "").trim().toLowerCase() === "must_verify_fact")
      .map((row) => String(row?.item_text || "").trim())
      .filter(Boolean),
    mustCapture: checklists
      .filter((row) => String(row?.checklist_type || "").trim().toLowerCase() === "must_capture")
      .map((row, index) => ({
        item_text: String(row?.item_text || "").trim(),
        capture_type: String(row?.capture_type || "").trim().toLowerCase() || "",
        item_order: Number.isFinite(Number(row?.item_order)) ? Number(row.item_order) : index,
      }))
      .filter((row) => Boolean(row.item_text)),
    mustAsk: checklists
      .filter((row) => String(row?.checklist_type || "").trim().toLowerCase() === "must_ask_question")
      .map((row) => String(row?.item_text || "").trim())
      .filter(Boolean),
  };
}

export function buildFieldAnswerPayload(groups, readAnswer, additionalText) {
  const toRows = (group, prompts) => prompts.map((prompt) => ({ prompt, answer: String(readAnswer(group, prompt) || "").trim() }));
  return {
    verified_answers: toRows("verified_answers", groups.mustVerify),
    capture_answers: [],
    question_answers: toRows("question_answers", groups.mustAsk),
    additional_text: String(additionalText || "").trim(),
  };
}

export function answerLookup(payload) {
  const map = new Map();
  for (const group of ["verified_answers", "question_answers"]) {
    for (const row of Array.isArray(payload?.[group]) ? payload[group] : []) {
      const prompt = String(row?.prompt || "").trim();
      if (prompt) map.set(`${group}::${prompt}`, String(row?.answer || ""));
    }
  }
  return map;
}

export function sanitizeUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("/")) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  return "";
}

function listChecklistTexts(items, checklistType) {
  return (Array.isArray(items) ? items : [])
    .filter((row) => String(row?.checklist_type || "").trim() === checklistType)
    .map((row) => String(row?.item_text || "").trim())
    .filter(Boolean);
}

export function getPackList(fieldPack, key, checklistType = "") {
  const direct = fieldPack?.[key];
  if (Array.isArray(direct)) {
    return direct.map((item) => String(item || "").trim()).filter(Boolean);
  }
  const jsonField = fieldPack?.[`${key}_json`];
  if (Array.isArray(jsonField)) {
    return jsonField.map((item) => String(item || "").trim()).filter(Boolean);
  }
  if (checklistType) {
    const fromChecklist = listChecklistTexts(fieldPack?.checklists, checklistType);
    if (fromChecklist.length) return fromChecklist;
  }
  return [];
}

// --- Curation (requested checks) — copied verbatim from app.js, used by field-work.js's
// "Curation" <details> section. See audit notes for 4c for the line numbers in app.js. ---

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeAssignmentRequestedCheckKeyPart(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function buildAssignmentRequestedCheckReturnKey(groupKey, checkKey) {
  const group = normalizeAssignmentRequestedCheckKeyPart(groupKey);
  const key = normalizeAssignmentRequestedCheckKeyPart(checkKey);
  return group && key ? `${group}.${key}` : "";
}

export function formatRequestedCheckSuggestedValue(value, answerType = "text") {
  if (value == null) return "";
  if (answerType === "multi_select" && Array.isArray(value)) return value.join("\n");
  if ((answerType === "boolean" || answerType === "boolean_with_conditions") && typeof value === "boolean") {
    return value ? "true" : "false";
  }
  if (answerType === "number_with_unit" && value && typeof value === "object" && !Array.isArray(value)) {
    return JSON.stringify(value);
  }
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value || "");
}

export function hasAssignmentRequestedCheckMeaningfulSuggestedValue(value, answerType = "text") {
  return hasAssignmentRequestedCheckMeaningfulValue(value, answerType);
}

export function hasAssignmentRequestedCheckMeaningfulValue(value, answerType = "text") {
  const normalized = String(answerType || "text").trim().toLowerCase() || "text";
  if (value == null) return false;
  if (normalized === "multi_select") return Array.isArray(value) && value.some((entry) => String(entry || "").trim());
  if (normalized === "number_with_unit") {
    return Boolean(String(value?.number ?? "").trim() || String(value?.unit ?? "").trim());
  }
  // A yes/no check carries a qualifier string, not a boolean — the tick holds the answer. (A boolean can
  // still arrive on a legacy row, and it is still meaningful.)
  if (normalized === "boolean" || normalized === "boolean_with_conditions") {
    if (typeof value === "boolean") return true;
    return String(value || "").trim().length > 0;
  }
  if (normalized === "note_only") return false;
  return String(formatRequestedCheckSuggestedValue(value, normalized) || "").trim().length > 0;
}

export function isAssignmentCurationRenderableCheck(check) {
  const groupKey = String(check?.group_key || "").trim().toLowerCase();
  const checkKey = String(check?.check_key || check?.key || "").trim().toLowerCase();
  if (groupKey !== "taxonomy") return false;
  if (!checkKey) return false;
  if (checkKey === "category" || checkKey === "subtype" || checkKey === "tags") return false;
  return true;
}

export function resolveAssignmentCurationCheckPlacement(check) {
  if (!isAssignmentCurationRenderableCheck(check)) return "hidden";
  // Required (category-default) checks are mandatory to answer regardless of any AI signal — §7A:
  // "Required taxonomy means the field worker must answer." Folding them behind a collapsed disclosure
  // risks the worker never seeing a question they're obligated to answer.
  if (check?.required === true) return "primary";
  if (hasAssignmentRequestedCheckMeaningfulValue(check?.suggested_value, check?.answer_type)) return "primary";
  // A check the AI activated from approved-context evidence but with nothing to prefill (a plain "yes"
  // with no qualifier) still carries a real signal via its badge — folding it away silently drops the
  // one hint ("AI already looked at this") the worker was supposed to see.
  if (check?.source) return "primary";
  return "additional";
}

export function getAssignmentRequestedCheckGroupsFromHandoffPackage(handoffPackage = null) {
  const requestedChecks = handoffPackage && typeof handoffPackage === "object" && !Array.isArray(handoffPackage)
    ? handoffPackage.requested_checks
    : null;
  const groups = Array.isArray(requestedChecks?.groups) ? requestedChecks.groups : [];
  return groups
    .map((group) => {
      const groupKey = normalizeAssignmentRequestedCheckKeyPart(group?.group_key);
      const groupLabel = String(group?.group_label || "").trim() || groupKey;
      if (!groupKey) return null;
      const checks = Array.isArray(group?.checks) ? group.checks : [];
      const normalizedChecksForGroup = checks
        .map((check) => {
          const checkKey = normalizeAssignmentRequestedCheckKeyPart(check?.key);
          const returnKey = buildAssignmentRequestedCheckReturnKey(groupKey, checkKey);
          if (!returnKey) return null;
          return {
            group_key: groupKey,
            group_label: groupLabel,
            check_key: checkKey,
            return_key: returnKey,
            requested: check?.requested === true,
            required: check?.required === true,
            label: String(check?.label || "").trim(),
            instruction: String(check?.instruction || "").trim(),
            answer_type: String(check?.answer_type || "text").trim().toLowerCase() || "text",
            suggested_value: Object.prototype.hasOwnProperty.call(check || {}, "suggested_value")
              ? check.suggested_value
              : null,
            previous_confirmed_value: Object.prototype.hasOwnProperty.call(check || {}, "previous_confirmed_value")
              ? check.previous_confirmed_value
              : null,
            previous_confirmed_checked: check?.previous_confirmed_checked === true,
            evidence_required: check?.evidence_required === true,
            // Answer schema the taxonomy catalog resolved for this check, frozen into the snapshot:
            // the closed vocabulary a select must choose from, and the prompt for a yes/no qualifier.
            allowed_values: Array.isArray(check?.allowed_values) ? check.allowed_values : null,
            condition_prompt: String(check?.condition_prompt || "").trim(),
            source: check?.source || null,
          };
        })
        .filter(Boolean);
      if (!normalizedChecksForGroup.length) return null;
      return {
        group_key: groupKey,
        group_label: groupLabel,
        checks: normalizedChecksForGroup,
      };
    })
    .filter(Boolean);
}

export function getAssignmentRequestedCheckDefaultValue(answerType = "text") {
  const normalized = String(answerType || "").trim().toLowerCase();
  if (normalized === "multi_select") return [];
  if (normalized === "number_with_unit") return { number: "", unit: "" };
  if (normalized === "note_only") return null;
  // boolean / boolean_with_conditions fall through: their value is the qualifier text, empty by default.
  return "";
}

export function cloneAssignmentRequestedCheckValue(value, answerType = "text") {
  const normalized = String(answerType || "").trim().toLowerCase();
  if (normalized === "multi_select") {
    return Array.isArray(value) ? value.map((entry) => String(entry || "").trim()).filter(Boolean) : [];
  }
  if (normalized === "number_with_unit") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return { number: "", unit: "" };
    return {
      number: value.number == null ? "" : value.number,
      unit: String(value.unit ?? "").trim(),
    };
  }
  // Legacy rows may still hold a real boolean; new ones hold the qualifier text.
  if ((normalized === "boolean" || normalized === "boolean_with_conditions") && typeof value === "boolean") {
    return value;
  }
  if (normalized === "note_only") return null;
  return value == null ? "" : String(value || "");
}

export function areAssignmentRequestedCheckValuesEqual(leftValue, rightValue, answerType = "text") {
  const normalized = String(answerType || "text").trim().toLowerCase() || "text";
  const left = cloneAssignmentRequestedCheckValue(leftValue, normalized);
  const right = cloneAssignmentRequestedCheckValue(rightValue, normalized);
  if (normalized === "multi_select") {
    return JSON.stringify(left) === JSON.stringify(right);
  }
  if (normalized === "number_with_unit") {
    return String(left?.number ?? "") === String(right?.number ?? "")
      && String(left?.unit ?? "") === String(right?.unit ?? "");
  }
  return left === right;
}

export function buildAssignmentRequestedCheckReturnDraftFromHandoffPackage(handoffPackage = null) {
  const groups = getAssignmentRequestedCheckGroupsFromHandoffPackage(handoffPackage);
  const requestedCheckReturns = {};
  groups.forEach((group) => {
    (Array.isArray(group.checks) ? group.checks : []).forEach((check) => {
      const hasSuggestedValue = check.suggested_value != null;
      requestedCheckReturns[check.return_key] = {
        group_key: group.group_key,
        group_label: group.group_label,
        check_key: check.check_key,
        return_key: check.return_key,
        answer_type: check.answer_type,
        // §7A: AI may prefill a suggested value to save the worker typing, but it must never pre-tick
        // the check. Ticking is the human verification act that turns a suggestion into confirmed data.
        // A previously human-confirmed value IS pre-checked: the human already verified it in an earlier round.
        checked: check.previous_confirmed_checked === true,
        value: check.previous_confirmed_checked === true && check.previous_confirmed_value != null
          ? cloneAssignmentRequestedCheckValue(check.previous_confirmed_value, check.answer_type)
          : hasSuggestedValue
            ? cloneAssignmentRequestedCheckValue(check.suggested_value, check.answer_type)
            : getAssignmentRequestedCheckDefaultValue(check.answer_type),
        condition_note: "",
        evidence: "",
        note: "",
        label: check.label,
        instruction: check.instruction,
        suggested_value: check.suggested_value,
        evidence_required: check.evidence_required,
        // Carried on the row so the value input can render the real choices and the right placeholder.
        // buildAssignmentRequestedCheckReturnPayloadFromDraft picks the answer fields explicitly, so
        // this never rides along into the submitted payload.
        allowed_values: check.allowed_values,
        condition_prompt: check.condition_prompt,
        source: check.source,
      };
    });
  });
  return { requested_check_returns: requestedCheckReturns };
}

export function normalizeAssignmentRequestedCheckReturnDraft(draft = null, handoffPackage = null) {
  const base = buildAssignmentRequestedCheckReturnDraftFromHandoffPackage(handoffPackage);
  const incoming = draft && typeof draft === "object" && !Array.isArray(draft) ? draft : {};
  const incomingReturns = incoming.requested_check_returns && typeof incoming.requested_check_returns === "object" && !Array.isArray(incoming.requested_check_returns)
    ? incoming.requested_check_returns
    : {};
  const requestedCheckReturns = {};
  const keys = new Set([...Object.keys(base.requested_check_returns || {}), ...Object.keys(incomingReturns || {})]);
  keys.forEach((returnKey) => {
    const baseRow = base.requested_check_returns?.[returnKey] || {};
    const incomingRow = incomingReturns?.[returnKey] && typeof incomingReturns[returnKey] === "object" && !Array.isArray(incomingReturns[returnKey])
      ? incomingReturns[returnKey]
      : {};
    requestedCheckReturns[returnKey] = {
      ...baseRow,
      ...incomingRow,
      checked: Object.prototype.hasOwnProperty.call(incomingRow, "checked")
        ? incomingRow.checked === true
        : baseRow.checked === true,
      condition_note: String(incomingRow.condition_note == null ? baseRow.condition_note || "" : incomingRow.condition_note || "").trim(),
      evidence: String(incomingRow.evidence == null ? baseRow.evidence || "" : incomingRow.evidence || "").trim(),
      note: String(incomingRow.note == null ? baseRow.note || "" : incomingRow.note || "").trim(),
      value: Object.prototype.hasOwnProperty.call(incomingRow, "value")
        ? incomingRow.value
        : baseRow.value,
      answer_type: String(incomingRow.answer_type || baseRow.answer_type || "text").trim().toLowerCase() || "text",
    };
  });
  return { requested_check_returns: requestedCheckReturns };
}

export function buildAssignmentRequestedCheckReturnPayloadFromDraft(draft = null) {
  const normalized = normalizeAssignmentRequestedCheckReturnDraft(draft, null);
  const requested_check_returns = {};
  Object.entries(normalized.requested_check_returns || {}).forEach(([returnKey, row]) => {
    requested_check_returns[returnKey] = {
      checked: row.checked === true,
      // The server infers answer_type from the submitted value's shape when this is absent, and a real
      // JS boolean used to be that signal for a yes/no check. Now that a yes/no check's value is a
      // qualifier string, that signal is gone, so it has to be sent explicitly or a plain ticked "ใช่"
      // with no qualifier text infers as answer_type "text" and reads back as found:false.
      answer_type: String(row.answer_type || "text").trim().toLowerCase() || "text",
      value: row.value == null ? null : row.value,
      condition_note: String(row.condition_note || "").trim() || null,
      evidence: String(row.evidence || "").trim() || null,
      note: String(row.note || "").trim() || null,
    };
  });
  return Object.keys(requested_check_returns).length ? { requested_check_returns } : null;
}

export function buildAssignmentRequestedCheckReturnValueInputHtml(row) {
  const answerType = String(row?.answer_type || "text").trim().toLowerCase() || "text";
  const checked = row?.checked === true;
  const disabledAttr = checked ? "" : "disabled";
  // A yes/no check is answered by ticking it, exactly like a CTA row: tick = ใช่/มี, no tick = ไม่มี.
  // The input next to it is not the answer, it is the qualifier on that answer — "มีแอร์" ticked with
  // "เฉพาะในร้าน" typed in. That keeps Curation to one line per question instead of a tick plus a
  // separate ใช่/ไม่ใช่ dropdown that says the same thing twice.
  if (answerType === "boolean" || answerType === "boolean_with_conditions") {
    const qualifier = typeof row?.value === "string" ? row.value : "";
    const placeholder = String(row?.condition_prompt || "").trim() || "ถ้าจริงไม่ทั้งหมด ให้ระบุเงื่อนไข";
    return `<input data-requested-check-field="value" type="text" value="${escapeHtml(qualifier)}" placeholder="${escapeHtml(placeholder)}" ${disabledAttr} />`;
  }
  // A catalog select is a closed vocabulary (price_level: budget/standard/premium, ...). Rendering it as
  // a free-text box would let a worker type something the taxonomy cannot store, so offer the real
  // choices. Read-back is unchanged: this still reports through data-requested-check-field="value".
  const allowedValues = Array.isArray(row?.allowed_values)
    ? row.allowed_values.map((entry) => String(entry || "").trim()).filter(Boolean)
    : [];
  if (answerType === "select" && allowedValues.length) {
    const currentValue = row?.value == null ? "" : String(row.value || "").trim();
    return `
      <select data-requested-check-field="value" ${disabledAttr}>
        <option value="" ${currentValue === "" ? "selected" : ""}>-- ยังไม่ระบุ --</option>
        ${allowedValues.map((entry) => `<option value="${escapeHtml(entry)}" ${currentValue === entry ? "selected" : ""}>${escapeHtml(entry)}</option>`).join("")}
      </select>
    `;
  }
  if (answerType === "multi_select") {
    const listValue = Array.isArray(row?.value) ? row.value : [];
    const placeholder = allowedValues.length ? `เลือกจาก: ${allowedValues.join(", ")} (ใส่ทีละบรรทัด)` : "ใส่ทีละบรรทัด";
    return `<textarea data-requested-check-field="value" rows="1" placeholder="${escapeHtml(placeholder)}"${disabledAttr}>${escapeHtml(listValue.map((value) => String(value || "").trim()).filter(Boolean).join("\n"))}</textarea>`;
  }
  if (answerType === "number_with_unit") {
    const numberValue = row?.value && typeof row.value === "object" && !Array.isArray(row.value)
      ? String(row.value.number ?? "").trim()
      : "";
    const unitValue = row?.value && typeof row.value === "object" && !Array.isArray(row.value)
      ? String(row.value.unit ?? "").trim()
      : "";
    return `
      <div class="grid requested-check-row-number-with-unit">
        <div>
          <input data-requested-check-field="value-number" type="number" value="${escapeHtml(numberValue)}" ${disabledAttr} />
        </div>
        <div>
          <input data-requested-check-field="value-unit" type="text" value="${escapeHtml(unitValue)}" placeholder="เช่น คน, คัน, กิโลกรัม" ${disabledAttr} />
        </div>
      </div>
    `;
  }
  const inputType = answerType === "url"
    ? "url"
    : answerType === "phone"
      ? "tel"
      : "text";
  const value = row?.value == null ? "" : String(row.value || "");
  return `<input data-requested-check-field="value" type="${escapeHtml(inputType)}" value="${escapeHtml(value)}" ${disabledAttr} />`;
}

export function buildAssignmentRequestedCheckReturnSecondaryFieldsHtml(row) {
  return `
    <div class="grid requested-check-row-secondary">
      <div>
        <input data-requested-check-field="condition_note" type="text" value="${escapeHtml(String(row.condition_note || ""))}" placeholder="เงื่อนไข" />
      </div>
      <div>
        <input data-requested-check-field="evidence" type="text" value="${escapeHtml(String(row.evidence || ""))}" placeholder="หลักฐาน" />
      </div>
      <div>
        <input data-requested-check-field="note" type="text" value="${escapeHtml(String(row.note || ""))}" placeholder="หมายเหตุ" />
      </div>
    </div>
  `;
}

export function formatAssignmentRequestedCheckPreviousConfirmedValue(value) {
  if (value == null) return "";
  if (Array.isArray(value)) {
    const rows = value.map((entry) => String(entry ?? "").trim()).filter(Boolean);
    return rows.join(", ");
  }
  if (typeof value === "object") {
    if (Object.prototype.hasOwnProperty.call(value, "number")) {
      const unit = String(value.unit || "").trim();
      return `${value.number ?? "-"}${unit ? ` ${unit}` : ""}`;
    }
    return "";
  }
  if (typeof value === "boolean") return value ? "ใช่" : "ไม่ใช่";
  return String(value).trim();
}

export function buildAssignmentRequestedCheckReturnRowHtml(check, row, options = {}) {
  const checked = row.checked === true;
  const usesSuggestedValue = hasAssignmentRequestedCheckMeaningfulSuggestedValue(check.suggested_value, check.answer_type)
    && areAssignmentRequestedCheckValuesEqual(row.value, check.suggested_value, check.answer_type);
  const showConditionNote = options?.showConditionNote === true;
  const rowModifierClass = String(options?.rowModifierClass || "").trim();
  const extraClass = rowModifierClass ? ` ${rowModifierClass}` : "";
  const conditionValue = String(row?.condition_note || "");
  const isCtaGroup = String(check?.group_key || "").trim().toLowerCase() === "cta_contact";
  const isPreviouslyConfirmed = check.previous_confirmed_checked === true;
  const previousConfirmedText = formatAssignmentRequestedCheckPreviousConfirmedValue(check.previous_confirmed_value);
  const statusBadge = isPreviouslyConfirmed && isCtaGroup
    ? `<span class="workflow-badge workflow-badge-generated">ยืนยันแล้ว</span>`
    : usesSuggestedValue
      ? `<span class="workflow-badge workflow-badge-generated">AI แนะนำ</span>`
      : "";
  return `
    <div class="assignment-brief-section full-span assignment-capture-card requested-check-cta-row${extraClass}" data-requested-check-row data-requested-check-return-key="${escapeHtml(check.return_key)}" data-requested-check-answer-type="${escapeHtml(check.answer_type)}" data-requested-check-group-key="${escapeHtml(check.group_key)}" data-requested-check-key="${escapeHtml(check.check_key)}">
      <div class="assignment-capture-row requested-check-row-main">
        <label class="assignment-inline-check">
          <input data-requested-check-field="checked" type="checkbox" ${checked ? "checked" : ""} />
        </label>
        <div class="assignment-capture-title requested-check-row-label">
          <strong>${escapeHtml(check.label || check.check_key)}</strong>
        </div>
        <div class="assignment-capture-actions requested-check-row-status">${statusBadge}</div>
        <div class="requested-check-row-value">
          ${buildAssignmentRequestedCheckReturnValueInputHtml(row)}
        </div>
        ${showConditionNote ? `
          <div class="requested-check-row-condition">
            <input type="text" data-requested-check-field="condition_note" value="${escapeHtml(conditionValue)}" placeholder="เงื่อนไข/รายละเอียดเพิ่มเติม" ${checked ? "" : "disabled"} />
          </div>
        ` : ""}
        ${(isPreviouslyConfirmed && !isCtaGroup && previousConfirmedText) || (previousConfirmedText && !isPreviouslyConfirmed) ? `
           <p class="muted full-span">ยืนยันไว้รอบก่อน: ${escapeHtml(previousConfirmedText)} (ไม่ติ๊ก = ใช้ค่านี้ต่อ)</p>
        ` : ""}
      </div>
    </div>
  `;
}

export function buildAssignmentRequestedCheckReturnSectionHtml(assignment = null, handoffPackage = null, draft = null) {
  const visibleGroupOrder = ["cta_contact", "taxonomy"];
  const groups = getAssignmentRequestedCheckGroupsFromHandoffPackage(handoffPackage)
    .filter((group) => visibleGroupOrder.includes(String(group?.group_key || "").trim().toLowerCase()))
    .sort((left, right) => visibleGroupOrder.indexOf(String(left?.group_key || "").trim().toLowerCase())
      - visibleGroupOrder.indexOf(String(right?.group_key || "").trim().toLowerCase()));
  if (!groups.length) return "";
  const normalizedDraft = normalizeAssignmentRequestedCheckReturnDraft(draft, handoffPackage);
  return groups.map((group) => {
    const groupKey = String(group?.group_key || "").trim().toLowerCase();
    const checks = Array.isArray(group.checks) ? group.checks : [];
    if (!checks.length) return "";
    if (groupKey === "taxonomy") {
      const primaryRows = [];
      const additionalRows = [];
      checks.forEach((check) => {
        const row = normalizedDraft.requested_check_returns?.[check.return_key] || {};
        const placement = resolveAssignmentCurationCheckPlacement(check, row);
        if (placement === "hidden") return;
        // A yes/no row already carries its qualifier in the value input, so a second condition_note box
        // would ask the same question twice and cost the row its single line. A select or a
        // number_with_unit row is different: there the value is the answer, and the condition is extra.
        const isYesNo = check.answer_type === "boolean" || check.answer_type === "boolean_with_conditions";
        const rowHtml = buildAssignmentRequestedCheckReturnRowHtml(check, row, {
          showConditionNote: !isYesNo,
          rowModifierClass: "requested-check-curation-row",
        });
        if (placement === "primary") {
          primaryRows.push({ check, html: rowHtml });
        } else {
          additionalRows.push({ row, html: rowHtml });
        }
      });
      // Within primary, an AI recommendation earns top billing over a plain required category default
      // that nobody flagged — a stable sort keeps each tier's own catalog order otherwise unchanged.
      const primaryRowsSorted = [...primaryRows].sort((left, right) => {
        const leftHasAiSignal = hasAssignmentRequestedCheckMeaningfulValue(left.check?.suggested_value, left.check?.answer_type) || Boolean(left.check?.source);
        const rightHasAiSignal = hasAssignmentRequestedCheckMeaningfulValue(right.check?.suggested_value, right.check?.answer_type) || Boolean(right.check?.source);
        if (leftHasAiSignal === rightHasAiSignal) return 0;
        return leftHasAiSignal ? -1 : 1;
      });
      const shouldOpenAdditional = additionalRows.some(({ row }) => row?.checked === true
        || hasAssignmentRequestedCheckMeaningfulValue(row?.value, row?.answer_type)
        || String(row?.condition_note || "").trim().length > 0);
      if (!primaryRows.length && !additionalRows.length) return "";
      return `
        <div class="assignment-brief-section full-span requested-check-cta-section requested-check-curation-section" data-requested-check-group="${escapeHtml(group.group_key)}">
          <div class="assignment-brief-label">Curation</div>
          ${primaryRowsSorted.map((entry) => entry.html).join("")}
          ${additionalRows.length ? `
            <details class="requested-check-curation-more"${shouldOpenAdditional ? " open" : ""}>
              <summary class="requested-check-curation-more-summary">ตัวเลือกเพิ่มเติม (${additionalRows.length})</summary>
              <div class="requested-check-curation-more-list">
                ${additionalRows.map((entry) => entry.html).join("")}
              </div>
            </details>
          ` : ""}
        </div>
      `;
    }
    return `
      <div class="assignment-brief-section full-span requested-check-cta-section" data-requested-check-group="${escapeHtml(group.group_key)}">
        <div class="assignment-brief-label">CTA/ติดต่อ</div>
        ${checks.map((check) => buildAssignmentRequestedCheckReturnRowHtml(check, normalizedDraft.requested_check_returns?.[check.return_key] || {}, {
          showConditionNote: false,
        })).join("")}
      </div>
    `;
  }).join("");
}

export function getCurationReturnPayload(assignmentId, handoffPackage) {
  let draft = null;
  try {
    draft = JSON.parse(localStorage.getItem(`fw-curation-${assignmentId}`) || "null");
  } catch {}
  const normalized = normalizeAssignmentRequestedCheckReturnDraft(draft, handoffPackage);
  return buildAssignmentRequestedCheckReturnPayloadFromDraft(normalized);
}

// --- Capture / upload slot helpers — copied verbatim from app.js. ---

export function toCaptureSlug(prompt, index) {
  const base = String(prompt || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const normalized = base || `capture-${index + 1}`;
  return `shot-${index + 1}-${normalized}`.slice(0, 48);
}

export function normalizeAssignmentCaptureMediaType(value) {
  const mediaType = String(value || "").trim().toLowerCase();
  if (mediaType === "image" || mediaType === "video") return mediaType;
  return "";
}

export function buildAssignmentCaptureSlotKey(input) {
  const source = input && typeof input === "object" ? input : {};
  const prompt = source.prompt;
  const itemOrder = source.itemOrder;
  const mediaType = source.mediaType;
  const captureType = source.captureType;
  const baseKey = toCaptureSlug(prompt, Number(itemOrder || 0) || 0);
  const normalizedMediaType = normalizeAssignmentCaptureMediaType(mediaType);
  const normalizedCaptureType = String(captureType || "").trim().toLowerCase();
  if (normalizedCaptureType === "both" && normalizedMediaType) {
    return `${baseKey}--${normalizedMediaType}`;
  }
  return baseKey;
}

export function isVideoCapturePrompt(prompt) {
  const text = String(prompt || "").trim().toLowerCase();
  if (!text) return false;
  return /(วิดีโอ|video)/i.test(text);
}

export function normalizeAssignmentCaptureUploadItems(captureItems = []) {
  const items = Array.isArray(captureItems) ? captureItems : [];
  const normalized = [];
  items.forEach((rawItem, index) => {
    const source = rawItem && typeof rawItem === "object" && !Array.isArray(rawItem)
      ? rawItem
      : null;
    const prompt = String(source?.prompt || source?.item_text || rawItem || "").trim();
    if (!prompt) return;
    const rawCaptureType = String(source?.captureType || source?.capture_type || "").trim().toLowerCase();
    const captureType = ["photo", "video", "both"].includes(rawCaptureType)
      ? rawCaptureType
      : (isVideoCapturePrompt(prompt) ? "video" : "photo");
    const originalIndex = Number.isFinite(Number(source?.originalIndex))
      ? Number(source.originalIndex)
      : index;
    const itemOrder = Number.isFinite(Number(source?.item_order))
      ? Number(source.item_order)
      : originalIndex;
    const displayIndex = itemOrder + 1;
    const baseItem = {
      prompt,
      originalIndex,
      item_order: itemOrder,
      captureType,
      displayIndex,
    };
    if (captureType === "both") {
      normalized.push({
        ...baseItem,
        mediaType: "image",
        uploadKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType: "image", captureType }),
        slotKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType: "image", captureType }),
      });
      normalized.push({
        ...baseItem,
        mediaType: "video",
        uploadKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType: "video", captureType }),
        slotKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType: "video", captureType }),
      });
      return;
    }
    const mediaType = captureType === "video" ? "video" : "image";
    normalized.push({
      ...baseItem,
      mediaType,
      uploadKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType, captureType }),
      slotKey: buildAssignmentCaptureSlotKey({ prompt, itemOrder, mediaType, captureType }),
    });
  });
  return normalized;
}

export function sanitizeUploadFileName(name, fallback = "upload") {
  const raw = String(name || "").trim() || fallback;
  return raw.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, "_");
}

export function createAssignmentSyncBatchId(assignmentId) {
  const id = Number(assignmentId || 0) || 0;
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `assignment-work-${id}-${Date.now()}-${randomPart}`;
}

export function getAssignmentAssetSlotTypeKeyFromAsset(asset) {
  const fileName = String(asset?.file_name || "").trim();
  const slug = fileName.includes("__") ? fileName.split("__")[0] : "";
  const persistedMediaType = normalizeAssignmentCaptureMediaType(asset?.assignment_media_type);
  const mimeType = String(asset?.mime_type || "").trim().toLowerCase();
  const mediaType = persistedMediaType || (mimeType.startsWith("image/") ? "image" : mimeType.startsWith("video/") ? "video" : "");
  if (!slug || !mediaType) return "";
  return `${slug}|${mediaType}`;
}

export function buildAssignmentCaptureItemLookup(captureItems = []) {
  const lookup = new Map();
  normalizeAssignmentCaptureUploadItems(captureItems).forEach((item) => {
    const slotKey = String(item?.slotKey || item?.uploadKey || "").trim();
    if (slotKey) lookup.set(slotKey, item);
  });
  return lookup;
}

export function buildAssignmentSubmissionMediaPayload(uploadedAssets = [], captureItems = []) {
  const captureLookup = buildAssignmentCaptureItemLookup(captureItems);
  return {
    assets: (Array.isArray(uploadedAssets) ? uploadedAssets : []).map((asset) => ({
      id: Number(asset?.id || 0) || null,
      file_name: String(asset?.file_name || "").trim() || null,
      mime_type: String(asset?.mime_type || "").trim() || null,
      public_url: String(asset?.public_url || "").trim() || null,
      slotKey: (() => {
        const slotTypeKey = getAssignmentAssetSlotTypeKeyFromAsset(asset);
        return slotTypeKey ? slotTypeKey.split("|")[0] : null;
      })(),
      mediaType: (() => {
        const slotTypeKey = getAssignmentAssetSlotTypeKeyFromAsset(asset);
        return slotTypeKey ? slotTypeKey.split("|")[1] : normalizeAssignmentCaptureMediaType(asset?.assignment_media_type) || null;
      })(),
      capture_type: (() => {
        const slotTypeKey = getAssignmentAssetSlotTypeKeyFromAsset(asset);
        const slotKey = slotTypeKey ? slotTypeKey.split("|")[0] : "";
        return String(captureLookup.get(slotKey)?.captureType || "").trim().toLowerCase() || null;
      })(),
      prompt: (() => {
        const slotTypeKey = getAssignmentAssetSlotTypeKeyFromAsset(asset);
        const slotKey = slotTypeKey ? slotTypeKey.split("|")[0] : "";
        return String(captureLookup.get(slotKey)?.prompt || "").trim() || null;
      })(),
    })),
  };
}

export const FIELD_WORK_SUBMITTABLE_STATES = ["assigned", "in_progress", "revision_requested"];

export function buildFieldWorkSubmitBody({ jobState, articlePayload, assets, mustCapture, curation }) {
  if (!FIELD_WORK_SUBMITTABLE_STATES.includes(jobState)) return { error: "งานนี้ไม่อยู่ในสถานะที่ส่งได้" };
  if (!String(articlePayload?.additional_text || "").trim()) return { error: "กรุณากรอกเนื้อหาเพิ่มเติมเกี่ยวกับสถานที่" };
  const list = Array.isArray(assets) ? assets : [];
  if (!list.length) return { error: "ต้องแนบรูปหรือวิดีโออย่างน้อย 1 ไฟล์" };
  const media = buildAssignmentSubmissionMediaPayload(list, mustCapture);
  const ids = new Set((media?.assets || []).map((a) => String(a.id)));
  if (list.some((a) => !ids.has(String(a.id)))) return { error: "รายการไฟล์ไม่ครบ ยกเลิกการส่งเพื่อกันไฟล์หาย" };
  const body = {
    action: jobState === "revision_requested" ? "resubmit" : "submit",
    article_payload_json: articlePayload,
    media_payload_json: media,
  };
  if (curation) body.field_return_payload_json = curation;
  return { body };
}

// --- Network helper, relocated verbatim from field-work.js so the upload helper below (also
// copied from app.js) can call a bare `api(...)` the same way the app.js original does. ---

export async function api(path, options = {}) {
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

export async function uploadAssignmentSubmissionFiles(assignmentId, fileQueue = [], options = {}) {
  const CHUNK_THRESHOLD_BYTES = 20 * 1024 * 1024;
  const CHUNK_SIZE_BYTES = 20 * 1024 * 1024;
  const queue = Array.isArray(fileQueue) ? fileQueue : [];
  const validQueue = queue
    .map((entry) => {
      const original = entry?.file instanceof File ? entry.file : null;
      if (!original) return null;

      const slug = String(entry?.slug || "misc").trim() || "misc";
      const renamed = `${slug}__${sanitizeUploadFileName(original.name, "upload")}`;

      return {
        original,
        renamed,
        slug,
        prompt: entry?.prompt || "",
      };
    })
    .filter(Boolean);
  if (!validQueue.length) return [];

  const syncBatchId = String(options?.syncBatchId || "").trim();
  if (!syncBatchId) {
    throw new Error("ไม่พบ sync batch id สำหรับการอัปโหลดรอบนี้");
  }

  async function uploadAssignmentFileInChunks(entry, index) {
    const totalChunks = Math.max(1, Math.ceil(Number(entry.original.size || 0) / CHUNK_SIZE_BYTES));
    const startResult = await api(`/api/assignments/${assignmentId}/assets/uploads/start`, {
      method: "POST",
      body: JSON.stringify({
        file_name: entry.renamed,
        mime_type: String(entry.original.type || "").trim().toLowerCase(),
        size_bytes: Number(entry.original.size || 0) || 0,
        total_chunks: totalChunks,
        chunk_size_bytes: CHUNK_SIZE_BYTES,
        sync_batch_id: syncBatchId,
      }),
    });
    const uploadId = String(startResult?.upload_id || "").trim();
    if (!uploadId) {
      throw new Error("ระบบไม่ส่ง upload_id กลับมา");
    }

    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      const start = chunkIndex * CHUNK_SIZE_BYTES;
      const end = Math.min(start + CHUNK_SIZE_BYTES, entry.original.size);
      const blob = entry.original.slice(start, end);
      const form = new FormData();
      form.append("chunk", blob, `${entry.renamed}.part-${chunkIndex + 1}`);
      form.append("chunk_index", String(chunkIndex));
      if (typeof options?.onProgress === "function") {
        options.onProgress({ done: index, total: validQueue.length, pct: Math.round(((chunkIndex + 1) / totalChunks) * 100) });
      }
      await api(`/api/assignments/${assignmentId}/assets/uploads/${uploadId}/chunks`, {
        method: "POST",
        body: form,
      });
    }

    return api(`/api/assignments/${assignmentId}/assets/uploads/${uploadId}/finalize`, {
      method: "POST",
      body: JSON.stringify({ sync_batch_id: syncBatchId }),
    });
  }

  const uploaded = [];
  for (const [index, entry] of validQueue.entries()) {
    let result;
    try {
      const mimeType = String(entry.original?.type || "").trim().toLowerCase();
      const shouldUseChunkUpload = mimeType.startsWith("video/") || Number(entry.original.size || 0) > CHUNK_THRESHOLD_BYTES;
      if (shouldUseChunkUpload) {
        result = await uploadAssignmentFileInChunks(entry, index);
      } else {
        const form = new FormData();
        form.append("file", entry.original, entry.renamed);
        form.append("sync_batch_id", syncBatchId);
        result = await api(`/api/assignments/${assignmentId}/assets/upload`, {
          method: "POST",
          body: form,
        });
      }
    } catch (err) {
      const fileName = entry.original?.name || entry.renamed || `file ${index + 1}`;
      const message = err?.message || String(err || "unknown error");
      throw new Error(
        `อัปโหลดไฟล์ที่ ${index + 1}/${validQueue.length} ไม่สำเร็จ: ${fileName} — ${message}`
      );
    }

    const batchUploaded = Array.isArray(result?.uploaded) ? result.uploaded : [];
    uploaded.push(...batchUploaded);
  }

  return uploaded;
}
