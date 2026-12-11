import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { PLACE_REVIEW_FLAGS, PRODUCTION_STATES, PUBLICATION_STATES } from "../db/repository.mjs";
import { hasOpenAssignment } from "../services/publishable-assignment-candidate.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(__dirname);
const source = fs.readFileSync(path.join(root, "server", "index.mjs"), "utf8");

const ADMIN_ID = 5;
const OWNER_ID = 1;
const OTHER_USER_ID = 9;

function extractFunction(name) {
  const start = source.indexOf(`function ${name}`);
  if (start < 0) throw new Error(`missing function ${name}`);
  const open = source.indexOf("{", source.indexOf(")", start));
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (!depth) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unclosed function ${name}`);
}

function makeResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function makeAdminRequest() {
  return { authUser: { id: ADMIN_ID, role: "admin" } };
}

function buildAccessHooks(items = [], assignments = []) {
  const users = new Map([
    [OWNER_ID, { id: OWNER_ID, managed_by_user_id: null }],
    [ADMIN_ID, { id: ADMIN_ID, managed_by_user_id: null }],
    [OTHER_USER_ID, { id: OTHER_USER_ID, managed_by_user_id: null }],
  ]);

  const context = {
    db: {
      prepare() {
        return { get: (id) => users.get(Number(id)) };
      },
    },
    repo: {
      getItem: (id) => items.find((item) => item.id === Number(id)) || null,
      listAssignmentsByItem: (id) => assignments.filter((row) => row.content_item_id === Number(id)),
    },
    normalizeUserRole(value, fallback = "user") {
      return String(value || "").trim().toLowerCase() || fallback;
    },
    listUsersByIds: () => [],
    hasOpenAssignment,
    PRODUCTION_STATES,
    PUBLICATION_STATES,
    PLACE_REVIEW_FLAGS,
    URL,
    URLSearchParams,
  };

  const constants = [
    /const GOOGLE_MAPS_PHOTO_PROXY_PATH = [^;]+;/,
    /const PRIMARY_OPEN_ASSIGNMENT_STATE_PRIORITY = [^;]+;/,
  ].map((pattern) => source.match(pattern)[0]);

  const functions = [
    "findUnknownWorkflowModelState",
    "logUnknownWorkflowModelState",
    "assertKnownWorkflowModelStates",
    "toPositiveIntWithinRange",
    "parseGoogleMapsPhotoProxyValue",
    "parseLegacyGoogleMapsPhotoUrl",
    "buildGoogleMapsPhotoProxyPath",
    "sanitizeGoogleMapsPhotoUrl",
    "sanitizeItemForResponse",
    "buildItemWorkScopeState",
    "buildViewerScopeReason",
    "buildItemCurrentHolder",
    "buildItemAssignmentOwner",
    "selectPrimaryOpenAssignment",
    "resolveItemScopeContext",
    "attachItemScopeMetadata",
    "attachItemClaimUsers",
    "attachSingleItemClaimUser",
    "normalizePolicyRole",
    "actorPolicyRole",
    "isOwnerUser",
    "getAuthUserId",
    "canAssignToUserByManagementLine",
    "canSeeUserByManagementLine",
    "canSeeManagedWorkForUser",
    "canSeeAssignmentByManagementLine",
    "hasAssignmentAccess",
    "hasAssignmentSubmissionAccess",
    "listEditorialAssignmentsByItem",
    "selectPrimaryEditorialAssignment",
    "getPrimaryEditorialAssignment",
    "canSeeRawPoolInItemsQueue",
    "isClaimableRawPoolItem",
    "canClaimItemByManagementLine",
    "hasItemBriefAccess",
    "canMutateItemByManagementLine",
    "ensureItemMutationAccess",
  ].map(extractFunction);

  vm.runInNewContext([...constants, ...functions].join("\n"), context, { filename: "admin-self-access-test.js" });
  return context;
}

test("admin reads own-claimed and raw-pool item briefs, not the owner's claim", () => {
  const { hasItemBriefAccess, isClaimableRawPoolItem } = buildAccessHooks([
    { id: 101, claimed_by_user_id: ADMIN_ID },
    { id: 102, claimed_by_user_id: null },
    { id: 103, claimed_by_user_id: OWNER_ID },
  ]);

  assert.equal(hasItemBriefAccess(makeAdminRequest(), 101), true);
  assert.equal(isClaimableRawPoolItem({ id: 102, claimed_by_user_id: null }), true);
  assert.equal(hasItemBriefAccess(makeAdminRequest(), 102), true);
  assert.equal(hasItemBriefAccess(makeAdminRequest(), 103), false);
});

test("unclaimed item assigned to another user is not readable as raw pool", () => {
  const { hasItemBriefAccess } = buildAccessHooks(
    [{ id: 104, claimed_by_user_id: null }],
    [{ content_item_id: 104, assignment_kind: "field", assignee_user_id: OTHER_USER_ID, assigned_by_user_id: OWNER_ID }],
  );

  assert.equal(hasItemBriefAccess(makeAdminRequest(), 104), false);
});

for (const productionState of ["analyzed", "generated"]) {
  test(`admin reads an unclaimed, unassigned item in ${productionState}`, () => {
    const { hasItemBriefAccess } = buildAccessHooks([
      { id: 105, claimed_by_user_id: null, production_state: productionState, publication_state: "draft" },
    ]);

    assert.equal(hasItemBriefAccess(makeAdminRequest(), 105), true);
  });
}

test("a completed own assignment does not let admin mutate the owner's claim", () => {
  const { ensureItemMutationAccess } = buildAccessHooks(
    [],
    [{ content_item_id: 106, assignment_kind: "field", assignee_user_id: ADMIN_ID, state: "completed" }],
  );
  const res = makeResponse();
  const item = { id: 106, claimed_by_user_id: OWNER_ID };

  assert.equal(ensureItemMutationAccess(makeAdminRequest(), res, item, { allowAssignedSelf: true, allowSelf: true }), false);
  assert.equal(res.statusCode, 403);
});

test("admin cannot read an unclaimed, unassigned item in ready_for_publish", () => {
  const { hasItemBriefAccess } = buildAccessHooks([
    { id: 107, claimed_by_user_id: null, production_state: "ready_for_publish", publication_state: "draft" },
  ]);

  assert.equal(hasItemBriefAccess(makeAdminRequest(), 107), false);
});

test("admin has assignment and submission access to own assignment only", () => {
  const { hasAssignmentAccess, hasAssignmentSubmissionAccess } = buildAccessHooks();
  const own = { assignment_kind: "field", assignee_user_id: ADMIN_ID, assigned_by_user_id: ADMIN_ID };
  const owners = { assignment_kind: "field", assignee_user_id: OWNER_ID, assigned_by_user_id: OWNER_ID };

  assert.equal(hasAssignmentAccess(makeAdminRequest(), own), true);
  assert.equal(hasAssignmentSubmissionAccess(makeAdminRequest(), own), true);
  assert.equal(hasAssignmentAccess(makeAdminRequest(), owners), false);
  assert.equal(hasAssignmentSubmissionAccess(makeAdminRequest(), owners), false);
});

test("admin mutates own-claimed item only when the route passes allowSelf", () => {
  const { ensureItemMutationAccess } = buildAccessHooks();
  const item = { id: 101, claimed_by_user_id: ADMIN_ID };

  const allowed = makeResponse();
  assert.equal(ensureItemMutationAccess(makeAdminRequest(), allowed, item, { allowSelf: true }), true);
  assert.equal(allowed.statusCode, 200);

  const denied = makeResponse();
  assert.equal(ensureItemMutationAccess(makeAdminRequest(), denied, item), false);
  assert.equal(denied.statusCode, 403);
});
