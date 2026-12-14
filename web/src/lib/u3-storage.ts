import fs from "node:fs";
import path from "node:path";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { isSyncableTextRelPath } from "@/lib/user-text-sync";

const FILE_MODE_DIRS = ["documents/", "output/", "reports/", "jds/", "writing-samples/", "interview-prep/"];
const FILE_MODE_NAMES = new Set(["cv.md"]);
const SKIP_EXACT = new Set([".env", "ai-providers.json", "ai-models.json", ".ds_store"]);
const MAX_U3_BYTES = 50 * 1024 * 1024;
const U3_SYNC_TTL_MS = 30_000;

const MIME_MAP: Record<string, string> = {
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

const globalForU3 = globalThis as typeof globalThis & {
  __coU3EnvLoaded?: boolean;
  __coU3Client?: S3Client;
  __coU3SyncLast?: Map<string, number>;
  __coU3SyncInflight?: Map<string, Promise<void>>;
};

function loadU3EnvOnce(): void {
  if (globalForU3.__coU3EnvLoaded) return;
  globalForU3.__coU3EnvLoaded = true;
  try {
    const root = resolveCodeRoot(process.cwd(), process.env);
    const envPath = path.join(root, ".env.u3");
    if (!fs.existsSync(envPath)) return;
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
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
  } catch {
  }
}

function getU3Config() {
  loadU3EnvOnce();
  const endpoint = (process.env.U3_ENDPOINT || process.env.S3_ENDPOINT || "https://u3.altare.global").trim();
  const region = (process.env.U3_REGION || process.env.S3_REGION || "auto").trim();
  const bucket = (process.env.U3_BUCKET || process.env.S3_BUCKET || "").trim();
  const accessKeyId = (process.env.U3_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = (process.env.U3_SECRET_ACCESS_KEY || process.env.S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  return { endpoint, region, bucket, accessKeyId, secretAccessKey };
}

export function isU3Enabled(): boolean {
  loadU3EnvOnce();
  if (process.env.CAREER_OPS_U3 === "0" || process.env.CAREER_OPS_STORAGE === "file") return false;
  const cfg = getU3Config();
  return Boolean(cfg.endpoint && cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey);
}

function getS3Client(): { client: S3Client; bucket: string } {
  const cfg = getU3Config();
  if (!globalForU3.__coU3Client) {
    globalForU3.__coU3Client = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }
  return { client: globalForU3.__coU3Client, bucket: cfg.bucket };
}

function getUserRootDir(username: string): string {
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) throw new Error("Invalid username");
  return path.join(resolveCodeRoot(process.cwd(), process.env), "users", safe);
}

export function isU3SyncableRelPath(relPath: string): boolean {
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

function walkU3Files(dir: string, baseDir: string, out: Map<string, { abs: string; mtimeMs: number; size: number }>): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkU3Files(full, baseDir, out);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).replace(/\\/g, "/");
      if (!isU3SyncableRelPath(rel)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size <= MAX_U3_BYTES) {
          out.set(rel, { abs: full, mtimeMs: Math.floor(st.mtimeMs), size: st.size });
        }
      } catch {
      }
    }
  }
}

function inferContentType(relPath: string): string {
  const ext = path.posix.extname(relPath.toLowerCase());
  return MIME_MAP[ext] || "application/octet-stream";
}

async function bodyToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0);
  if (Buffer.isBuffer(body)) return body;
  const obj = body as { transformToByteArray?: () => Promise<Uint8Array>; [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array> };
  if (typeof obj.transformToByteArray === "function") {
    return Buffer.from(await obj.transformToByteArray());
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function pushUserFileToU3(username: string, relPath: string): Promise<void> {
  if (!isU3Enabled()) return;
  const target = username.trim().toLowerCase();
  const rel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!target || !isU3SyncableRelPath(rel)) return;
  const abs = path.join(getUserRootDir(target), rel);
  if (!fs.existsSync(abs)) return;
  const st = fs.statSync(abs);
  if (!st.isFile() || st.size > MAX_U3_BYTES) return;
  const { client, bucket } = getS3Client();
  const key = `users/${target}/${rel}`;
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: fs.readFileSync(abs),
      ContentType: inferContentType(rel),
    }),
  );
}

export async function deleteUserFileFromU3(username: string, relPath: string): Promise<void> {
  if (!isU3Enabled()) return;
  const target = username.trim().toLowerCase();
  const rel = relPath.replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (!target || !rel || rel.includes("..")) return;
  const { client, bucket } = getS3Client();
  const exactKey = `users/${target}/${rel}`;
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: exactKey }));
  } catch {
  }
  try {
    const dirPrefix = `${exactKey}/`;
    const listed = await client.send(new ListObjectsV2Command({ Bucket: bucket }));
    const keys = (listed.Contents || []).map((c) => c.Key).filter((k): k is string => Boolean(k && k.startsWith(dirPrefix)));
    if (keys.length > 0) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: keys.map((Key) => ({ Key })) },
        }),
      );
    }
  } catch {
  }
}

export async function syncUserFilesWithU3(username: string): Promise<void> {
  if (!isU3Enabled()) return;
  const target = username.trim().toLowerCase();
  if (!target) return;

  if (!globalForU3.__coU3SyncLast) globalForU3.__coU3SyncLast = new Map();
  if (!globalForU3.__coU3SyncInflight) globalForU3.__coU3SyncInflight = new Map();

  const last = globalForU3.__coU3SyncLast.get(target) || 0;
  if (Date.now() - last < U3_SYNC_TTL_MS) return;

  const existing = globalForU3.__coU3SyncInflight.get(target);
  if (existing) return existing;

  const task = (async () => {
    try {
      const { client, bucket } = getS3Client();
      const userRoot = getUserRootDir(target);
      const localFiles = new Map<string, { abs: string; mtimeMs: number; size: number }>();
      walkU3Files(userRoot, userRoot, localFiles);

      const prefix = `users/${target}/`;
      const remoteFiles = new Map<string, { key: string; mtimeMs: number; size: number }>();
      let continuationToken: string | undefined;

      do {
        const res = await client.send(
          new ListObjectsV2Command({
            Bucket: bucket,
            ContinuationToken: continuationToken,
          }),
        );
        for (const obj of res.Contents || []) {
          if (!obj.Key || !obj.Key.startsWith(prefix)) continue;
          const rel = obj.Key.slice(prefix.length);
          if (!rel || !isU3SyncableRelPath(rel)) continue;
          remoteFiles.set(rel, {
            key: obj.Key,
            mtimeMs: obj.LastModified ? obj.LastModified.getTime() : 0,
            size: obj.Size || 0,
          });
        }
        continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (continuationToken);

      for (const [rel, remote] of remoteFiles.entries()) {
        const loc = localFiles.get(rel);
        if (!loc || remote.mtimeMs > loc.mtimeMs + 2000) {
          const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key: remote.key }));
          const buf = await bodyToBuffer(obj.Body);
          const abs = path.join(userRoot, rel);
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, buf);
          const sec = (remote.mtimeMs || Date.now()) / 1000;
          try {
            fs.utimesSync(abs, sec, sec);
          } catch {
          }
        }
      }

      for (const [rel, loc] of localFiles.entries()) {
        const remote = remoteFiles.get(rel);
        if (!remote || loc.mtimeMs > remote.mtimeMs + 2000) {
          const key = `users/${target}/${rel}`;
          await client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: key,
              Body: fs.readFileSync(loc.abs),
              ContentType: inferContentType(rel),
            }),
          );
        }
      }

      globalForU3.__coU3SyncLast?.set(target, Date.now());
    } catch {
    } finally {
      globalForU3.__coU3SyncInflight?.delete(target);
    }
  })();

  globalForU3.__coU3SyncInflight.set(target, task);
  await task;
}
