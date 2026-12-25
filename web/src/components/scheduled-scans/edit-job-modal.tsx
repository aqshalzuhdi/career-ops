"use client";

import { useEffect, useRef, useState } from "react";
import { Edit3, Loader2, X } from "@/components/icons";
import type { PortalSelection, ScheduledJob, ScanEngine } from "@/lib/scheduled-jobs";
import { PortalSelectionPicker } from "./portal-selection";
import { WebhookSettingsSection, type WebhookFormValue } from "./webhook-settings";
import { DEFAULT_FILTERS, type ExploreFilters } from "@/lib/explore";
import { FilterBuilder } from "@/components/explore/filter-builder";
import { Modal } from "@/components/ui/modal";
import { WeekdayPicker } from "@/components/scheduled-scans/weekday-picker";
import { cadenceMinimum, cadenceValueForUnit, updateScheduledJobRequest } from "@/lib/scheduled-job-client.mjs";
import { FILTER_FALLBACK_NOTE, scanEngineLabel } from "@/lib/schedule-label.mjs";

export function EditJobModal({
  job,
  isOpen,
  onClose,
  onUpdated,
}: {
  job: ScheduledJob | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [name, setName] = useState("");
  const [engine, setEngine] = useState<ScanEngine>("full");
  const [customPortalsText, setCustomPortalsText] = useState("");
  const [portalSelection, setPortalSelection] = useState<PortalSelection>({ mode: "all_enabled" });
  const [usePortalConfig, setUsePortalConfig] = useState(false);
  const [webhook, setWebhook] = useState<WebhookFormValue>({
    enabled: false,
    callbackUrl: "",
    callbackToken: "",
    deliveryMode: "per_run",
    matchPolicy: "new_only",
    notifyOnEmpty: false,
  });
  const [every, setEvery] = useState(6);
  const [unit, setUnit] = useState<"minutes" | "hours" | "days">("hours");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [filters, setFilters] = useState<ExploreFilters>({ ...DEFAULT_FILTERS, ats: [...DEFAULT_FILTERS.ats] });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (job) {
      setName(job.name || "");
      setEngine(job.engine || "full");
      setCustomPortalsText(Array.isArray(job.customPortals) ? job.customPortals.join("\n") : "");
      setPortalSelection(job.portalSelection || { mode: "all_enabled" });
      setUsePortalConfig(job.usePortalConfig === true);
      const wh = job.notifications?.webhook;
      setWebhook({
        enabled: wh?.enabled === true,
        profileId: wh?.profileId,
        callbackUrl: wh?.callbackUrl || "",
        callbackToken: "",
        clearCallbackToken: false,
        hasCallbackToken: wh?.hasCallbackToken === true || Boolean(wh?.callbackTokenSecretRef),
        deliveryMode: wh?.deliveryMode === "per_job" ? "per_job" : "per_run",
        matchPolicy: wh?.matchPolicy === "all_matches" ? "all_matches" : "new_only",
        notifyOnEmpty: wh?.notifyOnEmpty === true,
        transform: wh?.transform,
      });
      setEvery(job.every || 6);
      setUnit(job.unit || "hours");
      setWeekdays(job.weekdays || []);

      setFilters({
        ...DEFAULT_FILTERS,
        ...job.filters,

        positive: job.filters?.positive || [],
        negative: job.filters?.negative || [],
        allow: job.filters?.allow || [],
        block: job.filters?.block || [],
        alwaysAllow: job.filters?.alwaysAllow || [],
        ats: job.filters?.ats?.length ? [...job.filters.ats] : [...DEFAULT_FILTERS.ats],
      });
    }
  }, [job]);

  if (!isOpen || !job) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError("");

    try {
      await updateScheduledJobRequest(job.id, {
        name,
        engine,
        every,
        unit,
        weekdays,
        usePortalConfig,
        filters,
        customPortals: customPortalsText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean),
        ...(engine === "portals" ? { portalSelection } : {}),
        notifications: {
          webhook: {
            enabled: webhook.enabled,
            profileId: webhook.profileId || null,
            callbackUrl: webhook.callbackUrl,
            ...(webhook.callbackToken.trim() ? { callbackToken: webhook.callbackToken.trim() } : {}),
            ...(webhook.clearCallbackToken ? { clearCallbackToken: true } : {}),
            deliveryMode: webhook.deliveryMode,
            matchPolicy: webhook.matchPolicy,
            notifyOnEmpty: webhook.notifyOnEmpty,
            ...(webhook.transform ? { transform: webhook.transform } : {}),
          },
        },
      });

      onUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error updating job");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} labelledBy="edit-scheduled-scan-title" initialFocusRef={nameRef} panelClassName="max-w-2xl">
        <div className="flex items-center justify-between border-b border-border pb-4">
          <div className="flex items-center gap-2.5">
            <div className="grid size-9 place-items-center rounded-lg bg-brand-soft text-brand-text">
              <Edit3 className="size-5" />
            </div>
            <div>
              <h2 id="edit-scheduled-scan-title" className="text-lg font-semibold text-foreground">Edit Scheduled Scan</h2>
              <p className="text-xs text-muted">Update name, filters, schedule, and location scope.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-faint transition-colors hover:bg-surface-hover hover:text-foreground"
          >
            <X className="size-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {error && <div className="rounded-md border border-destructive-border bg-destructive-soft p-3 text-xs text-destructive">{error}</div>}

          
          <div>
            <label className="mb-1 block text-[13px] font-medium text-foreground">Scan Name</label>
            <input
              ref={nameRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full rounded-md border border-border bg-surface-hover/60 px-3.5 py-2 text-sm text-foreground outline-none focus:border-brand/60 focus:ring-2 focus:ring-brand/20"
              placeholder="e.g. Roles matching my profile"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[13px] font-medium text-foreground">Where to check</label>
              <select
                value={engine}
                onChange={(e) => setEngine(e.target.value as ScanEngine)}
                className="w-full rounded-md border border-border bg-surface-hover/60 px-3.5 py-2 text-sm text-foreground outline-none focus:border-brand/60"
              >
                <option value="full">{scanEngineLabel("full")}</option>
                <option value="portals">{scanEngineLabel("portals")}</option>
                <option value="vault">{scanEngineLabel("vault")}</option>
                <option value="hybrid">{scanEngineLabel("hybrid")}</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[13px] font-medium text-foreground">Repeat Cadence</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={cadenceMinimum(unit)}
                  value={every}
                  onChange={(e) => setEvery(Math.max(cadenceMinimum(unit), Number(e.target.value)))}
                  className="w-20 rounded-md border border-border bg-surface-hover/60 px-3.5 py-2 text-sm text-foreground outline-none focus:border-brand/60"
                />
                <select
                  value={unit}
                  onChange={(e) => {
                    const nextUnit = e.target.value as "minutes" | "hours" | "days";
                    setUnit(nextUnit);
                    setEvery((value) => cadenceValueForUnit(value, nextUnit));
                  }}
                  className="flex-1 rounded-md border border-border bg-surface-hover/60 px-3.5 py-2 text-sm text-foreground outline-none focus:border-brand/60"
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                  <option value="minutes">Minutes</option>
                </select>
              </div>
            </div>
          </div>

          <WeekdayPicker value={weekdays} onChange={setWeekdays} />

          {engine === "portals" && (
            <PortalSelectionPicker value={portalSelection} onChange={setPortalSelection} />
          )}

          <WebhookSettingsSection value={webhook} onChange={setWebhook} />

          {(engine === "vault" || engine === "hybrid") && (
            <div className="rounded-md border border-border bg-surface p-4">
              <label className="mb-1 block text-[13px] font-medium text-foreground">
                Custom Portal URLs (optional, one per line)
              </label>
              <textarea
                rows={3}
                value={customPortalsText}
                onChange={(e) => setCustomPortalsText(e.target.value)}
                placeholder={"https://id.jobstreet.com/api/jobsearch/v5/search?...\nhttps://pintarnya.com/lowongan\nhttps://makaryohub.com/lowongan"}
                className="w-full rounded-md border border-border bg-surface-hover/60 px-3 py-2 text-xs text-foreground outline-none focus:border-brand/60"
              />
              <p className="mt-1.5 text-[11px] text-muted">
                Supports JobStreet, Glints, Kalibrr, Pintarnya, MakaryoHub, LinkedIn guest search, Greenhouse, Lever, Ashby, Workable, SmartRecruiters, and company career pages (JSON-LD / links).
              </p>
            </div>
          )}

          
          <div className="space-y-3 rounded-md border border-border bg-surface p-4">
            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                checked={usePortalConfig}
                onChange={(e) => setUsePortalConfig(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand"
              />
              <div>
                <div className="text-[13px] font-medium text-foreground">Ikuti config Portals</div>
                <p className="mt-0.5 text-[11px] text-faint">
                  Otomatis menggunakan <code>title_filter</code> dan <code>location_filter</code> dari menu <strong>Portals</strong> (MySQL SOT + fallback lokal/U3) tanpa setup manual ulang.
                </p>
              </div>
            </label>
            {!usePortalConfig && (
              <>
                <div className="border-t border-border pt-3">
                  <FilterBuilder filters={filters} onChange={setFilters} />
                </div>
                <p className="text-xs text-muted">{FILTER_FALLBACK_NOTE}</p>
              </>
            )}
          </div>

          
          <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-border px-4 py-2 text-xs font-medium text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-medium text-brand-foreground shadow transition-colors hover:bg-brand-200 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Edit3 className="size-4" />}
              {submitting ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </form>
    </Modal>
  );
}
