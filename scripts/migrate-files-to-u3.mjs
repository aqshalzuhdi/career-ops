import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const rootDir = path.resolve(import.meta.dirname, "..");
const requireFromWeb = createRequire(path.join(rootDir, "web", "package.json"));
const { S3Client, ListObjectsV2Command, PutObjectCommand } = requireFromWeb("@aws-sdk/client-s3");

const TEXT_EXTS = new Set([".md", ".txt", ".json", ".yml", ".yaml", ".tsv", ".csv", ".html"]);
const TEXT_SKIP_FILES = new Set([".env", "ai-providers.json", "ai-models.json", "cv.md"]);
const FILE_MODE_DIRS = ["documents/", "output/", "reports/", "jds/", "writing-samples/", "interview-prep/"];
const FILE_MODE_NAMES = new Set(["cv.md"]);
const SKIP_EXACT = new Set([".env", "ai-providers.json", "ai-models.json", ".ds_store"]);
const MAX_U3_BYTES = 50 * 1024 * 1024;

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

function loadEnvU3() {
  const envFile = path.join(rootDir, ".env.u3");
  if (!fs.existsSync(envFile)) return;
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim();
    const v = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
    if (k && !(k in process.env)) {
      process.env[k] = v;
    }
  }
}

function isSyncableTextRelPath(relPath) {
  const norm = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!norm || norm.includes("..")) return false;
  const lower = norm.toLowerCase();
  if (FILE_MODE_DIRS.some((d) => lower.startsWith(d))) return false;
  const base = path.posix.basename(lower);
  if (TEXT_SKIP_FILES.has(base) || base.startsWith("resume") || base.startsWith("cv-") || base.startsWith("cv_")) return false;
  return TEXT_EXTS.has(path.posix.extname(base));
}

function isU3SyncableRelPath(relPath) {
  const norm = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!norm || norm.includes("..")) return false;
  const lower = norm.toLowerCase();
  const base = path.posix.basename(lower);
  if (SKIP_EXACT.has(base) || lower.startsWith("config/")) return false;
  if (base.startsWith(".") || base.includes(".tmp") || base.includes(".bak")) return false;
  if (FILE_MODE_NAMES.has(base) || base.startsWith("resume") || base.startsWith("cv-") || base.startsWith("cv_")) return true;
  if (FILE_MODE_DIRS.some((d) => lower.startsWith(d))) return true;
  return !isSyncableTextRelPath(norm);
}

function walkFiles(dir, baseDir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, baseDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      if (!isU3SyncableRelPath(rel)) continue;
      const st = fs.statSync(full);
      if (st.size <= MAX_U3_BYTES) {
        out.push({ rel, abs: full, mtimeMs: Math.floor(st.mtimeMs), size: st.size });
      }
    }
  }
  return out;
}

async function listRemoteObjects(client, bucket, prefix) {
  const map = new Map();
  let continuationToken;
  do {
    const res = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        ContinuationToken: continuationToken,
      }),
    );
    for (const obj of res.Contents || []) {
      if (!obj.Key || !obj.Key.startsWith(prefix)) continue;
      map.set(obj.Key, {
        mtimeMs: obj.LastModified ? obj.LastModified.getTime() : 0,
        size: obj.Size || 0,
      });
    }
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);
  return map;
}

async function main() {
  loadEnvU3();
  const force = process.argv.includes("--force");
  const endpoint = (process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
  const region = (process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
  const bucket = (process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
  const accessKeyId = (process.env.U3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.U3_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();

  if (!bucket || !accessKeyId || !secretAccessKey) {
    console.error("Missing U3_BUCKET, U3_ACCESS_KEY_ID, or U3_SECRET_ACCESS_KEY in .env.u3");
    process.exit(1);
  }

  const client = new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });

  const usersRoot = path.join(rootDir, "users");
  if (!fs.existsSync(usersRoot)) {
    console.log("No users/ directory found.");
    return;
  }

  const remoteMap = await listRemoteObjects(client, bucket, "users/");
  let uploaded = 0;
  let skipped = 0;

  for (const entry of fs.readdirSync(usersRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const username = entry.name.toLowerCase();
    const userDir = path.join(usersRoot, entry.name);
    const files = walkFiles(userDir, userDir);
    for (const f of files) {
      const key = `users/${username}/${f.rel}`;
      const existing = remoteMap.get(key);
      if (!force && existing && existing.size === f.size && existing.mtimeMs >= f.mtimeMs - 2000) {
        skipped += 1;
        continue;
      }
      const ext = path.posix.extname(f.rel.toLowerCase());
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: fs.readFileSync(f.abs),
          ContentType: MIME_MAP[ext] || "application/octet-stream",
        }),
      );
      uploaded += 1;
      console.log(`Uploaded ${key} (${f.size} bytes)`);
    }
  }

  console.log(`Done. Uploaded: ${uploaded}, Skipped: ${skipped}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
