export function getItemWorkflowSnapshot(item) {
  const productionState = String(item?.production_state || "").trim().toLowerCase();
  const publicationState = String(item?.publication_state || "").trim().toLowerCase();
  const hasAcceptedAssignment = item?.has_accepted_assignment === true;
  const hasOpenAssignment = item?.has_open_assignment === true;
  const onlyFieldAcceptedOpen = item?.only_field_accepted_open === true;
  const placeReviewFlag = String(item?.place_review_flag || "none").trim().toLowerCase();
  let compatibilityStatus = "";
  if (publicationState === "published") compatibilityStatus = "published";
  else if (publicationState === "approved" || publicationState === "unpublished" || productionState === "ready_for_publish") compatibilityStatus = "approved";
  else if (placeReviewFlag === "revision_requested") compatibilityStatus = "needs_revision";
  else if (placeReviewFlag === "rejected") compatibilityStatus = "rejected";
  else if (productionState === "in_review") compatibilityStatus = "in_review";
  else if (productionState === "needs_revision") compatibilityStatus = "needs_revision";
  else if (productionState === "rejected") compatibilityStatus = "rejected";
  else if (productionState === "content_in_progress") compatibilityStatus = "content_in_progress";
  else if (productionState === "generated") compatibilityStatus = "generated";
  else if (productionState === "ready_for_content") compatibilityStatus = "ready_for_content";
  else if (productionState === "brief_generated") compatibilityStatus = "brief_generated";
  else if (productionState === "analyzed") compatibilityStatus = "analyzed";
  else if (productionState === "collected") compatibilityStatus = "raw";
  else compatibilityStatus = "raw";
  return {
    productionState,
    publicationState,
    hasAcceptedAssignment,
    hasOpenAssignment,
    onlyFieldAcceptedOpen,
    placeReviewFlag,
    compatibilityStatus,
  };
}

export function isAssignmentContextReady(status) {
  const normalized = String(status || "").trim().toLowerCase();
  return normalized === "ready_for_field" || normalized === "ready_for_handoff";
}

export function resolveQueueBucket(itemSnapshot, { isUnknown } = {}) {
  const source = itemSnapshot && typeof itemSnapshot === "object" ? itemSnapshot : {};
  const snapshot = source && Object.prototype.hasOwnProperty.call(source, "productionState")
    ? itemSnapshot
    : getItemWorkflowSnapshot(itemSnapshot);
  const productionState = String(snapshot?.productionState || "").trim().toLowerCase();
  const publicationState = String(snapshot?.publicationState || "").trim().toLowerCase();
  const hasAcceptedAssignment = snapshot?.hasAcceptedAssignment === true;
  const hasOpenAssignment = snapshot?.hasOpenAssignment === true;
  const onlyFieldAcceptedOpen = snapshot?.onlyFieldAcceptedOpen === true;
  const fieldPackStatus = String(source?.current_field_pack_status || source?.field_pack_status || snapshot?.current_field_pack_status || snapshot?.field_pack_status || "").trim().toLowerCase();
  const hasFieldPackPointer = Number(source?.current_field_pack_id || source?.field_pack_id || snapshot?.current_field_pack_id || snapshot?.field_pack_id || 0) > 0;
  const hasFieldPack = hasFieldPackPointer || Boolean(fieldPackStatus);
  const ADVANCED_PRODUCTION_STATES = new Set([
    "brief_generated", "generated", "ready_for_content", "field_working",
    "field_review", "ready_for_writer", "writing_assigned", "writing",
    "content_in_progress", "in_review", "needs_revision",
    "ready_for_publish", "submitted_for_admin_review",
  ]);

  if (isUnknown && isUnknown(source)) return "unknown_workflow";

  if (publicationState === "published" || productionState === "completed") {
    return "published";
  }
  if (hasOpenAssignment && !onlyFieldAcceptedOpen) {
    return "assignment";
  }
  if (
    publicationState === "approved"
    || publicationState === "unpublished"
    || productionState === "ready_for_publish"
    || productionState === "in_review"
    || productionState === "needs_revision"
    || productionState === "content_in_progress"
    || productionState === "submitted_for_admin_review"
  ) {
    return "published";
  }
  if (
    hasFieldPack
    && isAssignmentContextReady(fieldPackStatus)
    && (
      productionState === "ready_for_content"
      || productionState === "field_working"
      || productionState === "field_review"
      || productionState === "ready_for_writer"
      || productionState === "writing_assigned"
      || productionState === "writing"
      || productionState === "in_review"
      || productionState === "ready_for_publish"
      || productionState === "submitted_for_admin_review"
      || productionState === "completed"
    )
  ) {
    return "handoff";
  }
  if (hasFieldPack) {
    return "field_pack_review";
  }
  if (ADVANCED_PRODUCTION_STATES.has(productionState)) return "unknown_workflow";
  return "raw_prep";
}

export function getPreparationQueueItems(items, { isUnknown } = {}) {
  const list = Array.isArray(items) ? items : [];
  return list.filter((item) => {
    const bucket = resolveQueueBucket(item, { isUnknown });
    return bucket === "raw_prep" || bucket === "field_pack_review" || bucket === "unknown_workflow";
  });
}

export function sortRawItems(items = [], sortMode = "interestingness") {
  const list = Array.isArray(items) ? [...items] : [];
  const mode = String(sortMode || "interestingness").trim().toLowerCase();
  list.sort((a, b) => {
    if (mode === "id_asc") {
      return Number(a?.id || 0) - Number(b?.id || 0);
    }
    if (mode === "title_asc") {
      return String(a?.title || "").localeCompare(String(b?.title || ""), "th");
    }
    if (mode === "id_desc") {
      return Number(b?.id || 0) - Number(a?.id || 0);
    }
    const scoreDiff = Number(b?.interestingness?.score || 0) - Number(a?.interestingness?.score || 0);
    if (scoreDiff !== 0) return scoreDiff;
    const rankDiff = Number(b?.interestingness?.rank || 0) - Number(a?.interestingness?.rank || 0);
    if (rankDiff !== 0) return rankDiff;
    return Number(b?.id || 0) - Number(a?.id || 0);
  });
  return list;
}

export function rawItemMatchesSearch(item, query) {
  const text = String(query || "").trim().toLowerCase();
  if (!text) return true;
  const terms = text.split(/\s+/).filter(Boolean);
  const haystack = [
    item?.id != null ? `#${item.id} ${item.id}` : "",
    item?.title,
    item?.normalized_title,
    item?.description_raw,
    item?.location_text,
    item?.category,
    Array.isArray(item?.tags) ? item.tags.join(" ") : "",
  ].join(" ").toLowerCase();
  return terms.every((term) => haystack.includes(term));
}
