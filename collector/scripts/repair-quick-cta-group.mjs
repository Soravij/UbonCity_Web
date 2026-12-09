import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

import { resolvePaths } from "../config/paths.mjs";
import { openDatabase } from "../db/client.mjs";
import { createRepository } from "../db/repository.mjs";
import { ensureCtaContactGroup } from "../server/cta-requested-checks.mjs";
import { syncCtaSuggestionsIntoRequestedChecks } from "../services/workflow.mjs";

// Repairs a quick-started field assignment whose field pack / handoff snapshot lack the cta_contact group.
//   node collector/scripts/repair-quick-cta-group.mjs --assignment <id> [--apply]
// Default is dry-run: the live DB is opened read-only and the same repair runs against a throwaway
// copy (VACUUM INTO), so nothing is written to the live DB. --apply runs in one repo.withTransaction.
// The new snapshot is a new row (readers take the latest row per assignment); only
// requested_checks is replaced, every other field of the previous snapshot package is kept as-is.

function readCliOption(name) {
  const idx = process.argv.indexOf(name);
  return idx === -1 ? "" : String(process.argv[idx + 1] ?? "").trim();
}

function summarizeGroups(requestedChecks) {
  const groups = Array.isArray(requestedChecks?.groups) ? requestedChecks.groups : [];
  return groups.map((g) => `${g?.group_key}(${Array.isArray(g?.checks) ? g.checks.length : 0})`);
}

function runRepair(db, repo, assignmentId, actor) {
  return repo.withTransaction(() => {
    const assignment = repo.getAssignmentById(assignmentId);
    if (!assignment) throw new Error(`assignment ${assignmentId} not found`);
    if (String(assignment.assignment_kind || "").toLowerCase() !== "field") throw new Error("field assignments only");
    const itemId = Number(assignment.content_item_id || 0);
    const item = repo.getItem(itemId);
    if (!item) throw new Error(`item ${itemId} not found`);
    const fieldPack = repo.getCurrentFieldPackByItem(itemId);
    if (!fieldPack) throw new Error("no current field pack");
    const previous = repo.getLatestAssignmentHandoffByAssignment(assignmentId);
    if (!previous?.handoff_package_json) throw new Error("assignment has no handoff snapshot");

    const out = {
      assignment_id: assignmentId,
      item_id: itemId,
      field_pack_id: fieldPack.id,
      previous_snapshot_id: previous.id,
      field_pack_before: summarizeGroups(fieldPack.requested_checks_json),
      snapshot_before: summarizeGroups(previous.handoff_package_json.requested_checks),
    };

    const ensured = ensureCtaContactGroup(fieldPack.requested_checks_json, item.type);
    if (ensured.changed) {
      const next = syncCtaSuggestionsIntoRequestedChecks(ensured.value, fieldPack.ai_cta_contact_json) || ensured.value;
      repo.updateFieldPack(fieldPack.id, { requested_checks_json: next, updated_by: actor });
    }
    const packAfter = repo.getCurrentFieldPackByItem(itemId);
    out.field_pack_after = summarizeGroups(packAfter.requested_checks_json);
    out.field_pack_changed = ensured.changed;

    const hasCtaInSnapshot = (previous.handoff_package_json.requested_checks?.groups || [])
      .some((g) => g?.group_key === "cta_contact");
    if (hasCtaInSnapshot) {
      out.snapshot_after = out.snapshot_before;
      out.snapshot_changed = false;
      out.note = "snapshot already has cta_contact; nothing to do";
      return out;
    }

    const preview = repo.buildAssignmentHandoffPreview(itemId);
    const freshChecks = preview?.handoff_package?.requested_checks || null;
    if (!freshChecks?.groups?.some((g) => g?.group_key === "cta_contact")) {
      throw new Error("rebuilt handoff package still has no cta_contact group");
    }
    const newPackage = { ...previous.handoff_package_json, requested_checks: freshChecks };
    db.prepare(`
      INSERT INTO content_assignment_handoff_snapshots (
        assignment_id, content_item_id, readiness_brief_id, handoff_package_json, guard_status, force_reason, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      assignmentId,
      itemId,
      previous.readiness_brief_id ?? null,
      JSON.stringify(newPackage),
      previous.guard_status || "ready",
      previous.force_reason ?? null,
      actor
    );
    const latest = repo.getLatestAssignmentHandoffByAssignment(assignmentId);
    out.new_snapshot_id = latest?.id || null;
    out.snapshot_after = summarizeGroups(latest?.handoff_package_json?.requested_checks);
    out.snapshot_changed = true;
    out.accepted_handoff_snapshot_id = assignment.accepted_handoff_snapshot_id ?? null;
    return out;
  });
}

function main() {
  const assignmentId = Number(readCliOption("--assignment") || 0) || 0;
  const apply = process.argv.includes("--apply");
  if (!assignmentId) throw new Error("Usage: node collector/scripts/repair-quick-cta-group.mjs --assignment <id> [--apply]");

  const collectorRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const dirs = resolvePaths(collectorRoot);
  const schemaPath = path.join(dirs.rootDir, "database", "schema.sql");
  const actor = String(process.env.COLLECTOR_REPAIR_ACTOR || "script:repair-quick-cta-group").trim();

  let targetPath = dirs.dbPath;
  let tmpDir = null;
  if (!apply) {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cta-repair-dryrun-"));
    targetPath = path.join(tmpDir, "copy.sqlite");
    const live = new DatabaseSync(dirs.dbPath, { readOnly: true });
    try { live.exec(`VACUUM INTO '${targetPath.replace(/'/g, "''")}'`); } finally { live.close(); }
  }
  const db = openDatabase(targetPath, schemaPath);
  try {
    const repo = createRepository(db);
    const result = runRepair(db, repo, assignmentId, actor);
    console.log(JSON.stringify({ mode: apply ? "APPLY" : "DRY-RUN (copy; live DB untouched)", ...result }, null, 2));
  } finally {
    db.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

try { main(); } catch (err) {
  console.error(String(err?.stack || err?.message || err));
  process.exitCode = 1;
}
