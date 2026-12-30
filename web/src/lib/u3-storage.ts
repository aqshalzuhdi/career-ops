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
import { getServerControlConfigPath, readActivePrimaryStorageProfile } from "@/lib/server-control-active";
import { isSyncableTextRelPath } from "@/lib/user-text-sync";
import { recordErrorLog } from "@/lib/error-logger";

const FILE_MODE_DIRS = ["documents/", "output/", "reports/", "jds/", "writing-samples/", "interview-prep/", "data/templates/", "templates/", ".career-ops-web/pipeline-cv-refs/", ".career-ops-web/runs/"];
const FILE_MODE_NAMES = new Set(["cv.md"]);
const SKIP_EXACT = new Set([".env", "ai-providers.json", "ai-models.json", ".ds_store"]);
const MAX_U3_BYTES = 50 * 1024 * 1024;
const U3_SYNC_TTL_MS = 30_000;
const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

type TombstoneManifest = {
  resetAt?: number;
  files: Record<string, number>;
};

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
  __coU3ClientKey?: string;
  __coU3BootstrapClient?: S3Client;
  __coU3ConfigSyncAt?: number;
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
  if (readActivePrimaryStorageProfile()) return true;
  const cfg = getU3Config();
  return Boolean(cfg.endpoint && cfg.bucket && cfg.accessKeyId && cfg.secretAccessKey);
}

export function getActiveStorageSource(): {
  source: "profile" | "env";
  profileId: string | null;
  provider: string;
  endpoint: string;
  bucket: string;
} {
  loadU3EnvOnce();
  const active = readActivePrimaryStorageProfile();
  if (active) {
    return {
      source: "profile",
      profileId: active.id,
      provider: active.provider,
      endpoint: active.endpoint,
      bucket: active.bucket,
    };
  }
  const cfg = getU3Config();
  return {
    source: "env",
    profileId: null,
    provider: "u3",
    endpoint: cfg.endpoint,
    bucket: cfg.bucket,
  };
}

function getBootstrapS3Client(): { client: S3Client; bucket: string } | null {
  loadU3EnvOnce();
  const cfg = getU3Config();
  if (!cfg.endpoint || !cfg.bucket || !cfg.accessKeyId || !cfg.secretAccessKey) return null;
  if (!globalForU3.__coU3BootstrapClient) {
    globalForU3.__coU3BootstrapClient = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
  }
  return { client: globalForU3.__coU3BootstrapClient, bucket: cfg.bucket };
}

function getS3Client(): { client: S3Client; bucket: string } {
  const active = readActivePrimaryStorageProfile();
  const nextKey = active ? active.signature : "env:default";
  if (!globalForU3.__coU3Client || globalForU3.__coU3ClientKey !== nextKey) {
    const cfg = active || getU3Config();
    globalForU3.__coU3Client = new S3Client({
      endpoint: cfg.endpoint,
      region: cfg.region,
      forcePathStyle: true,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey,
      },
    });
    globalForU3.__coU3ClientKey = nextKey;
    return { client: globalForU3.__coU3Client, bucket: cfg.bucket };
  }
  const cfg = active || getU3Config();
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

async function listUserRemoteObjects(username: string): Promise<Map<string, { key: string; mtimeMs: number; size: number }>> {
  const { client, bucket } = getS3Client();
  const prefix = `users/${username}/`;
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

  return remoteFiles;
}

async function readTombstones(username: string): Promise<TombstoneManifest> {
  const { client, bucket } = getS3Client();
  try {
    const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key: `tombstones/${username}.json` }));
    const buf = await bodyToBuffer(obj.Body);
    const parsed = JSON.parse(buf.toString("utf8")) as Partial<TombstoneManifest>;
    return {
      resetAt: typeof parsed.resetAt === "number" ? parsed.resetAt : undefined,
      files: parsed.files && typeof parsed.files === "object" ? parsed.files : {},
    };
  } catch {
    return { files: {} };
  }
}

async function writeTombstones(username: string, manifest: TombstoneManifest): Promise<void> {
  const { client, bucket } = getS3Client();
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  const pruned: Record<string, number> = {};
  for (const [k, ts] of Object.entries(manifest.files || {})) {
    if (typeof ts === "number" && ts >= cutoff) {
      pruned[k] = ts;
    }
  }
  const clean: TombstoneManifest = {
    ...(manifest.resetAt ? { resetAt: manifest.resetAt } : {}),
    files: pruned,
  };
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: `tombstones/${username}.json`,
      Body: JSON.stringify(clean),
      ContentType: "application/json",
    }),
  );
}

async function recordTombstones(username: string, relPaths: string[]): Promise<void> {
  if (relPaths.length === 0) return;
  try {
    const manifest = await readTombstones(username);
    const now = Date.now();
    for (const rel of relPaths) {
      manifest.files[rel] = now;
    }
    await writeTombstones(username, manifest);
  } catch {
  }
}


function isU3NotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.name === "NoSuchKey" ||
    e.Code === "NoSuchKey" ||
    e.name === "NotFound" ||
    e.$metadata?.httpStatusCode === 404
  );
}

export async function pullUserFileFromU3(username: string, relPath: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const target = username.trim().toLowerCase();
  const rel = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!target || !isU3SyncableRelPath(rel)) return false;
  const abs = path.join(getUserRootDir(target), rel);
  try {
    const { client, bucket } = getS3Client();
    const obj = await client.send(new GetObjectCommand({ Bucket: bucket, Key: `users/${target}/${rel}` }));
    const buf = await bodyToBuffer(obj.Body);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, buf);
    return true;
  } catch (err) {
    if (!isU3NotFoundError(err)) {
      void recordErrorLog({ username: target, source: "u3", method: "GET", path: `u3://users/${target}/${rel}`, status: 500, error: err });
    }
    return false;
  }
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
  const deletedRels = [rel];
  try {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: exactKey }));
  } catch (err) {
    void recordErrorLog({ username: target, source: "u3", method: "DELETE", path: `u3://${exactKey}`, status: 500, error: err });
  }
  try {
    const dirPrefix = `${exactKey}/`;
    const remoteFiles = await listUserRemoteObjects(target);
    const keys: string[] = [];
    for (const [r, info] of remoteFiles.entries()) {
      if (info.key.startsWith(dirPrefix)) {
        keys.push(info.key);
        deletedRels.push(r);
      }
    }
    if (keys.length > 0) {
      for (let i = 0; i < keys.length; i += 1000) {
        await client.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })) },
          }),
        );
      }
    }
  } catch {
  }
  await recordTombstones(target, deletedRels);
}

export async function clearAllUserFilesFromU3(username: string): Promise<void> {
  if (!isU3Enabled()) return;
  const target = username.trim().toLowerCase();
  if (!target) return;
  try {
    const { client, bucket } = getS3Client();
    const remoteFiles = await listUserRemoteObjects(target);
    const keys = Array.from(remoteFiles.values()).map((v) => v.key);
    for (let i = 0; i < keys.length; i += 1000) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })) },
        }),
      );
    }
    await writeTombstones(target, { resetAt: Date.now(), files: {} });
  } catch (err) {
    void recordErrorLog({ username: target, source: "u3", method: "DELETE", path: `u3://users/${target}/*`, status: 500, error: err });
  }
}

export async function pruneMissingUserFilesFromU3(
  username: string,
  dirs: string[] = ["reports/", "output/"],
): Promise<void> {
  if (!isU3Enabled()) return;
  const target = username.trim().toLowerCase();
  if (!target) return;
  try {
    const { client, bucket } = getS3Client();
    const userRoot = getUserRootDir(target);
    const remoteFiles = await listUserRemoteObjects(target);
    const toDelete: { rel: string; key: string }[] = [];
    for (const [rel, info] of remoteFiles.entries()) {
      if (!dirs.some((d) => rel.startsWith(d))) continue;
      const abs = path.join(userRoot, rel);
      if (!fs.existsSync(abs)) {
        toDelete.push({ rel, key: info.key });
      }
    }
    if (toDelete.length === 0) return;
    for (let i = 0; i < toDelete.length; i += 1000) {
      await client.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: toDelete.slice(i, i + 1000).map((x) => ({ Key: x.key })) },
        }),
      );
    }
    await recordTombstones(target, toDelete.map((x) => x.rel));
  } catch (err) {
    void recordErrorLog({ username: target, source: "u3", method: "PRUNE", path: `u3://users/${target}`, status: 500, error: err });
  }
}

export async function syncUserFilesWithU3(username: string, options?: { force?: boolean }): Promise<void> {
  if (!isU3Enabled()) return;
  const target = username.trim().toLowerCase();
  if (!target) return;

  if (!globalForU3.__coU3SyncLast) globalForU3.__coU3SyncLast = new Map();
  if (!globalForU3.__coU3SyncInflight) globalForU3.__coU3SyncInflight = new Map();

  const last = globalForU3.__coU3SyncLast.get(target) || 0;
  if (!options?.force && Date.now() - last < U3_SYNC_TTL_MS) return;

  const existing = globalForU3.__coU3SyncInflight.get(target);
  if (existing) {
    await existing;
    if (!options?.force) return;
  }

  const task = (async () => {
    try {
      const { client, bucket } = getS3Client();
      const userRoot = getUserRootDir(target);
      const localFiles = new Map<string, { abs: string; mtimeMs: number; size: number }>();
      walkU3Files(userRoot, userRoot, localFiles);

      const [remoteFiles, tombstones] = await Promise.all([
        listUserRemoteObjects(target),
        readTombstones(target),
      ]);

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
        const deletedAt = Math.max(tombstones.resetAt || 0, tombstones.files?.[rel] || 0);
        if (!remote && deletedAt > 0 && loc.mtimeMs <= deletedAt + 2000) {
          try {
            fs.rmSync(loc.abs, { force: true });
          } catch {
          }
          continue;
        }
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
    } catch (err) {
      void recordErrorLog({ username: target, source: "u3", method: "SYNC", path: `u3://users/${target}`, status: 500, error: err });
    } finally {
      globalForU3.__coU3SyncInflight?.delete(target);
    }
  })();

  globalForU3.__coU3SyncInflight.set(target, task);
  await task;
}

export async function uploadCorePatchToU3(id: string, filename: string, content: string): Promise<{ u3Key: string; sizeBytes: number } | null> {
  if (!isU3Enabled()) return null;
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "-");
  const u3Key = `core-updates/${id}-${safeName}`;
  const body = Buffer.from(content, "utf8");
  try {
    const { client, bucket } = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: u3Key,
        Body: body,
        ContentType: "text/x-patch; charset=utf-8",
      }),
    );
    return { u3Key, sizeBytes: body.byteLength };
  } catch (err) {
    recordErrorLog({ source: "u3-storage", error: err, context: { action: "uploadCorePatch", u3Key } });
    return null;
  }
}

export async function downloadCorePatchFromU3(u3Key: string): Promise<string | null> {
  if (!isU3Enabled() || !u3Key.startsWith("core-updates/")) return null;
  try {
    const { client, bucket } = getS3Client();
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: u3Key }));
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes).toString("utf8");
  } catch {
    return null;
  }
}

export async function deleteCorePatchFromU3(u3Key: string): Promise<boolean> {
  if (!isU3Enabled() || !u3Key.startsWith("core-updates/")) return false;
  try {
    const { client, bucket } = getS3Client();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: u3Key }));
    return true;
  } catch (err) {
    recordErrorLog({ source: "u3-storage", error: err, context: { action: "deleteCorePatch", u3Key } });
    return false;
  }
}

export async function uploadWebhookProfilesBackupToU3(username: string, content: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/webhook-profiles.json`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: safe,
      error: err,
      context: { operation: "upload_webhook_profiles_backup" },
    });
    return false;
  }
}

export async function downloadWebhookProfilesBackupFromU3(username: string): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/webhook-profiles.json`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    return null;
  }
}

export async function uploadScheduledJobsBackupToU3(username: string, content: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/scheduled-jobs/scheduled-jobs.json`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: safe,
      error: err,
      context: { operation: "upload_scheduled_jobs_backup" },
    });
    return false;
  }
}

export async function downloadScheduledJobsBackupFromU3(username: string): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/scheduled-jobs/scheduled-jobs.json`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || code === "NotFound" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: safe,
      error: err,
      context: { operation: "download_scheduled_jobs_backup" },
    });
    return null;
  }
}

export async function uploadWebhookTypesBackupToU3(username: string, content: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/webhook-types.json`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: safe,
      error: err,
      context: { operation: "upload_webhook_types_backup" },
    });
    return false;
  }
}

export async function downloadWebhookTypesBackupFromU3(username: string): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/webhook-types.json`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: safe,
      error: err,
      context: { operation: "download_webhook_types_backup" },
    });
    return null;
  }
}

export async function uploadPortalsYamlBackupToU3(username: string, yamlContent: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/portals.yml`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(yamlContent, "utf8"),
        ContentType: "application/x-yaml",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: safe,
      error: err,
      context: { operation: "upload_portals_yaml_backup" },
    });
    return false;
  }
}

export async function downloadPortalsYamlBackupFromU3(username: string): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safe = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safe) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safe}/backups/portals.yml`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: safe,
      error: err,
      context: { operation: "download_portals_yaml_backup" },
    });
    return null;
  }
}

export async function uploadScanBreakdownBackupToU3(
  username: string,
  runId: string,
  content: string,
): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  const safeRun = String(runId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
  if (!safeUser || !safeRun) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/scan-breakdowns/${safeRun}.json`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: safeUser,
      error: err,
      context: { operation: "upload_scan_breakdown_backup", runId: safeRun },
    });
    return false;
  }
}

export async function downloadScanBreakdownBackupFromU3(
  username: string,
  runId: string,
): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  const safeRun = String(runId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 120);
  if (!safeUser || !safeRun) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/scan-breakdowns/${safeRun}.json`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    return null;
  }
}

export async function uploadOfferSnapshotBackupToU3(
  username: string,
  jobHash: string,
  content: string,
): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  const safeHash = String(jobHash || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!safeUser || !safeHash) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/offer-snapshots/${safeHash}.json`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: safeUser,
      error: err,
      context: { operation: "upload_offer_snapshot_backup", jobHash: safeHash },
    });
    return false;
  }
}

export async function downloadOfferSnapshotBackupFromU3(
  username: string,
  jobHash: string,
): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  const safeHash = String(jobHash || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
  if (!safeUser || !safeHash) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/offer-snapshots/${safeHash}.json`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    return null;
  }
}

export async function uploadScanHistoryBackupToU3(username: string, tsvContent: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safeUser) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/scan-history/scan-history.tsv`;
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: Buffer.from(String(tsvContent || ""), "utf8"),
      ContentType: "text/tab-separated-values; charset=utf-8",
    }));
    return true;
  } catch {
    return false;
  }
}

export async function downloadScanHistoryBackupFromU3(username: string): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safeUser) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/scan-history/scan-history.tsv`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

export async function uploadPipelineBackupToU3(username: string, mdContent: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safeUser) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/pipeline/pipeline.md`;
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: Buffer.from(String(mdContent || ""), "utf8"),
      ContentType: "text/markdown; charset=utf-8",
    }));
    return true;
  } catch {
    return false;
  }
}

export async function downloadPipelineBackupFromU3(username: string): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safeUser = String(username || "").replace(/[^a-z0-9_-]/gi, "").toLowerCase();
  if (!safeUser) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `users/${safeUser}/backups/pipeline/pipeline.md`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

export async function uploadFallbackTokensBackupToU3(content: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = "system/backups/extraction-fallback-tokens.json";
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "upload_fallback_tokens_backup" },
    });
    return false;
  }
}

export async function downloadFallbackTokensBackupFromU3(): Promise<string | null> {
  if (!isU3Enabled()) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = "system/backups/extraction-fallback-tokens.json";
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "download_fallback_tokens_backup" },
    });
    return null;
  }
}

export async function uploadTimezoneSettingsBackupToU3(content: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = "system/backups/timezone-settings.json";
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "upload_timezone_settings_backup" },
    });
    return false;
  }
}

export async function downloadTimezoneSettingsBackupFromU3(): Promise<string | null> {
  if (!isU3Enabled()) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = "system/backups/timezone-settings.json";
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "download_timezone_settings_backup" },
    });
    return null;
  }
}

function assertSafeMysqlTableName(table: string): string | null {
  const cleaned = String(table || "").trim();
  return /^co_[a-z0-9_]+$/.test(cleaned) ? cleaned : null;
}

export async function uploadMysqlTableBackupToU3(
  table: string,
  group: "a" | "b",
  content: string,
): Promise<boolean> {
  const safeTable = assertSafeMysqlTableName(table);
  if (!safeTable || !isU3Enabled()) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `system/backups/mysql/${group}/${safeTable}.json`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "upload_mysql_table_backup", table: safeTable, group },
    });
    return false;
  }
}

export async function downloadMysqlTableBackupFromU3(
  table: string,
  group: "a" | "b",
): Promise<string | null> {
  const safeTable = assertSafeMysqlTableName(table);
  if (!safeTable || !isU3Enabled()) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `system/backups/mysql/${group}/${safeTable}.json`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "download_mysql_table_backup", table: safeTable, group },
    });
    return null;
  }
}

export async function uploadServerControlConfigToU3(content: string): Promise<boolean> {
  const boot = getBootstrapS3Client();
  if (!boot) return false;
  try {
    const { client, bucket } = boot;
    const key = "system/backups/server-control-config.json";
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "upload_server_control_config" },
    });
    return false;
  }
}

export async function downloadServerControlConfigFromU3(): Promise<string | null> {
  const boot = getBootstrapS3Client();
  if (!boot) return null;
  try {
    const { client, bucket } = boot;
    const key = "system/backups/server-control-config.json";
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string; $metadata?: { httpStatusCode?: number } })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "download_server_control_config" },
    });
    return null;
  }
}

export async function uploadNodeTelemetryToU3(nodeId: string, content: string): Promise<boolean> {
  if (!isU3Enabled()) return false;
  const safeId = String(nodeId || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safeId) return false;
  try {
    const { client, bucket } = getS3Client();
    const key = `system/telemetry/nodes/${safeId}.json`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(content, "utf8"),
        ContentType: "application/json",
      }),
    );
    return true;
  } catch (err) {
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "upload_node_telemetry", nodeId: safeId },
    });
    return false;
  }
}

export async function downloadNodeTelemetryFromU3(nodeId: string): Promise<string | null> {
  if (!isU3Enabled()) return null;
  const safeId = String(nodeId || "").trim().replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safeId) return null;
  try {
    const { client, bucket } = getS3Client();
    const key = `system/telemetry/nodes/${safeId}.json`;
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!res.Body) return null;
    const buf = await bodyToBuffer(res.Body);
    return buf.toString("utf8");
  } catch (err) {
    const code = (err as { name?: string })?.name;
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === "NoSuchKey" || status === 404) return null;
    void recordErrorLog({
      source: "u3-storage",
      username: "system",
      error: err,
      context: { operation: "download_node_telemetry", nodeId: safeId },
    });
    return null;
  }
}

export async function syncServerControlConfigFromU3IfStale(ttlMs = 60_000): Promise<boolean> {
  const now = Date.now();
  if (globalForU3.__coU3ConfigSyncAt && now - globalForU3.__coU3ConfigSyncAt < ttlMs) {
    return false;
  }
  globalForU3.__coU3ConfigSyncAt = now;
  const rawU3 = await downloadServerControlConfigFromU3();
  if (!rawU3) return false;
  try {
    const parsedU3 = JSON.parse(rawU3) as { updatedAt?: string };
    if (!parsedU3 || typeof parsedU3 !== "object") return false;
    const u3Ts = Date.parse(String(parsedU3.updatedAt || "")) || 0;
    const localPath = getServerControlConfigPath();
    let localTs = 0;
    if (fs.existsSync(localPath)) {
      try {
        const localObj = JSON.parse(fs.readFileSync(localPath, "utf8")) as { updatedAt?: string };
        localTs = Date.parse(String(localObj?.updatedAt || "")) || 0;
      } catch {
        localTs = 0;
      }
    }
    if (u3Ts <= localTs) return false;
    fs.mkdirSync(path.dirname(localPath), { recursive: true, mode: 0o700 });
    const tmp = `${localPath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(parsedU3, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, localPath);
    return true;
  } catch {
    return false;
  }
}

export async function uploadDbBackupToU3(fileName: string, body: Buffer): Promise<{ u3Key: string; sizeBytes: number } | null> {
  if (!isU3Enabled()) return null;
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "-");
  const u3Key = `backups/mysql/${safeName}`;
  try {
    const { client, bucket } = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: u3Key,
        Body: body,
        ContentType: "application/gzip",
      }),
    );
    return { u3Key, sizeBytes: body.byteLength };
  } catch (err) {
    recordErrorLog({ source: "u3-storage", error: err, context: { action: "uploadDbBackup", u3Key } });
    return null;
  }
}

export async function downloadDbBackupFromU3(u3Key: string): Promise<Buffer | null> {
  if (!isU3Enabled() || !u3Key.startsWith("backups/mysql/")) return null;
  try {
    const { client, bucket } = getS3Client();
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: u3Key }));
    if (!res.Body) return null;
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  } catch (err) {
    recordErrorLog({ source: "u3-storage", error: err, context: { action: "downloadDbBackup", u3Key } });
    return null;
  }
}

export async function deleteDbBackupFromU3(u3Key: string): Promise<boolean> {
  if (!isU3Enabled() || !u3Key.startsWith("backups/mysql/")) return false;
  try {
    const { client, bucket } = getS3Client();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: u3Key }));
    return true;
  } catch (err) {
    recordErrorLog({ source: "u3-storage", error: err, context: { action: "deleteDbBackup", u3Key } });
    return false;
  }
}
