import assert from "node:assert/strict";
import test from "node:test";
import { buildFieldWorkSubmitBody } from "../server/public/field-work-core.js";

const baseArticlePayload = { additional_text: "เห็นป้ายติดตั้งเรียบร้อยแล้ว" };
const baseAssets = [{ id: 1, file_name: "a.jpg", mime_type: "image/jpeg", public_url: "https://x/a.jpg" }];

test("buildFieldWorkSubmitBody: jobState outside the submittable list returns an error", () => {
  const { body, error } = buildFieldWorkSubmitBody({
    jobState: "submitted",
    articlePayload: baseArticlePayload,
    assets: baseAssets,
    mustCapture: [],
    curation: null,
  });
  assert.equal(body, undefined);
  assert.equal(typeof error, "string");
  assert.ok(error.length > 0);
});

test("buildFieldWorkSubmitBody: empty additional_text returns an error", () => {
  const { body, error } = buildFieldWorkSubmitBody({
    jobState: "assigned",
    articlePayload: { additional_text: "   " },
    assets: baseAssets,
    mustCapture: [],
    curation: null,
  });
  assert.equal(body, undefined);
  assert.equal(typeof error, "string");
  assert.ok(error.length > 0);
});

test("buildFieldWorkSubmitBody: no assets returns an error", () => {
  const { body, error } = buildFieldWorkSubmitBody({
    jobState: "assigned",
    articlePayload: baseArticlePayload,
    assets: [],
    mustCapture: [],
    curation: null,
  });
  assert.equal(body, undefined);
  assert.equal(typeof error, "string");
  assert.ok(error.length > 0);
});

test("buildFieldWorkSubmitBody: assigned builds a submit action", () => {
  const { body, error } = buildFieldWorkSubmitBody({
    jobState: "assigned",
    articlePayload: baseArticlePayload,
    assets: baseAssets,
    mustCapture: [],
    curation: null,
  });
  assert.equal(error, undefined);
  assert.equal(body.action, "submit");
});

test("buildFieldWorkSubmitBody: revision_requested builds a resubmit action", () => {
  const { body, error } = buildFieldWorkSubmitBody({
    jobState: "revision_requested",
    articlePayload: baseArticlePayload,
    assets: baseAssets,
    mustCapture: [],
    curation: null,
  });
  assert.equal(error, undefined);
  assert.equal(body.action, "resubmit");
});

test("buildFieldWorkSubmitBody: every asset id lands in media_payload_json.assets, and a falsy curation omits field_return_payload_json", () => {
  const assets = [
    { id: 1, file_name: "a.jpg", mime_type: "image/jpeg", public_url: "https://x/a.jpg" },
    { id: 2, file_name: "b.mp4", mime_type: "video/mp4", public_url: "https://x/b.mp4" },
  ];
  const { body, error } = buildFieldWorkSubmitBody({
    jobState: "assigned",
    articlePayload: baseArticlePayload,
    assets,
    mustCapture: [],
    curation: null,
  });
  assert.equal(error, undefined);
  const mediaIds = body.media_payload_json.assets.map((a) => String(a.id));
  assets.forEach((asset) => assert.ok(mediaIds.includes(String(asset.id))));
  assert.equal(Object.prototype.hasOwnProperty.call(body, "field_return_payload_json"), false);
});
