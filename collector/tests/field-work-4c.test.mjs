import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const collectorRoot = path.dirname(__dirname);
const appSource = fs.readFileSync(path.join(collectorRoot, "server", "public", "app.js"), "utf8");
const coreSource = fs.readFileSync(path.join(collectorRoot, "server", "public", "field-work-core.js"), "utf8");

// Copied verbatim from raw-queue-sync.test.mjs's extractFunctionSource.
function extractFunctionSource(source, functionName) {
  const start = source.indexOf(`function ${functionName}`);
  assert.notEqual(start, -1, `${functionName} should exist`);
  const bodyStart = source.indexOf("{", start);
  let depth = 0;
  for (let index = bodyStart; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`${functionName} should close`);
}

function normalize(text) {
  return text.replace(/^export\s+/, "").replace(/\s+/g, " ").trim();
}

function assertFunctionsMatch(name) {
  const appFn = normalize(extractFunctionSource(appSource, name));
  const coreFn = normalize(extractFunctionSource(coreSource, name));
  assert.equal(
    coreFn,
    appFn,
    `${name}: field-work-core.js copy no longer matches app.js — update both copies to match`,
  );
}

// --- A) Curation ---

test("escapeHtml copy matches app.js", () => {
  assertFunctionsMatch("escapeHtml");
});

test("normalizeAssignmentRequestedCheckKeyPart copy matches app.js", () => {
  assertFunctionsMatch("normalizeAssignmentRequestedCheckKeyPart");
});

test("buildAssignmentRequestedCheckReturnKey copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentRequestedCheckReturnKey");
});

test("formatRequestedCheckSuggestedValue copy matches app.js", () => {
  assertFunctionsMatch("formatRequestedCheckSuggestedValue");
});

test("hasAssignmentRequestedCheckMeaningfulSuggestedValue copy matches app.js", () => {
  assertFunctionsMatch("hasAssignmentRequestedCheckMeaningfulSuggestedValue");
});

test("hasAssignmentRequestedCheckMeaningfulValue copy matches app.js", () => {
  assertFunctionsMatch("hasAssignmentRequestedCheckMeaningfulValue");
});

test("isAssignmentCurationRenderableCheck copy matches app.js", () => {
  assertFunctionsMatch("isAssignmentCurationRenderableCheck");
});

test("resolveAssignmentCurationCheckPlacement copy matches app.js", () => {
  assertFunctionsMatch("resolveAssignmentCurationCheckPlacement");
});

test("getAssignmentRequestedCheckGroupsFromHandoffPackage copy matches app.js", () => {
  assertFunctionsMatch("getAssignmentRequestedCheckGroupsFromHandoffPackage");
});

test("getAssignmentRequestedCheckDefaultValue copy matches app.js", () => {
  assertFunctionsMatch("getAssignmentRequestedCheckDefaultValue");
});

test("cloneAssignmentRequestedCheckValue copy matches app.js", () => {
  assertFunctionsMatch("cloneAssignmentRequestedCheckValue");
});

test("areAssignmentRequestedCheckValuesEqual copy matches app.js", () => {
  assertFunctionsMatch("areAssignmentRequestedCheckValuesEqual");
});

test("buildAssignmentRequestedCheckReturnDraftFromHandoffPackage copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentRequestedCheckReturnDraftFromHandoffPackage");
});

test("normalizeAssignmentRequestedCheckReturnDraft copy matches app.js", () => {
  assertFunctionsMatch("normalizeAssignmentRequestedCheckReturnDraft");
});

test("buildAssignmentRequestedCheckReturnPayloadFromDraft copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentRequestedCheckReturnPayloadFromDraft");
});

test("buildAssignmentRequestedCheckReturnValueInputHtml copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentRequestedCheckReturnValueInputHtml");
});

test("buildAssignmentRequestedCheckReturnSecondaryFieldsHtml copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentRequestedCheckReturnSecondaryFieldsHtml");
});

test("formatAssignmentRequestedCheckPreviousConfirmedValue copy matches app.js", () => {
  assertFunctionsMatch("formatAssignmentRequestedCheckPreviousConfirmedValue");
});

test("buildAssignmentRequestedCheckReturnRowHtml copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentRequestedCheckReturnRowHtml");
});

test("buildAssignmentRequestedCheckReturnSectionHtml copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentRequestedCheckReturnSectionHtml");
});

// --- B) Upload, split per shot ---

test("toCaptureSlug copy matches app.js", () => {
  assertFunctionsMatch("toCaptureSlug");
});

test("normalizeAssignmentCaptureMediaType copy matches app.js", () => {
  assertFunctionsMatch("normalizeAssignmentCaptureMediaType");
});

test("buildAssignmentCaptureSlotKey copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentCaptureSlotKey");
});

test("isVideoCapturePrompt copy matches app.js", () => {
  assertFunctionsMatch("isVideoCapturePrompt");
});

test("normalizeAssignmentCaptureUploadItems copy matches app.js", () => {
  assertFunctionsMatch("normalizeAssignmentCaptureUploadItems");
});

test("sanitizeUploadFileName copy matches app.js", () => {
  assertFunctionsMatch("sanitizeUploadFileName");
});

test("createAssignmentSyncBatchId copy matches app.js", () => {
  assertFunctionsMatch("createAssignmentSyncBatchId");
});

test("getAssignmentAssetSlotTypeKeyFromAsset copy matches app.js", () => {
  assertFunctionsMatch("getAssignmentAssetSlotTypeKeyFromAsset");
});

test("buildAssignmentCaptureItemLookup copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentCaptureItemLookup");
});

test("buildAssignmentSubmissionMediaPayload copy matches app.js", () => {
  assertFunctionsMatch("buildAssignmentSubmissionMediaPayload");
});

test("uploadAssignmentSubmissionFiles copy matches app.js (after setStatus/onProgress substitution)", () => {
  // field-work-core.js's copy replaces the one setStatus(...) progress-report call with an
  // onProgress({done,total,pct}) callback (see 4c task notes) — everything else must stay identical.
  // Patch the app.js original's setStatus call into the same onProgress shape before diffing, so the
  // comparison only fails on a real drift elsewhere in the function.
  const appFnPatched = extractFunctionSource(appSource, "uploadAssignmentSubmissionFiles").replace(
    `setStatus(
        "assignment-status",
        \`กำลังอัปโหลดไฟล์ \${index + 1}/\${validQueue.length}: \${entry.original.name} (chunk \${chunkIndex + 1}/\${totalChunks})\`
      );`,
    `if (typeof options?.onProgress === "function") {
        options.onProgress({ done: index, total: validQueue.length, pct: Math.round(((chunkIndex + 1) / totalChunks) * 100) });
      }`,
  );
  const coreFn = normalize(extractFunctionSource(coreSource, "uploadAssignmentSubmissionFiles"));
  const appFn = normalize(appFnPatched);
  assert.equal(
    coreFn,
    appFn,
    "uploadAssignmentSubmissionFiles: field-work-core.js copy no longer matches app.js (beyond the sanctioned setStatus->onProgress substitution) — update both copies to match",
  );
});

test("getCurationReturnPayload returns a single-layer {requested_check_returns} shape, or null", async () => {
  const assignmentId = 4242;
  const store = new Map();
  global.localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, v); },
    removeItem(k) { store.delete(k); },
  };

  const moduleUrl = `${pathToFileURL(path.join(collectorRoot, "server", "public", "field-work-core.js")).href}?t=${Date.now()}`;
  const { getCurationReturnPayload } = await import(moduleUrl);

  // No draft and no handoff package means no requested checks at all: must be null, never a
  // double-wrapped {requested_check_returns: {requested_check_returns: ...}} or {requested_check_returns: null}.
  assert.equal(getCurationReturnPayload(assignmentId, null), null);

  const handoffPackage = {
    requested_checks: {
      groups: [
        {
          group_key: "cta_contact",
          group_label: "CTA",
          checks: [{ key: "phone", label: "โทรศัพท์", answer_type: "text" }],
        },
      ],
    },
  };
  const result = getCurationReturnPayload(assignmentId, handoffPackage);
  assert.ok(result && typeof result === "object");
  assert.deepEqual(Object.keys(result), ["requested_check_returns"]);
  assert.ok(Object.prototype.hasOwnProperty.call(result.requested_check_returns, "cta_contact.phone"));
  assert.equal(result.requested_check_returns.requested_check_returns, undefined);
});
