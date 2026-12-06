import assert from "node:assert/strict";
import test from "node:test";

import {
  resolveQueueBucket,
  getPreparationQueueItems,
  sortRawItems,
  rawItemMatchesSearch,
} from "../server/public/raw-queue.js";

const rawPrepItem = { production_state: "collected", publication_state: "draft" };
const fieldPackReviewItem = { production_state: "collected", publication_state: "draft", current_field_pack_id: 5 };
const publishedItem = { production_state: "completed" };

test("resolveQueueBucket: collected + draft, no field pack -> raw_prep", () => {
  assert.equal(resolveQueueBucket(rawPrepItem), "raw_prep");
});

test("resolveQueueBucket: collected + draft, with field pack pointer -> field_pack_review", () => {
  assert.equal(resolveQueueBucket(fieldPackReviewItem), "field_pack_review");
});

test("resolveQueueBucket: completed production_state -> published", () => {
  assert.equal(resolveQueueBucket(publishedItem), "published");
});

test("resolveQueueBucket: isUnknown callback reports unknown_workflow", () => {
  assert.equal(resolveQueueBucket({ production_state: "collected" }, { isUnknown: () => true }), "unknown_workflow");
});

test("getPreparationQueueItems keeps raw_prep and field_pack_review, drops published", () => {
  const result = getPreparationQueueItems([rawPrepItem, fieldPackReviewItem, publishedItem]);
  assert.equal(result.length, 2);
  assert.deepEqual(result, [rawPrepItem, fieldPackReviewItem]);
});

test("sortRawItems: id_asc orders items 1, 2, 3", () => {
  const result = sortRawItems([{ id: 1 }, { id: 3 }, { id: 2 }], "id_asc");
  assert.deepEqual(result.map((item) => item.id), [1, 2, 3]);
});

test("rawItemMatchesSearch matches item id with #", () => {
  assert.equal(rawItemMatchesSearch({ id: 63, title: "ลาบเป็ด" }, "#63"), true);
});
