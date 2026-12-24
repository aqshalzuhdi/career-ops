"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Loader2, Send } from "@/components/icons";

export interface WebhookFormValue {
  enabled: boolean;
  callbackUrl: string;
  callbackToken: string;
  clearCallbackToken?: boolean;
  hasCallbackToken?: boolean;
  deliveryMode: "per_run" | "per_job";
  matchPolicy: "new_only" | "all_matches";
  notifyOnEmpty: boolean;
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

  async function handleTestWebhook() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/scheduled-jobs/webhook-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callbackUrl: value.callbackUrl.trim(),
          callbackToken: value.callbackToken.trim() || undefined,
        }),
      });
      const data = await res.json();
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
            Optionally send matched jobs to an external callback URL (reuses X-Callback-Token protocol).
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-medium text-foreground">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
            className="h-4 w-4 accent-brand"
          />
          Enable
        </label>
      </div>

      {value.enabled && (
        <div className="space-y-3 border-t border-border pt-3">
          <div>
            <label htmlFor="wh-url" className="mb-1 block text-muted">
              Callback URL
            </label>
            <input
              id="wh-url"
              type="url"
              value={value.callbackUrl}
              onChange={(e) => onChange({ ...value, callbackUrl: e.target.value })}
              placeholder="https://example.com/webhook/career-ops"
              className="w-full rounded-md border border-border bg-background px-3 py-1.5 font-mono text-foreground"
            />
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="wh-token" className="text-muted">
                Callback Token (optional)
              </label>
              {value.hasCallbackToken && !value.clearCallbackToken && (
                <span className="rounded border border-success-border bg-success-soft px-1.5 py-0.5 text-[10px] text-success">
                  Token configured
                </span>
              )}
            </div>
            <input
              id="wh-token"
              type="password"
              autoComplete="new-password"
              value={value.callbackToken}
              onChange={(e) =>
                onChange({ ...value, callbackToken: e.target.value, clearCallbackToken: false })
              }
              placeholder={
                value.hasCallbackToken
                  ? "Leave blank to keep existing token"
                  : "Sent as X-Callback-Token header"
              }
              className="w-full rounded-md border border-border bg-background px-3 py-1.5 font-mono text-foreground"
            />
            {value.hasCallbackToken && (
              <label className="mt-1.5 flex items-center gap-1.5 text-[11px] text-muted">
                <input
                  type="checkbox"
                  checked={value.clearCallbackToken === true}
                  onChange={(e) =>
                    onChange({
                      ...value,
                      clearCallbackToken: e.target.checked,
                      callbackToken: e.target.checked ? "" : value.callbackToken,
                    })
                  }
                  className="h-3.5 w-3.5 accent-brand"
                />
                Clear saved token on save
              </label>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="wh-delivery" className="mb-1 block text-muted">
                Delivery Mode
              </label>
              <select
                id="wh-delivery"
                value={value.deliveryMode}
                onChange={(e) =>
                  onChange({ ...value, deliveryMode: e.target.value as "per_run" | "per_job" })
                }
                className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
              >
                <option value="per_run">Per Run (batched)</option>
                <option value="per_job">Per Job (individual)</option>
              </select>
            </div>
            <div>
              <label htmlFor="wh-policy" className="mb-1 block text-muted">
                Matching Policy
              </label>
              <select
                id="wh-policy"
                value={value.matchPolicy}
                onChange={(e) =>
                  onChange({ ...value, matchPolicy: e.target.value as "new_only" | "all_matches" })
                }
                className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
              >
                <option value="new_only">New Only (deduplicated)</option>
                <option value="all_matches">All Matches</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-foreground">
              <input
                type="checkbox"
                checked={value.notifyOnEmpty}
                onChange={(e) => onChange({ ...value, notifyOnEmpty: e.target.checked })}
                className="h-3.5 w-3.5 accent-brand"
              />
              Notify on empty result
            </label>

            <button
              type="button"
              disabled={!value.callbackUrl.trim() || testing}
              onClick={handleTestWebhook}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Test Webhook
            </button>
          </div>

          {testResult && (
            <div
              className={`flex items-center gap-2 rounded border px-2.5 py-1.5 text-[11px] ${
                testResult.ok
                  ? "border-success-border bg-success-soft text-success"
                  : "border-destructive-border bg-destructive-soft text-destructive"
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{testResult.text}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
