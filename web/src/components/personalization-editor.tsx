"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Save, Trash2 } from "@/components/icons";

type SectionStatus = {
  id: string;
  heading: string;
  state: "filled" | "template" | "missing";
};

type TargetRoleRow = { archetype: string; axes: string; buys: string };
type AdaptiveFramingRow = { role: string; emphasize: string; proof: string };
type NaturalLevelRow = { stage: string; title: string; why: string };

const inputCls =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-faint focus:border-brand/50";
const btnAddCls =
  "inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs font-medium text-muted hover:bg-surface-hover hover:text-foreground";

export function PersonalizationEditor({ defaultOpen = false, bare = false }: { defaultOpen?: boolean; bare?: boolean } = {}) {
  const [open, setOpen] = useState(defaultOpen);
  const [sections, setSections] = useState<SectionStatus[]>([]);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [targetRoles, setTargetRoles] = useState<TargetRoleRow[]>([
    { archetype: "", axes: "", buys: "" },
  ]);
  const [adaptiveFraming, setAdaptiveFraming] = useState<AdaptiveFramingRow[]>([
    { role: "", emphasize: "", proof: "" },
  ]);
  const [naturalLevel, setNaturalLevel] = useState<NaturalLevelRow[]>([
    { stage: "", title: "", why: "" },
  ]);
  const [exitNarrative, setExitNarrative] = useState("");
  const [crossCuttingAdvantage, setCrossCuttingAdvantage] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [portfolioDesc, setPortfolioDesc] = useState("");
  const [portfolioWhen, setPortfolioWhen] = useState("");
  const [compTargets, setCompTargets] = useState("");
  const [negotiationScripts, setNegotiationScripts] = useState("");
  const [locationPolicy, setLocationPolicy] = useState("");

  const loadStatus = useCallback(() => {
    fetch("/api/personalization")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        if (Array.isArray(d.sections)) setSections(d.sections);
        const v = d.values;
        if (v && typeof v === "object") {
          if (Array.isArray(v.targetRoles) && v.targetRoles.length) setTargetRoles(v.targetRoles);
          if (Array.isArray(v.adaptiveFraming) && v.adaptiveFraming.length) setAdaptiveFraming(v.adaptiveFraming);
          if (Array.isArray(v.naturalLevel) && v.naturalLevel.length) setNaturalLevel(v.naturalLevel);
          if (typeof v.exitNarrative === "string") setExitNarrative(v.exitNarrative);
          if (typeof v.crossCuttingAdvantage === "string") setCrossCuttingAdvantage(v.crossCuttingAdvantage);
          if (v.portfolio && typeof v.portfolio === "object") {
            if (typeof v.portfolio.url === "string") setPortfolioUrl(v.portfolio.url);
            if (typeof v.portfolio.description === "string") setPortfolioDesc(v.portfolio.description);
            if (typeof v.portfolio.whenToShare === "string") setPortfolioWhen(v.portfolio.whenToShare);
          }
          if (typeof v.compTargets === "string") setCompTargets(v.compTargets);
          if (Array.isArray(v.negotiationScripts) && v.negotiationScripts.length) {
            setNegotiationScripts(v.negotiationScripts.join("\n"));
          }
          if (Array.isArray(v.locationPolicy) && v.locationPolicy.length) {
            setLocationPolicy(v.locationPolicy.join("\n"));
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const filledCount = sections.filter((s) => s.state === "filled").length;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setStatusMsg(null);
    const payload: Record<string, unknown> = {};

    const cleanRoles = targetRoles.filter((r) => r.archetype.trim());
    if (cleanRoles.length) payload.targetRoles = cleanRoles;

    const cleanFraming = adaptiveFraming.filter((r) => r.role.trim() && r.emphasize.trim());
    if (cleanFraming.length) payload.adaptiveFraming = cleanFraming;

    const cleanLevel = naturalLevel.filter((r) => r.stage.trim() && r.title.trim());
    if (cleanLevel.length) payload.naturalLevel = cleanLevel;

    if (exitNarrative.trim()) payload.exitNarrative = exitNarrative.trim();
    if (crossCuttingAdvantage.trim()) payload.crossCuttingAdvantage = crossCuttingAdvantage.trim();
    if (portfolioUrl.trim()) {
      payload.portfolio = {
        url: portfolioUrl.trim(),
        description: portfolioDesc.trim(),
        whenToShare: portfolioWhen.trim(),
      };
    }
    if (compTargets.trim()) payload.compTargets = compTargets.trim();

    const scripts = negotiationScripts
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (scripts.length) payload.negotiationScripts = scripts;

    const locs = locationPolicy
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (locs.length) payload.locationPolicy = locs;

    if (Object.keys(payload).length === 0) {
      setSaving(false);
      setStatusMsg({ kind: "err", text: "Isi minimal satu bagian sebelum menyimpan." });
      return;
    }

    try {
      const r = await fetch("/api/personalization", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; labels?: string[] };
      if (!r.ok || !d.ok) {
        setStatusMsg({ kind: "err", text: d.error || "Gagal menyimpan personalization." });
        return;
      }
      setStatusMsg({
        kind: "ok",
        text: `Personalisasi profil tersimpan (${(d.labels || []).join(", ") || "diperbarui"}).`,
      });
      loadStatus();
      window.dispatchEvent(new CustomEvent("co-onboarding-changed"));
    } catch {
      setStatusMsg({ kind: "err", text: "Koneksi gagal saat menyimpan personalization." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className={bare ? undefined : "mx-auto mt-2 max-w-2xl px-6 pb-6"}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-4 rounded-md border border-border bg-surface px-4 py-3 text-left transition-colors hover:bg-surface-hover"
      >
        <div>
          <p className="text-sm font-medium text-foreground">Personalisasi Profil</p>
          <p className="text-xs text-faint">
            Target roles, adaptive framing, natural level, comp targets, dan location policy ({filledCount}/{sections.length || 9} terisi)
          </p>
        </div>
        {open ? <ChevronDown className="size-4 text-muted" /> : <ChevronRight className="size-4 text-muted" />}
      </button>

      {open && (
        <form onSubmit={handleSave} className="mt-3 space-y-5 rounded-md border border-border bg-surface p-4">
          {sections.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {sections.map((s) => (
                <span
                  key={s.id}
                  className={`rounded border px-2 py-0.5 text-[11px] ${
                    s.state === "filled"
                      ? "border-brand/40 bg-brand-soft text-brand-text"
                      : "border-border text-faint"
                  }`}
                >
                  {s.heading.replace(/^## Your /, "")}: {s.state}
                </span>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted">Target Roles</label>
              <button
                type="button"
                className={btnAddCls}
                onClick={() => setTargetRoles((prev) => [...prev, { archetype: "", axes: "", buys: "" }])}
              >
                <Plus className="size-3" /> Tambah
              </button>
            </div>
            {targetRoles.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  className={inputCls}
                  placeholder="Archetype (mis. Backend Engineer)"
                  value={row.archetype}
                  onChange={(e) =>
                    setTargetRoles((prev) => prev.map((r, i) => (i === idx ? { ...r, archetype: e.target.value } : r)))
                  }
                />
                <input
                  className={inputCls}
                  placeholder="Thematic axes"
                  value={row.axes}
                  onChange={(e) =>
                    setTargetRoles((prev) => prev.map((r, i) => (i === idx ? { ...r, axes: e.target.value } : r)))
                  }
                />
                <div className="flex gap-1.5">
                  <input
                    className={inputCls}
                    placeholder="What they buy"
                    value={row.buys}
                    onChange={(e) =>
                      setTargetRoles((prev) => prev.map((r, i) => (i === idx ? { ...r, buys: e.target.value } : r)))
                    }
                  />
                  {targetRoles.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setTargetRoles((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-md border border-border px-2 text-muted hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted">Adaptive Framing</label>
              <button
                type="button"
                className={btnAddCls}
                onClick={() => setAdaptiveFraming((prev) => [...prev, { role: "", emphasize: "", proof: "" }])}
              >
                <Plus className="size-3" /> Tambah
              </button>
            </div>
            {adaptiveFraming.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  className={inputCls}
                  placeholder="If the role is..."
                  value={row.role}
                  onChange={(e) =>
                    setAdaptiveFraming((prev) => prev.map((r, i) => (i === idx ? { ...r, role: e.target.value } : r)))
                  }
                />
                <input
                  className={inputCls}
                  placeholder="Emphasize about you..."
                  value={row.emphasize}
                  onChange={(e) =>
                    setAdaptiveFraming((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, emphasize: e.target.value } : r)),
                    )
                  }
                />
                <div className="flex gap-1.5">
                  <input
                    className={inputCls}
                    placeholder="Proof point (mis. pengalaman kerja utama)"
                    value={row.proof}
                    onChange={(e) =>
                      setAdaptiveFraming((prev) => prev.map((r, i) => (i === idx ? { ...r, proof: e.target.value } : r)))
                    }
                  />
                  {adaptiveFraming.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAdaptiveFraming((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-md border border-border px-2 text-muted hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                Natural Level &amp; Company-Stage Calibration
              </label>
              <button
                type="button"
                className={btnAddCls}
                onClick={() => setNaturalLevel((prev) => [...prev, { stage: "", title: "", why: "" }])}
              >
                <Plus className="size-3" /> Tambah
              </button>
            </div>
            {naturalLevel.map((row, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  className={inputCls}
                  placeholder="Company stage (mis. Series B)"
                  value={row.stage}
                  onChange={(e) =>
                    setNaturalLevel((prev) => prev.map((r, i) => (i === idx ? { ...r, stage: e.target.value } : r)))
                  }
                />
                <input
                  className={inputCls}
                  placeholder="Title that fits you"
                  value={row.title}
                  onChange={(e) =>
                    setNaturalLevel((prev) => prev.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r)))
                  }
                />
                <div className="flex gap-1.5">
                  <input
                    className={inputCls}
                    placeholder="Why (evidence)"
                    value={row.why}
                    onChange={(e) =>
                      setNaturalLevel((prev) => prev.map((r, i) => (i === idx ? { ...r, why: e.target.value } : r)))
                    }
                  />
                  {naturalLevel.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setNaturalLevel((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-md border border-border px-2 text-muted hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted">Exit Narrative</label>
              <textarea
                rows={3}
                className={inputCls}
                placeholder="Alasan pindah atau fokus karier berikutnya..."
                value={exitNarrative}
                onChange={(e) => setExitNarrative(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted">Cross-cutting Advantage</label>
              <textarea
                rows={3}
                className={inputCls}
                placeholder="Keunggulan lintas bidang yang membedakan Anda..."
                value={crossCuttingAdvantage}
                onChange={(e) => setCrossCuttingAdvantage(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted">Portfolio / Demo</label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                className={inputCls}
                placeholder="https://..."
                value={portfolioUrl}
                onChange={(e) => setPortfolioUrl(e.target.value)}
              />
              <input
                className={inputCls}
                placeholder="Deskripsi singkat"
                value={portfolioDesc}
                onChange={(e) => setPortfolioDesc(e.target.value)}
              />
              <input
                className={inputCls}
                placeholder="Kapan dibagikan"
                value={portfolioWhen}
                onChange={(e) => setPortfolioWhen(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted">Comp Targets</label>
            <textarea
              rows={2}
              className={inputCls}
              placeholder="Target gaji / kompensasi..."
              value={compTargets}
              onChange={(e) => setCompTargets(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                Negotiation Scripts (1 per baris)
              </label>
              <textarea
                rows={3}
                className={inputCls}
                placeholder="Satu kalimat skrip per baris..."
                value={negotiationScripts}
                onChange={(e) => setNegotiationScripts(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wide text-muted">
                Location Policy (1 per baris)
              </label>
              <textarea
                rows={3}
                className={inputCls}
                placeholder="Remote Indonesia&#10;Onsite Surabaya / Jakarta"
                value={locationPolicy}
                onChange={(e) => setLocationPolicy(e.target.value)}
              />
            </div>
          </div>

          {statusMsg && (
            <p className={`text-xs ${statusMsg.kind === "ok" ? "text-brand-text" : "text-destructive"}`}>
              {statusMsg.text}
            </p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 disabled:opacity-60"
          >
            <Save className="size-4" />
            {saving ? "Menyimpan..." : "Simpan Personalization"}
          </button>
        </form>
      )}
    </section>
  );
}
