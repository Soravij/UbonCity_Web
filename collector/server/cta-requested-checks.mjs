// Server-side copy of the cta_contact group from the Item Editor
// (public/item-editor.js REQUESTED_CHECK_GROUP_TEMPLATES, shaped by buildRequestedChecksAutoSaveState
// for a place with no AI suggestion). Used by paths that never pass through the editor
// (e.g. /api/quick/start-field). Suggestions are filled afterwards by
// syncCtaSuggestionsIntoRequestedChecks (services/workflow.mjs). Keep in step with item-editor.js;
// tests/cta-requested-checks.test.mjs checks the group key and check keys.
export const CTA_CONTACT_GROUP_TEMPLATE = {
  group_key: "cta_contact",
  group_label: "CTA/ติดต่อ",
  checks: [
    { key: "phone", label: "เบอร์โทร", answer_type: "phone", instruction: "ขอเบอร์ที่ติดต่อได้จริง", condition_prompt: "", evidence_required: true },
    { key: "line_url", label: "ลิงก์ LINE", answer_type: "url", instruction: "ถ้ามีให้ขอลิงก์ที่ใช้ได้จริง", condition_prompt: "", evidence_required: false },
    { key: "facebook_url", label: "ลิงก์ Facebook", answer_type: "url", instruction: "ถ้ามีให้ขอลิงก์เพจที่ถูกต้อง", condition_prompt: "", evidence_required: false },
    { key: "website_url", label: "ลิงก์เว็บไซต์", answer_type: "url", instruction: "ถ้ามีให้ขอลิงก์เว็บไซต์หลัก", condition_prompt: "", evidence_required: false },
  ],
};

function buildCtaContactGroup() {
  return {
    group_key: CTA_CONTACT_GROUP_TEMPLATE.group_key,
    group_label: CTA_CONTACT_GROUP_TEMPLATE.group_label,
    checks: CTA_CONTACT_GROUP_TEMPLATE.checks.map((check) => ({
      key: check.key,
      requested: true,
      label: String(check.label || "").trim(),
      instruction: String(check.instruction || "").trim(),
      answer_type: String(check.answer_type || "text").trim() || "text",
      suggested_value: null,
      condition_prompt: String(check.condition_prompt || "").trim() || null,
      evidence_required: check.evidence_required === true,
      source: null,
    })),
  };
}

export function ensureCtaContactGroup(requestedChecks, contentType) {
  const base = requestedChecks && typeof requestedChecks === "object" && !Array.isArray(requestedChecks)
    ? requestedChecks
    : { version: 1, groups: [] };
  const groups = Array.isArray(base.groups) ? base.groups : [];
  if (String(contentType || "").trim().toLowerCase() !== "place") return { changed: false, value: base };
  if (groups.some((g) => String(g?.group_key || "").trim().toLowerCase() === CTA_CONTACT_GROUP_TEMPLATE.group_key)) {
    return { changed: false, value: base };
  }
  return {
    changed: true,
    value: { ...base, version: base.version || 1, groups: [...groups, buildCtaContactGroup()] },
  };
}
