"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Save, Settings2 } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { notifyMsg } from "@/lib/swal";
import { PromptPlayground } from "@/components/prompts/prompt-playground";

type PlaygroundSlot = "tailored_cv" | "cover_letter";

type PolicyForm = {
  allowedSlots: PlaygroundSlot[];
  allowedModelsText: string;
  maxTokensCap: number;
  maxTemp: number;
  dailyRunQuota: number;
  allowSystemPromptEdit: boolean;
  requireGuardrails: boolean;
  updatedAt?: string;
  updatedBy?: string;
};

export function AdminPlaygroundPanel() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [canUpdate, setCanUpdate] = useState(false);
  const [form, setForm] = useState<PolicyForm>({
    allowedSlots: ["tailored_cv", "cover_letter"],
    allowedModelsText: "",
    maxTokensCap: 4096,
    maxTemp: 1.0,
    dailyRunQuota: 30,
    allowSystemPromptEdit: true,
    requireGuardrails: true,
  });

  const loadPolicy = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/playground", { cache: "no-store" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyMsg({ text: d.error || "Gagal memuat kebijakan playground.", tone: "error" });
        return;
      }
      if (d.policy) {
        setForm({
          allowedSlots: Array.isArray(d.policy.allowedSlots) ? d.policy.allowedSlots : ["tailored_cv", "cover_letter"],
          allowedModelsText: Array.isArray(d.policy.allowedModels) ? d.policy.allowedModels.join(", ") : "",
          maxTokensCap: Number(d.policy.maxTokensCap || 4096),
          maxTemp: Number(d.policy.maxTemp ?? 1.0),
          dailyRunQuota: Number(d.policy.dailyRunQuota ?? 30),
          allowSystemPromptEdit: Boolean(d.policy.allowSystemPromptEdit),
          requireGuardrails: Boolean(d.policy.requireGuardrails),
          updatedAt: d.policy.updatedAt,
          updatedBy: d.policy.updatedBy,
        });
      }
      if (d.capabilities) setCanUpdate(Boolean(d.capabilities.update));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPolicy();
  }, [loadPolicy]);

  function toggleSlot(slot: PlaygroundSlot) {
    setForm((prev) => {
      const has = prev.allowedSlots.includes(slot);
      const next = has ? prev.allowedSlots.filter((s) => s !== slot) : [...prev.allowedSlots, slot];
      return { ...prev, allowedSlots: next.length > 0 ? next : [slot] };
    });
  }

  async function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/playground", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allowedSlots: form.allowedSlots,
          allowedModels: form.allowedModelsText
            .split(/[\n,]+/)
            .map((m) => m.trim())
            .filter(Boolean),
          maxTokensCap: form.maxTokensCap,
          maxTemp: form.maxTemp,
          dailyRunQuota: form.dailyRunQuota,
          allowSystemPromptEdit: form.allowSystemPromptEdit,
          requireGuardrails: form.requireGuardrails,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        notifyMsg({ text: d.error || "Gagal menyimpan aturan playground.", tone: "error" });
        return;
      }
      notifyMsg({ text: "Aturan global playground berhasil disimpan.", tone: "ok" });
      await loadPolicy();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <form
        onSubmit={handleSavePolicy}
        className="flex flex-col gap-4 rounded-md border border-border bg-surface p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <Settings2 className="size-4 text-foreground" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">Aturan &amp; Kebijakan Playground User</h2>
              <p className="text-xs text-muted">
                Batasi slot, model, token, temperature, dan kuota harian yang boleh dieksekusi user.
              </p>
            </div>
          </div>
          <Button type="submit" variant="primary" size="sm" disabled={saving || !canUpdate || loading}>
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Simpan Aturan
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Loader2 className="size-3.5 animate-spin" /> Memuat kebijakan...
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted">Slot yang Diizinkan</label>
              <div className="flex flex-wrap gap-3 text-xs text-foreground">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.allowedSlots.includes("tailored_cv")}
                    onChange={() => toggleSlot("tailored_cv")}
                    disabled={!canUpdate}
                  />
                  Tailored CV
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.allowedSlots.includes("cover_letter")}
                    onChange={() => toggleSlot("cover_letter")}
                    disabled={!canUpdate}
                  />
                  Cover Letter
                </label>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Max Tokens Cap</label>
              <Input
                type="number"
                min={256}
                max={16384}
                step={128}
                disabled={!canUpdate}
                value={form.maxTokensCap}
                onChange={(e) => setForm((p) => ({ ...p, maxTokensCap: Number(e.target.value) || 256 }))}
                className="h-8 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Max Temperature (0 - 2)</label>
              <Input
                type="number"
                min={0}
                max={2}
                step={0.1}
                disabled={!canUpdate}
                value={form.maxTemp}
                onChange={(e) => setForm((p) => ({ ...p, maxTemp: Number(e.target.value) }))}
                className="h-8 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-muted">Kuota Eksekusi Harian User (0 = tanpa batas)</label>
              <Input
                type="number"
                min={0}
                max={1000}
                disabled={!canUpdate}
                value={form.dailyRunQuota}
                onChange={(e) => setForm((p) => ({ ...p, dailyRunQuota: Number(e.target.value) || 0 }))}
                className="h-8 text-xs"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-muted">
                Whitelist Model (pisah koma, kosongkan untuk mengizinkan semua model aktif)
              </label>
              <Input
                disabled={!canUpdate}
                value={form.allowedModelsText}
                onChange={(e) => setForm((p) => ({ ...p, allowedModelsText: e.target.value }))}
                placeholder="Contoh: gemini-2.5-flash, gpt-4o-mini"
                className="h-8 text-xs font-mono"
              />
            </div>

            <div className="flex flex-wrap gap-4 text-xs text-foreground md:col-span-3">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.allowSystemPromptEdit}
                  onChange={(e) => setForm((p) => ({ ...p, allowSystemPromptEdit: e.target.checked }))}
                  disabled={!canUpdate}
                />
                Izinkan user mengedit System Prompt
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={form.requireGuardrails}
                  onChange={(e) => setForm((p) => ({ ...p, requireGuardrails: e.target.checked }))}
                  disabled={!canUpdate}
                />
                Wajib aktifkan Guardrails saat user menjalankan Playground
              </label>
              {form.updatedAt && (
                <span className="ml-auto text-[11px] text-muted">
                  Diperbarui: {form.updatedAt.slice(0, 16).replace("T", " ")} ({form.updatedBy || "-"})
                </span>
              )}
            </div>
          </div>
        )}
      </form>

      <PromptPlayground mode="admin" />
    </div>
  );
}
