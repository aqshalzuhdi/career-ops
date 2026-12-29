import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import {
  encryptServerSecret,
  readServerControlConfig,
  testDatabaseProfileConnection,
  testObjectStorageProfileConnection,
  testRedisProfileConnection,
  type DatabaseProfile,
  type ObjectStorageProfile,
  type RedisCacheConfig,
} from "@/lib/server-control-store";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function recordProbeFailure(username: string, label: string, result: { ok: boolean; latencyMs: number; detail: string }) {
  if (result.ok) return;
  void recordErrorLog({
    username,
    source: "api-admin-server-control-test",
    method: "POST",
    path: "/api/admin/server-control/test",
    status: 502,
    error: new Error(`${label} probe failed (${result.latencyMs}ms): ${result.detail}`),
  });
}

function isSafePort(raw: unknown, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1 || n > 65535) return fallback;
  return Math.round(n);
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_panel.read")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    try {
      const body = (await req.json().catch(() => ({}))) as {
        type?: string;
        id?: string;
        profile?: Record<string, unknown>;
      };
      const hasInlineProfile = Boolean(body.profile && typeof body.profile === "object");
      if (hasInlineProfile && !hasPermission(user, "admin.server_master.manage")) {
        return NextResponse.json({ error: "Forbidden: manage permission required to test unsaved profiles." }, { status: 403 });
      }

      const cfg = readServerControlConfig();

      if (body.type === "redis") {
        let target: RedisCacheConfig = cfg.redis;
        if (hasInlineProfile && body.profile) {
          const p = body.profile;
          const secretRaw = typeof p.secret === "string" ? p.secret.trim() : "";
          target = {
            ...cfg.redis,
            host: String(p.host ?? cfg.redis.host).trim(),
            port: isSafePort(p.port, cfg.redis.port || 6379),
            secretEnc: secretRaw ? encryptServerSecret(secretRaw) : cfg.redis.secretEnc,
          };
        }
        const result = await testRedisProfileConnection(target);
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/test",
          status: result.ok ? 200 : 502,
          detail: `test redis ${target.host}:${target.port} ok=${result.ok} (${result.latencyMs}ms)`,
        });
        recordProbeFailure(user.username, `redis ${target.host}:${target.port}`, result);
        return NextResponse.json(result);
      }

      if (body.type === "database") {
        const existing = cfg.databases.find((item) => item.id === body.id);
        let target: DatabaseProfile | undefined = existing;
        if (hasInlineProfile && body.profile) {
          const p = body.profile;
          const secretRaw = typeof p.secret === "string" ? p.secret : "";
          const engine = p.engine === "postgresql" ? "postgresql" : "mysql";
          const rawSsl = String(p.sslMode || existing?.sslMode || "required");
          const sslMode =
            rawSsl === "disabled" || rawSsl === "verify_ca" || rawSsl === "verify_identity" ? rawSsl : "required";
          const caRaw = typeof p.caCertPem === "string" ? p.caCertPem.trim() : "";
          target = {
            id: String(body.id || p.id || existing?.id || "draft"),
            name: String(p.name || existing?.name || "Draft Database").trim(),
            engine,
            host: String(p.host ?? existing?.host ?? "").trim(),
            port: isSafePort(p.port, existing?.port || (engine === "postgresql" ? 5432 : 3306)),
            database: String(p.database ?? existing?.database ?? "").trim(),
            username: String(p.username ?? existing?.username ?? "").trim(),
            secretEnc: secretRaw ? encryptServerSecret(secretRaw) : existing?.secretEnc || "",
            sslMode,
            caCertPemEnc: caRaw ? encryptServerSecret(caRaw) : existing?.caCertPemEnc,
            poolSize: existing?.poolSize || 5,
            role: existing?.role || "standby",
            replicationMode: existing?.replicationMode || "off",
            enabled: true,
          };
        }
        if (!target) {
          return NextResponse.json({ error: "Database profile not found. Save Config first or pass profile details." }, { status: 404 });
        }
        const result = await testDatabaseProfileConnection(target);
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/test",
          status: result.ok ? 200 : 502,
          detail: `test database ${target.engine}://${target.host}:${target.port} ok=${result.ok} (${result.latencyMs}ms)`,
        });
        recordProbeFailure(user.username, `database ${target.engine}://${target.host}:${target.port}`, result);
        return NextResponse.json(result);
      }

      if (body.type === "object_storage") {
        const existing = cfg.objectStorages.find((item) => item.id === body.id);
        let target: ObjectStorageProfile | undefined = existing;
        if (hasInlineProfile && body.profile) {
          const p = body.profile;
          const accessRaw = typeof p.accessKey === "string" ? p.accessKey.trim() : "";
          const secretRaw = typeof p.secretKey === "string" ? p.secretKey.trim() : "";
          const provider =
            p.provider === "s3" || p.provider === "r2" || p.provider === "minio" ? p.provider : "u3";
          target = {
            id: String(body.id || p.id || existing?.id || "draft"),
            name: String(p.name || existing?.name || "Draft Storage").trim(),
            provider,
            endpoint: String(p.endpoint ?? existing?.endpoint ?? "").trim(),
            region: String(p.region ?? existing?.region ?? "auto").trim(),
            bucket: String(p.bucket ?? existing?.bucket ?? "").trim(),
            prefix: String(p.prefix ?? existing?.prefix ?? "").trim(),
            accessKeyEnc: accessRaw ? encryptServerSecret(accessRaw) : existing?.accessKeyEnc || "",
            secretKeyEnc: secretRaw ? encryptServerSecret(secretRaw) : existing?.secretKeyEnc || "",
            role: existing?.role || "backup",
            enabled: true,
          };
        }
        if (!target) {
          return NextResponse.json({ error: "Object storage profile not found. Save Config first or pass profile details." }, { status: 404 });
        }
        const result = await testObjectStorageProfileConnection(target);
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/test",
          status: result.ok ? 200 : 502,
          detail: `test object_storage ${target.provider} ${target.bucket} ok=${result.ok} (${result.latencyMs}ms)`,
        });
        recordProbeFailure(user.username, `object_storage ${target.provider} ${target.bucket}`, result);
        return NextResponse.json(result);
      }

      return NextResponse.json({ error: "Invalid test type." }, { status: 400 });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-test",
        method: "POST",
        path: "/api/admin/server-control/test",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Connection test failed." },
        { status: 500 },
      );
    }
  });
}
