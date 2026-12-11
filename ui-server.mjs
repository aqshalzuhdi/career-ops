#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(rootDir, "web");
const webServer = path.join(webDir, "server.mjs");

if (!existsSync(webServer)) {
  console.error("web/server.mjs not found. Please run `npm --prefix web ci` first.");
  process.exit(1);
}

const args = process.argv.slice(2);
const cmd = args.length > 0 ? args : [existsSync(path.join(webDir, ".next")) ? "start" : "dev"];
const env = {
  ...process.env,
  CAREER_OPS_MULTI_USER: process.env.CAREER_OPS_MULTI_USER ?? "1",
  CAREER_OPS_WEB_ALLOWED_HOSTS: process.env.CAREER_OPS_WEB_ALLOWED_HOSTS ?? "*",
  PORT: process.env.PORT ?? "3000",
};

const result = spawnSync(process.execPath, [webServer, ...cmd], {
  cwd: webDir,
  env,
  stdio: "inherit",
});

process.exit(result.status ?? 1);
