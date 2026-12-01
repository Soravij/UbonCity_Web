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
