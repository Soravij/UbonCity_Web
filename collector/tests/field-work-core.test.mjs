import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getFieldPackPromptGroups, buildFieldAnswerPayload, answerLookup } from "../server/public/field-work-core.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const collectorRoot = path.dirname(__dirname);
const appSource = fs.readFileSync(path.join(collectorRoot, "server", "public", "app.js"), "utf8");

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

test("getFieldPackPromptGroups copy matches app.js", () => {
  const appFn = normalize(extractFunctionSource(appSource, "getFieldPackPromptGroups"));
  const coreFn = normalize(getFieldPackPromptGroups.toString());
  assert.equal(
    coreFn,
    appFn,
    "getFieldPackPromptGroups: field-work-core.js copy no longer matches app.js — update both copies to match",
  );
});

test("buildFieldAnswerPayload builds verified/question/capture/additional rows", () => {
  const groups = { mustVerify: ["a"], mustAsk: ["b"], mustCapture: [] };
  const payload = buildFieldAnswerPayload(groups, (g, p) => `${g}:${p}`, " x ");
  assert.deepEqual(payload, {
    verified_answers: [{ prompt: "a", answer: "verified_answers:a" }],
    capture_answers: [],
    question_answers: [{ prompt: "b", answer: "question_answers:b" }],
    additional_text: "x",
  });
});

test("answerLookup indexes verified/question rows by group::prompt", () => {
  const lookup = answerLookup({ verified_answers: [{ prompt: "a", answer: "1" }] });
  assert.equal(lookup.get("verified_answers::a"), "1");
  assert.equal(answerLookup(null).size, 0);
});
