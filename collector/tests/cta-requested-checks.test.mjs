import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { CTA_CONTACT_GROUP_TEMPLATE, ensureCtaContactGroup } from "../server/cta-requested-checks.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KEYS = ["phone", "line_url", "facebook_url", "website_url"];

test("place with empty groups gets cta_contact with every check requested", () => {
  const r = ensureCtaContactGroup({ version: 1, groups: [] }, "place");
  assert.equal(r.changed, true);
  const g = r.value.groups.find((x) => x.group_key === "cta_contact");
  assert.ok(g);
  assert.deepEqual(g.checks.map((c) => c.key), KEYS);
  assert.ok(g.checks.every((c) => c.requested === true && c.suggested_value === null && c.source === null));
});

test("existing cta_contact group is not duplicated", () => {
  const input = { version: 1, groups: [{ group_key: "cta_contact", group_label: "x", checks: [] }] };
  const r = ensureCtaContactGroup(input, "place");
  assert.equal(r.changed, false);
  assert.equal(r.value.groups.length, 1);
});

test("non-place type is unchanged", () => {
  const r = ensureCtaContactGroup({ version: 1, groups: [] }, "article");
  assert.equal(r.changed, false);
  assert.equal(r.value.groups.length, 0);
});

test("null and string input fall back to a default shape without throwing", () => {
  for (const input of [null, "garbage"]) {
    const r = ensureCtaContactGroup(input, "place");
    assert.equal(r.changed, true);
    assert.equal(r.value.version, 1);
    assert.equal(r.value.groups.length, 1);
  }
});

test("template matches item-editor.js group_key and check keys", () => {
  const src = fs.readFileSync(path.join(root, "server/public/item-editor.js"), "utf8");
  const start = src.indexOf("const REQUESTED_CHECK_GROUP_TEMPLATES");
  assert.ok(start >= 0);
  const block = src.slice(start, src.indexOf("];", start));
  assert.match(block, /group_key: "cta_contact"/);
  const editorKeys = [...block.matchAll(/\{ key: "([a-z_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(editorKeys, KEYS);
  assert.equal(CTA_CONTACT_GROUP_TEMPLATE.group_key, "cta_contact");
  assert.deepEqual(CTA_CONTACT_GROUP_TEMPLATE.checks.map((c) => c.key), editorKeys);
});
