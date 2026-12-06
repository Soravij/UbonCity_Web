import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const collectorRoot = path.dirname(__dirname);
const appSource = fs.readFileSync(path.join(collectorRoot, "server", "public", "app.js"), "utf8");
const rawQueueSource = fs.readFileSync(path.join(collectorRoot, "server", "public", "raw-queue.js"), "utf8");

// Copied verbatim from raw-table-search.behavior.test.mjs's extractFunctionSource.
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

function extractParenBlock(source, marker) {
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `${marker} block should exist`);
  const openParen = start + marker.length - 1;
  let depth = 0;
  for (let index = openParen; index < source.length; index += 1) {
    if (source[index] === "(") depth += 1;
    else if (source[index] === ")") {
      depth -= 1;
      if (depth === 0) {
        let end = index + 1;
        if (source[end] === ";") end += 1;
        return source.slice(start, end);
      }
    }
  }
  throw new Error(`${marker} block should close`);
}

function normalize(text) {
  return text.replace(/^export\s+/, "").replace(/\s+/g, " ").trim();
}

function assertFunctionsMatch(name) {
  const appFn = normalize(extractFunctionSource(appSource, name));
  const rawFn = normalize(extractFunctionSource(rawQueueSource, name));
  assert.equal(
    rawFn,
    appFn,
    `${name}: raw-queue.js copy no longer matches app.js — update both copies to match`,
  );
}

test("getItemWorkflowSnapshot copy matches app.js", () => {
  assertFunctionsMatch("getItemWorkflowSnapshot");
});

test("isAssignmentContextReady copy matches app.js", () => {
  assertFunctionsMatch("isAssignmentContextReady");
});

test("rawItemMatchesSearch copy matches app.js", () => {
  assertFunctionsMatch("rawItemMatchesSearch");
});

test("resolveQueueBucket copy matches app.js (after signature/isUnknown substitution)", () => {
  // Substitute on the full source BEFORE extracting: raw-queue.js's destructured
  // second parameter ("{ isUnknown } = {}") contains a brace that the naive
  // extractFunctionSource (copied verbatim above) mistakes for the body's
  // opening brace if extraction runs first. Substituting first removes it.
  const rawSourcePatched = rawQueueSource
    .replace(
      "function resolveQueueBucket(itemSnapshot, { isUnknown } = {})",
      "function resolveQueueBucket(itemSnapshot)",
    )
    .replace(
      "if (isUnknown && isUnknown(source))",
      "if (getUnknownWorkflowState(source))",
    );
  const appFn = normalize(extractFunctionSource(appSource, "resolveQueueBucket"));
  const rawFn = normalize(extractFunctionSource(rawSourcePatched, "resolveQueueBucket"));
  assert.equal(
    rawFn,
    appFn,
    "resolveQueueBucket: raw-queue.js copy no longer matches app.js — update both copies to match",
  );
});

test("sortRawItems list.sort block matches app.js", () => {
  const appFn = extractFunctionSource(appSource, "sortRawItems");
  const rawFn = extractFunctionSource(rawQueueSource, "sortRawItems");
  const appBlock = normalize(extractParenBlock(appFn, "list.sort("));
  const rawBlock = normalize(extractParenBlock(rawFn, "list.sort("));
  assert.equal(
    rawBlock,
    appBlock,
    "sortRawItems: raw-queue.js's list.sort block no longer matches app.js — update both copies to match",
  );
});

test("getPreparationQueueItems list.filter block matches app.js (after isUnknown substitution)", () => {
  // getPreparationQueueItems's own signature has the same destructured-parameter
  // brace problem, so pull the filter block straight off the full (patched)
  // source by its unique "return list.filter(" marker instead of going through
  // extractFunctionSource.
  const rawSourcePatched = rawQueueSource.replace(
    "resolveQueueBucket(item, { isUnknown })",
    "resolveQueueBucket(item)",
  );
  const appBlock = normalize(extractParenBlock(appSource, "return list.filter("));
  const rawBlock = normalize(extractParenBlock(rawSourcePatched, "return list.filter("));
  assert.equal(
    rawBlock,
    appBlock,
    "getPreparationQueueItems: raw-queue.js's list.filter block no longer matches app.js — update both copies to match",
  );
});
