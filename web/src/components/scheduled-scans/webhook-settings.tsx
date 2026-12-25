"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Send } from "@/components/icons";
import type { ScheduledJobWebhookTransform } from "@/lib/scheduled-jobs";

export interface WebhookFormValue {
  enabled: boolean;
  profileId?: string;
  callbackUrl: string;
  callbackToken: string;
  clearCallbackToken?: boolean;
  hasCallbackToken?: boolean;
  deliveryMode: "per_run" | "per_job";
  matchPolicy: "new_only" | "all_matches";
  notifyOnEmpty: boolean;
  transform?: ScheduledJobWebhookTransform;
}

interface WebhookProfileOption {
  id: string;
  name: string;
  callbackUrl: string;
  hasCallbackToken: boolean;
  deliveryMode: "per_run" | "per_job";
  matchPolicy: "new_only" | "all_matches";
  notifyOnEmpty: boolean;
  transform?: ScheduledJobWebhookTransform;
}

function maskUrlHost(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname}`;
  } catch {
    return raw;
  }
}

export function WebhookSettingsSection({
  value,
  onChange,
}: {
  value: WebhookFormValue;
  onChange: (next: WebhookFormValue) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [profiles, setProfiles] = useState<WebhookProfileOption[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);
  const [canReadProfiles, setCanReadProfiles] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.user) return;
        const perms: string[] = Array.isArray(data.user.permissions) ? data.user.permissions : [];
        const isAll = data.user.role === "admin" || perms.includes("*");
        setCanReadProfiles(isAll || perms.includes("setup.webhook_profiles.read"));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!value.enabled || !canReadProfiles) return;
    let active = true;
    setLoadingProfiles(true);
    fetch("/api/webhook-profiles?scope=scheduled_scans", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        if (Array.isArray(data?.profiles)) setProfiles(data.profiles);
      })
      .catch(() => {
        if (active) setProfiles([]);
      })
      .finally(() => {
        if (active) setLoadingProfiles(false);
      });
    return () => {
      active = false;
    };
  }, [value.enabled, canReadProfiles]);

  const selectedProfile = value.profileId
    ? profiles.find((p) => p.id === value.profileId) ?? null
    : null;

  function selectProfile(profileId: string) {
    setTestResult(null);
    if (!profileId) {
      onChange({
        ...value,
        profileId: undefined,
        callbackUrl: "",
        callbackToken: "",
        clearCallbackToken: false,
        hasCallbackToken: false,
        transform: undefined,
      });
      return;
    }
    const p = profiles.find((item) => item.id === profileId);
    if (!p) return;
    onChange({
      ...value,
      enabled: true,
      profileId: p.id,
      callbackUrl: p.callbackUrl,
      callbackToken: "",
      clearCallbackToken: false,
      hasCallbackToken: p.hasCallbackToken,
      deliveryMode: p.deliveryMode,
      matchPolicy: p.matchPolicy,
      notifyOnEmpty: p.notifyOnEmpty,
      transform: p.transform,
    });
  }

  async function handleTest() {
    const targetUrl = selectedProfile?.callbackUrl || value.callbackUrl;
    if (!targetUrl.trim()) {
      setTestResult({ ok: false, text: "Pilih Webhook Profile terlebih dahulu." });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/scheduled-jobs/webhook-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callbackUrl: targetUrl.trim(),
          ...(value.profileId ? { profileId: value.profileId } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setTestResult({
          ok: false,
          text: data.error || `Webhook test failed (HTTP ${data.statusCode ?? res.status})`,
        });
      } else {
        setTestResult({
          ok: true,
          text: `Delivered successfully (HTTP ${data.statusCode ?? 200}).`,
        });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : "Failed to reach webhook test endpoint.",
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-3 rounded-md border border-border bg-surface p-4 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-[13px] font-medium text-foreground">Webhook Notification</div>
          <p className="mt-0.5 text-[11px] text-faint">
            Pilih profil dari master <span className="font-medium text-foreground">Webhook Profiles</span>. Tidak perlu input URL/token manual di sini.
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => {
              setTestResult(null);
              onChange({ ...value, enabled: e.target.checked });
            }}
            className="h-4 w-4 accent-brand"
          />
          <span>{value.enabled ? "Enabled" : "Disabled"}</span>
        </label>
      </div>

      {value.enabled && (
        <div className="space-y-3 border-t border-border pt-3">
          {!canReadProfiles ? (
            <div className="flex items-center gap-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[11px] text-warning">
              <AlertCircle className="size-3.5 shrink-0" />
              <span>Akun ini belum memiliki akses baca master Webhook Profiles (`setup.webhook_profiles.read`).</span>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted">Webhook Profile</label>
              <select
                value={value.profileId || ""}
                onChange={(e) => selectProfile(e.target.value)}
                disabled={loadingProfiles}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-brand/60 disabled:opacity-60"
              >
                <option value="">
                  {loadingProfiles ? "Loading webhook profiles..." : "-- Pilih Webhook Profile --"}
                </option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.deliveryMode === "per_job" ? "per job" : "per run"} · {p.matchPolicy === "all_matches" ? "all matches" : "new only"})
                  </option>
                ))}
              </select>
              {!loadingProfiles && profiles.length === 0 && (
                <p className="mt-1 text-[11px] text-warning">
                  Belum ada profil webhook. Tambahkan terlebih dahulu di menu <strong>Webhook Profiles</strong>.
                </p>
              )}
            </div>
          )}

          {selectedProfile && (
            <div className="space-y-1.5 rounded-md border border-border bg-background p-3 text-[11px] text-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="truncate font-mono text-foreground">{maskUrlHost(selectedProfile.callbackUrl)}</span>
                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${selectedProfile.hasCallbackToken ? "border-success-border bg-success-soft text-success" : "border-border bg-surface text-faint"}`}>
                  {selectedProfile.hasCallbackToken ? "Token tersimpan" : "Tanpa token"}
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-[10px] text-faint">
                <span>Delivery: {selectedProfile.deliveryMode === "per_job" ? "Per job" : "Per run"}</span>
                <span>Policy: {selectedProfile.matchPolicy === "all_matches" ? "All matches" : "New only"}</span>
                <span>Empty run: {selectedProfile.notifyOnEmpty ? "Notify" : "Skip"}</span>
              </div>
            </div>
          )}

          {!selectedProfile && value.profileId && (
            <div className="flex items-center gap-2 rounded-md border border-warning-border bg-warning-soft px-3 py-2 text-[11px] text-warning">
              <AlertCircle className="size-3.5 shrink-0" />
              <span>Profil yang tersimpan (`{value.profileId}`) tidak ditemukan di master Webhook Profiles.</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || (!selectedProfile && !value.callbackUrl)}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:bg-surface-hover disabled:opacity-50"
            >
              {testing ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              {testing ? "Testing…" : "Test Webhook"}
            </button>
            {testResult && (
              <span className={`inline-flex items-center gap-1 text-[11px] ${testResult.ok ? "text-success" : "text-destructive"}`}>
                {testResult.ok ? <CheckCircle2 className="size-3.5 shrink-0" /> : <AlertCircle className="size-3.5 shrink-0" />}
                {testResult.text}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
