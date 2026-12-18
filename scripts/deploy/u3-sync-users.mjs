#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const usersRoot = path.join(repoRoot, "users");
const webPkgJson = path.join(repoRoot, "web", "package.json");
const require = createRequire(webPkgJson);

const {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} = require("@aws-sdk/client-s3");

const FILE_MODE_DIRS = [
  "documents/",
  "output/",
  "reports/",
  "jds/",
  "writing-samples/",
  "interview-prep/",
  "data/templates/",
  "templates/",
  ".career-ops-web/pipeline-cv-refs/",
  ".career-ops-web/runs/",
];
const FILE_MODE_NAMES = new Set(["cv.md"]);
const SKIP_EXACT = new Set([".env", "ai-providers.json", "ai-models.json", ".ds_store"]);
const MAX_U3_BYTES = 50 * 1024 * 1024;
const DRY_RUN = process.argv.includes("--dry-run");

const MIME_MAP = {
  ".pdf": "application/pdf",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".json": "application/json",
  ".html": "text/html",
  ".yml": "text/yaml",
  ".yaml": "text/yaml",
  ".csv": "text/csv",
  ".tsv": "text/tab-separated-values",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".zip": "application/zip",
};

function loadEnvFile(filename) {
  const envPath = path.join(repoRoot, filename);
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    if (key && !(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile(".env.u3");

if (process.env.CAREER_OPS_U3 === "0" || process.env.CAREER_OPS_STORAGE === "file") {
  console.log("[co-u3-sync] skipped (U3 disabled)");
  process.exit(0);
}

const endpoint = (process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
const region = (process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
const bucket = (process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
const accessKeyId = (process.env.U3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
const secretAccessKey = (process.env.U3_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();

if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
  console.log("[co-u3-sync] skipped (missing U3 credentials in .env.u3)");
  process.exit(0);
}

const client = new S3Client({
  endpoint,
  region,
  forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey },
});

function inferContentType(relPath) {
  return MIME_MAP[path.extname(relPath).toLowerCase()] || "application/octet-stream";
}

function shouldSyncRelPath(relPath) {
  const rel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const lower = rel.toLowerCase();
  const base = path.basename(lower);
  if (!rel || SKIP_EXACT.has(base)) return false;
  if (FILE_MODE_NAMES.has(lower)) return true;
  return FILE_MODE_DIRS.some((dir) => lower.startsWith(dir));
}

function walkUserFiles(root, dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkUserFiles(root, abs, out);
      continue;
    }
    if (!entry.isFile()) continue;
    const rel = path.relative(root, abs).replace(/\\/g, "/");
    if (!shouldSyncRelPath(rel)) continue;
    const st = fs.statSync(abs);
    if (st.size > MAX_U3_BYTES) continue;
    out.set(rel, { abs, mtimeMs: st.mtimeMs, size: st.size });
  }
}

async function bodyToBuffer(body) {
  if (!body) return Buffer.alloc(0);
  if (typeof body.transformToByteArray === "function") {
    return Buffer.from(await body.transformToByteArray());
  }
  const chunks = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function listRemoteFiles(username) {
  const prefix = `users/${username}/`;
  const map = new Map();
  let ContinuationToken;
  do {
    const res = await client.send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken }),
    );
    for (const item of res.Contents || []) {
      if (!item.Key || !item.Key.startsWith(prefix)) continue;
      const rel = item.Key.slice(prefix.length);
      if (!shouldSyncRelPath(rel)) continue;
      map.set(rel, {
        key: item.Key,
        mtimeMs: item.LastModified ? item.LastModified.getTime() : 0,
        size: item.Size || 0,
      });
    }
    ContinuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (ContinuationToken);
  return map;
}

async function readTombstones(username) {
  try {
    const obj = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: `tombstones/${username}.json` }),
    );
    const buf = await bodyToBuffer(obj.Body);
    const parsed = JSON.parse(buf.toString("utf8"));
    return parsed && typeof parsed === "object" ? parsed : { files: {} };
  } catch {
    return { files: {} };
  }
}

async function syncUser(username) {
  const userRoot = path.join(usersRoot, username);
  const localFiles = new Map();
  walkUserFiles(userRoot, userRoot, localFiles);

  const [remoteFiles, tombstones] = await Promise.all([
    listRemoteFiles(username),
    readTombstones(username),
  ]);

  let pulled = 0;
  let pushed = 0;
  let removed = 0;

  for (const [rel, remote] of remoteFiles.entries()) {
    const loc = localFiles.get(rel);
    if (!loc || remote.mtimeMs > loc.mtimeMs + 2000) {
      if (!DRY_RUN) {
        const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key: remote.key }));
        const buf = await bodyToBuffer(obj.Body);
        const abs = path.join(userRoot, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, buf);
        const sec = (remote.mtimeMs || Date.now()) / 1000;
        try { fs.utimesSync(abs, sec, sec); } catch {}
      }
      pulled++;
    }
  }

  for (const [rel, loc] of localFiles.entries()) {
    const remote = remoteFiles.get(rel);
    const deletedAt = Math.max(tombstones.resetAt || 0, tombstones.files?.[rel] || 0);
    if (!remote && deletedAt > 0 && loc.mtimeMs <= deletedAt + 2000) {
      if (!DRY_RUN) {
        try { fs.rmSync(loc.abs, { force: true }); } catch {}
      }
      removed++;
      continue;
    }
    if (!remote || loc.mtimeMs > remote.mtimeMs + 2000) {
      if (!DRY_RUN) {
        await client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: `users/${username}/${rel}`,
            Body: fs.readFileSync(loc.abs),
            ContentType: inferContentType(rel),
          }),
        );
      }
      pushed++;
    }
  }

  return { pulled, pushed, removed };
}

async function main() {
  if (!fs.existsSync(usersRoot)) {
    console.log("[co-u3-sync] no users/ directory");
    return;
  }
  const users = fs
    .readdirSync(usersRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name.trim().toLowerCase())
    .sort();

  let totalPulled = 0;
  let totalPushed = 0;
  let totalRemoved = 0;
  let errors = 0;

  for (const username of users) {
    try {
      const r = await syncUser(username);
      totalPulled += r.pulled;
      totalPushed += r.pushed;
      totalRemoved += r.removed;
    } catch (err) {
      errors++;
      console.error(`[co-u3-sync] error user=${username}:`, err instanceof Error ? err.message : String(err));
    }
  }

  const ts = new Date().toISOString();
  console.log(`[co-u3-sync] ${ts} dryRun=${DRY_RUN} users=${users.length} pulled=${totalPulled} pushed=${totalPushed} removed=${totalRemoved} errors=${errors}`);
}

main().catch((err) => {
  console.error("[co-u3-sync] fatal:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
