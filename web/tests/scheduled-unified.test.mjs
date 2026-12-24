import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { scanEngineDetail, scanEngineLabel } from "../src/lib/schedule-label.mjs";
import { scanCustomPortalUrls } from "../scripts/portal-explorer-worker.mjs";

test("schedule-label supports vault and hybrid engines", () => {
  assert.equal(scanEngineLabel("full"), "All job boards");
  assert.equal(scanEngineLabel("portals"), "Saved companies");
  assert.match(scanEngineLabel("vault"), /vault/i);
  assert.match(scanEngineLabel("hybrid"), /vault/i);
  assert.match(scanEngineDetail("vault"), /Pintarnya/i);
  assert.match(scanEngineDetail("vault"), /MakaryoHub/i);
  assert.match(scanEngineDetail("hybrid"), /public ATS/i);
});

test("scanCustomPortalUrls blocks SSRF URLs and logs error trace", async () => {
  const execLogs = [];
  const mockPool = {
    async query(sql) {
      if (sql.includes("FROM co_user_backoffice_config")) return [[]];
      return [[]];
    },
    async execute(sql, params) {
      execLogs.push({ sql, params });
      return [{ affectedRows: 1 }];
    },
  };

  const out = await scanCustomPortalUrls(mockPool, {
    owner: "aqshal",
    urls: ["http://127.0.0.1:3000/admin", "javascript:alert(1)"],
  });

  assert.equal(out.found, 0);
  assert.equal(out.queued, 0);
  assert.ok(execLogs.filter((e) => e.sql.includes("co_error_logs")).length >= 2);
});

test("scheduled-jobs UI and mysql-queue-worker wire vault, hybrid, and customPortals", () => {
  const ts = fs.readFileSync(new URL("../src/lib/scheduled-jobs.ts", import.meta.url), "utf8");
  assert.ok(ts.includes('"vault"') && ts.includes('"hybrid"'));
  assert.ok(ts.includes("customPortals"));
  assert.ok(ts.includes("validateSafeExternalUrl"));

  const createModal = fs.readFileSync(new URL("../src/components/scheduled-scans/create-job-modal.tsx", import.meta.url), "utf8");
  assert.ok(createModal.includes('value="vault"') && createModal.includes('value="hybrid"'));
  assert.ok(createModal.includes("customPortals"));

  const editModal = fs.readFileSync(new URL("../src/components/scheduled-scans/edit-job-modal.tsx", import.meta.url), "utf8");
  assert.ok(editModal.includes('value="vault"') && editModal.includes('value="hybrid"'));
  assert.ok(editModal.includes("customPortals"));

  const worker = fs.readFileSync(new URL("../../scripts/mysql-queue-worker.mjs", import.meta.url), "utf8");
  assert.ok(worker.includes("scanCustomPortalUrls"));
  assert.ok(worker.includes('schedEngine === "vault" || schedEngine === "hybrid"'));
});
