import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { CTA_CONTACT_GROUP_TEMPLATE, ensureCtaContactGroup } from "../server/cta-requested-checks.mjs";
import { syncCtaSuggestionsIntoRequestedChecks } from "../services/workflow.mjs";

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

function extractArrayLiteral(src, name) {
  const at = src.indexOf(`const ${name}`);
  assert.ok(at >= 0, "template array not found");
  const open = src.indexOf("[", src.indexOf("=", at));
  let depth = 0;
  let quote = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "\"" || ch === "\x27" || ch === "`") quote = ch;
    else if (ch === "[") depth++;
    else if (ch === "]" && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error("unbalanced array literal");
}

test("CTA_CONTACT_GROUP_TEMPLATE deep-equals the cta_contact entry evaluated from item-editor.js", () => {
  const src = fs.readFileSync(path.join(root, "server/public/item-editor.js"), "utf8");
  const literal = extractArrayLiteral(src, "REQUESTED_CHECK_GROUP_TEMPLATES");
  const templates = new Function("return " + literal)();
  const editorGroup = templates.find((g) => g.group_key === "cta_contact");
  assert.ok(editorGroup);
  assert.deepStrictEqual(CTA_CONTACT_GROUP_TEMPLATE, editorGroup);
});

test("sync fills suggested_value on the seeded phone check", () => {
  const seeded = ensureCtaContactGroup({ version: 1, groups: [] }, "place");
  const synced = syncCtaSuggestionsIntoRequestedChecks(seeded.value, { phone: "0812345678" });
  assert.ok(synced);
  const phone = synced.groups.find((g) => g.group_key === "cta_contact").checks.find((c) => c.key === "phone");
  assert.equal(phone.suggested_value, "0812345678");
});

test("cta_contact is placed first and an existing taxonomy group is kept", () => {
  const input = { version: 1, groups: [{ group_key: "taxonomy", group_label: "t", checks: [] }] };
  const r = ensureCtaContactGroup(input, "place");
  assert.equal(r.changed, true);
  assert.equal(r.value.groups[0].group_key, "cta_contact");
  assert.equal(r.value.groups[1].group_key, "taxonomy");
});
