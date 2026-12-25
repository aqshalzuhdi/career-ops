import path from "node:path";
import { pathToFileURL } from "node:url";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";
import { getWebhookProfileRecord } from "@/lib/webhook-profiles-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    try {
      const user = getActiveUserContext();
      if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

      const body = (await req.json()) as {
        sampleJob?: Record<string, unknown>;
        transform?: Record<string, unknown>;
        sendTest?: boolean;
        callbackUrl?: string;
        callbackToken?: string;
        profileId?: string;
      };

      const sampleJob = body?.sampleJob && typeof body.sampleJob === "object" && !Array.isArray(body.sampleJob)
        ? body.sampleJob
        : null;
      if (!sampleJob) {
        return NextResponse.json({ error: "sampleJob wajib berupa JSON object." }, { status: 400 });
      }

      const codeRoot = resolveCodeRoot(process.cwd(), process.env);
      const mapperUrl = pathToFileURL(path.join(codeRoot, "lib", "webhooks", "webhook-payload-mapper.mjs")).href;
      const pm = (await import(/* webpackIgnore: true */ mapperUrl)) as {
        mapWebhookJobPayload: (job: Record<string, unknown>, transform?: unknown) => Record<string, unknown>;
      };

      const transformedPayload = pm.mapWebhookJobPayload(sampleJob, body.transform);
      const sectionsKey = String(
        (body.transform?.mapper as { sectionSchema?: { sectionsKey?: string } } | undefined)?.sectionSchema?.sectionsKey || "sections",
      );
      const itemsKey = String(
        (body.transform?.mapper as { sectionSchema?: { itemsKey?: string } } | undefined)?.sectionSchema?.itemsKey || "items",
      );
      const rawSections = Array.isArray(transformedPayload[sectionsKey])
        ? (transformedPayload[sectionsKey] as Array<Record<string, unknown>>)
        : [];
      const itemsCount = rawSections.reduce(
        (acc, sec) => acc + (Array.isArray(sec?.[itemsKey]) ? (sec[itemsKey] as unknown[]).length : 0),
        0,
      );

      if (!body.sendTest) {
        return NextResponse.json({
          ok: true,
          transformedPayload,
          sectionsCount: rawSections.length,
          itemsCount,
        });
      }

      if (!hasPermission(user, "setup.webhook_profiles.create") && !hasPermission(user, "setup.webhook_profiles.update")) {
        return NextResponse.json({ error: "Forbidden: requires webhook profile create/update permission to send test delivery." }, { status: 403 });
      }

      let callbackUrl = String(body.callbackUrl || "").trim();
      let callbackToken = String(body.callbackToken || "").trim();

      const deliveryUrl = pathToFileURL(path.join(codeRoot, "lib", "webhooks", "webhook-delivery.mjs")).href;
      const wd = (await import(/* webpackIgnore: true */ deliveryUrl)) as {
        decryptCallbackToken: (stored: string) => string;
        deliverWebhookWithPolicy: (params: Record<string, unknown>) => Promise<{
          ok: boolean;
          status: number;
          preview?: string;
          error?: string;
        }>;
      };

      if (body.profileId) {
        const saved = await getWebhookProfileRecord(user.username, String(body.profileId));
        if (saved) {
          if (!callbackUrl) callbackUrl = saved.callbackUrl;
          if (!callbackToken && saved.callbackTokenEncrypted) {
            callbackToken = wd.decryptCallbackToken(saved.callbackTokenEncrypted);
          }
        }
      }

      if (!callbackUrl) {
        return NextResponse.json({ error: "Isi Callback URL sebelum mengirim mock test." }, { status: 400 });
      }

      const eventId = `mock-preview:${Date.now()}`;
      const cbRes = await wd.deliverWebhookWithPolicy({
        callbackUrl,
        callbackToken: callbackToken || undefined,
        allowPrivate: process.env.CAREER_OPS_ALLOW_PRIVATE_CALLBACK === "1",
        onTraffic: (entry: Record<string, unknown>) => {
          try {
            appendTrafficLog({
              username: user.username,
              ip: "-",
              category: "WEBHOOK",
              method: String(entry.method || "POST"),
              path: String(entry.path || "/api/webhook-profiles/preview"),
              status: Number(entry.status || 0),
              durationMs: Number(entry.durationMs || 0),
              userAgent: "career-ops-webhook-preview",
              detail: String(entry.detail || "Mock webhook test"),
            });
          } catch {
          }
        },
        onError: (entry: Record<string, unknown>) => {
          void recordErrorLog({
            username: user.username,
            source: "webhook-profile-preview",
            method: "POST",
            path: String(entry.path || "/api/webhook-profiles/preview"),
            status: Number(entry.status || 0),
            error: new Error(String(entry.message || "Webhook mock delivery failed")),
            context: {
              eventId: String(entry.eventId || ""),
              errorCode: String(entry.errorCode || "WEBHOOK_PREVIEW_ERROR"),
              attempt: Number(entry.attempt || 1),
              profileId: body.profileId ? String(body.profileId) : undefined,
            },
          });
        },
        event: {
          eventId,
          eventType: "scheduled_scan.job_matched",
          payload: {
            event: "scheduled_scan.job_matched",
            eventId,
            jobId: "mock-test",
            runId: `mock_${Date.now()}`,
            isMockTest: true,
            generatedAt: new Date().toISOString(),
            job: transformedPayload,
          },
        },
      });

      return NextResponse.json({
        ok: cbRes.ok,
        status: cbRes.status,
        preview: cbRes.preview || "",
        error: cbRes.error || undefined,
        transformedPayload,
        sectionsCount: rawSections.length,
        itemsCount,
      });
    } catch (err) {
      const user = getActiveUserContext();
      void recordErrorLog({
        username: user?.username || "unknown",
        source: "api-webhook-profiles-preview",
        method: "POST",
        path: "/api/webhook-profiles/preview",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Gagal memproses preview webhook." },
        { status: 500 },
      );
    }
  });
}
