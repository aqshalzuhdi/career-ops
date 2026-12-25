"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, Loader2, Send } from "@/components/icons";
import type { ScheduledJobWebhookTransform, WebhookHeadingRule } from "@/lib/scheduled-jobs";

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

const DEFAULT_HEADINGS: WebhookHeadingRule[] = [
  {
    sectionType: "responsibilities",
    title: "Deskripsi Pekerjaan",
    aliases: ["Jobdesk", "Deskripsi Pekerjaan", "Tanggung Jawab", "Responsibilities", "Tugas"],
  },
  {
    sectionType: "requirements",
    title: "Kualifikasi",
    aliases: ["Kualifikasi", "Persyaratan", "Requirements", "Qualifications", "Syarat"],
  },
  {
    sectionType: "benefits",
    title: "Benefit",
    aliases: ["Benefit", "Fasilitas", "Benefits", "Keuntungan"],
  },
  {
    sectionType: "placement",
    title: "Penempatan",
    aliases: ["Penempatan", "Lokasi Kerja", "Placement", "Work Location"],
  },
  {
    sectionType: "how_to_apply",
    title: "Cara melamar",
    aliases: ["Cara Melamar", "Cara melamar", "How to Apply", "How to apply"],
  },
];

const DEFAULT_BULLETS = ["•", "\n- ", "\n* ", "\n· "];

export function WebhookSettingsSection({
  value,
  onChange,
}: {
  value: WebhookFormValue;
  onChange: (next: WebhookFormValue) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [transformOpen, setTransformOpen] = useState(Boolean(value.transform));
  const [headingsText, setHeadingsText] = useState(() =>
    JSON.stringify(value.transform?.normalizer?.headings ?? DEFAULT_HEADINGS, null, 2),
  );
  const [renamesText, setRenamesText] = useState(() =>
    JSON.stringify(value.transform?.mapper?.fieldRenames ?? {}, null, 2),
  );
  const [staticFieldsText, setStaticFieldsText] = useState(() =>
    JSON.stringify(value.transform?.mapper?.staticFields ?? {}, null, 2),
  );
  const [jsonError, setJsonError] = useState<string | null>(null);

  // Reusable Webhook Profiles master data
  const [profiles, setProfiles] = useState<WebhookProfileOption[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState("");
  const [showSaveProfile, setShowSaveProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [whPerms, setWhPerms] = useState({ read: false, create: false, update: false, delete: false });

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.user) return;
        const perms: string[] = Array.isArray(data.user.permissions) ? data.user.permissions : [];
        const isAll = data.user.role === "admin" || perms.includes("*");
        setWhPerms({
          read: isAll || perms.includes("setup.webhook_profiles.read"),
          create: isAll || perms.includes("setup.webhook_profiles.create"),
          update: isAll || perms.includes("setup.webhook_profiles.update"),
          delete: isAll || perms.includes("setup.webhook_profiles.delete"),
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  async function loadProfiles() {
    try {
      const res = await fetch("/api/webhook-profiles?scope=scheduled_scans", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.profiles)) setProfiles(data.profiles);
    } catch {
    }
  }

  useEffect(() => {
    if (value.enabled && whPerms.read) void loadProfiles();
  }, [value.enabled, whPerms.read]);

  const selectedProfile = value.profileId
    ? profiles.find((p) => p.id === value.profileId) ?? null
    : null;

  const normalizer = value.transform?.normalizer ?? {};
  const mapper = value.transform?.mapper ?? {};
  const mode = normalizer.mode ?? "strict_heading";
  const splitUrlArray = mapper.splitUrlArray !== false;
  const mapCustomCategory = mapper.mapCustomCategory !== false;
  const bulletText = (normalizer.bulletDelimiters ?? DEFAULT_BULLETS).join(", ");

  function applyProfile(profileId: string) {
    setProfileMsg(null);
    if (!profileId) {
      onChange({ ...value, profileId: undefined });
      return;
    }
    const p = profiles.find((item) => item.id === profileId);
    if (!p) return;
    setHeadingsText(JSON.stringify(p.transform?.normalizer?.headings ?? DEFAULT_HEADINGS, null, 2));
    setRenamesText(JSON.stringify(p.transform?.mapper?.fieldRenames ?? {}, null, 2));
    setStaticFieldsText(JSON.stringify(p.transform?.mapper?.staticFields ?? {}, null, 2));
    onChange({
      ...value,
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

  async function handleSaveAsProfile() {
    const cleanName = profileNameDraft.trim();
    if (!cleanName) {
      setProfileMsg({ ok: false, text: "Masukkan nama profil webhook terlebih dahulu." });
      return;
    }
    if (!value.callbackUrl.trim()) {
      setProfileMsg({ ok: false, text: "Isi Callback URL sebelum menyimpan profil." });
      return;
    }
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const res = await fetch("/api/webhook-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          callbackUrl: value.callbackUrl.trim(),
          callbackToken: value.callbackToken.trim() || undefined,
          deliveryMode: value.deliveryMode,
          matchPolicy: value.matchPolicy,
          notifyOnEmpty: value.notifyOnEmpty,
          transform: value.transform,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.profile?.id) {
        setProfileMsg({ ok: false, text: data?.error || "Gagal menyimpan profil webhook." });
        return;
      }
      await loadProfiles();
      onChange({
        ...value,
        profileId: data.profile.id,
        callbackToken: "",
        hasCallbackToken: data.profile.hasCallbackToken,
      });
      setProfileNameDraft("");
      setShowSaveProfile(false);
      setProfileMsg({
        ok: true,
        text: `Profil "${data.profile.name}" berhasil disimpan.`,
      });
    } catch (err) {
      setProfileMsg({
        ok: false,
        text: err instanceof Error ? err.message : "Gagal menyimpan profil webhook.",
      });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleDeleteProfile() {
    if (!value.profileId) return;
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const res = await fetch(`/api/webhook-profiles/${encodeURIComponent(value.profileId)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setProfileMsg({ ok: false, text: "Gagal menghapus profil webhook." });
        return;
      }
      await loadProfiles();
      onChange({ ...value, profileId: undefined });
      setProfileMsg({ ok: true, text: "Profil webhook dihapus." });
    } catch {
      setProfileMsg({ ok: false, text: "Gagal menghapus profil webhook." });
    } finally {
      setSavingProfile(false);
    }
  }

  function updateTransform(patch: {
    normalizer?: NonNullable<ScheduledJobWebhookTransform["normalizer"]>;
    mapper?: NonNullable<ScheduledJobWebhookTransform["mapper"]>;
  }) {
    onChange({
      ...value,
      transform: {
        normalizer: {
          mode,
          bulletDelimiters: normalizer.bulletDelimiters ?? DEFAULT_BULLETS,
          headings: normalizer.headings ?? DEFAULT_HEADINGS,
          ...normalizer,
          ...patch.normalizer,
        },
        mapper: {
          splitUrlArray,
          mapCustomCategory,
          fieldRenames: mapper.fieldRenames ?? {},
          staticFields: mapper.staticFields ?? {},
          ...mapper,
          ...patch.mapper,
        },
      },
    });
  }

  function handleHeadingsBlur() {
    try {
      const parsed = JSON.parse(headingsText);
      if (!Array.isArray(parsed)) {
        setJsonError("Headings rules must be a JSON array.");
        return;
      }
      setJsonError(null);
      updateTransform({ normalizer: { headings: parsed } });
    } catch {
      setJsonError("Invalid JSON in heading rules.");
    }
  }

  function handleRenamesBlur() {
    try {
      const parsed = JSON.parse(renamesText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("Field renames must be a JSON object.");
        return;
      }
      setJsonError(null);
      updateTransform({ mapper: { fieldRenames: parsed } });
    } catch {
      setJsonError("Invalid JSON in field renames.");
    }
  }

  function handleStaticFieldsBlur() {
    try {
      const parsed = JSON.parse(staticFieldsText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("Static fields must be a JSON object.");
        return;
      }
      setJsonError(null);
      updateTransform({ mapper: { staticFields: parsed } });
    } catch {
      setJsonError("Invalid JSON in static fields.");
    }
  }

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
            Pilih profil webhook tersimpan atau atur manual (reuses X-Callback-Token protocol).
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
          {/* Master Data Profile Selector (ACL-gated) */}
          {(whPerms.read || whPerms.create) && (
          <div className="space-y-2 rounded-md border border-border bg-background/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="wh-profile" className="font-medium text-foreground">
                Webhook Profile
              </label>
              <div className="flex items-center gap-2">
                {whPerms.read && (
                  <a
                    href="/webhook-profiles"
                    className="text-[11px] font-medium text-foreground hover:underline"
                  >
                    Kelola / Edit Profil →
                  </a>
                )}
                {whPerms.create && (
                  <button
                    type="button"
                    onClick={() => setShowSaveProfile((prev) => !prev)}
                    className="text-[11px] text-muted hover:text-foreground hover:underline"
                  >
                    {showSaveProfile ? "Batal" : "+ Simpan Cepat"}
                  </button>
                )}
              </div>
            </div>

            <div className="flex gap-2">
              <select
                id="wh-profile"
                value={value.profileId || ""}
                onChange={(e) => applyProfile(e.target.value)}
                className="flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
              >
                <option value="">-- Manual / Custom --</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.transform?.normalizer?.mode || "strict_heading"})
                  </option>
                ))}
              </select>
              {value.profileId && whPerms.delete && (
                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={handleDeleteProfile}
                  className="rounded-md border border-destructive-border bg-destructive-soft px-2.5 py-1.5 text-[11px] text-destructive disabled:opacity-50"
                >
                  Hapus
                </button>
              )}
            </div>

            {selectedProfile && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                <span className="truncate font-mono">{selectedProfile.callbackUrl}</span>
                {selectedProfile.hasCallbackToken && (
                  <span className="rounded border border-success-border bg-success-soft px-1.5 py-0.5 text-[10px] text-success">
                    Token tersimpan
                  </span>
                )}
              </div>
            )}

            {showSaveProfile && (
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={profileNameDraft}
                  onChange={(e) => setProfileNameDraft(e.target.value)}
                  placeholder="Misal: Backend GAS MakaryoHub"
                  className="flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                />
                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={handleSaveAsProfile}
                  className="rounded-md border border-border bg-surface px-3 py-1.5 font-medium text-foreground hover:bg-surface-hover disabled:opacity-50"
                >
                  {savingProfile ? "Menyimpan..." : "Simpan"}
                </button>
              </div>
            )}

            {profileMsg && (
              <div
                className={`rounded border px-2 py-1 text-[11px] ${
                  profileMsg.ok
                    ? "border-success-border bg-success-soft text-success"
                    : "border-destructive-border bg-destructive-soft text-destructive"
                }`}
              >
                {profileMsg.text}
              </div>
            )}
          </div>
          )}

          {/* Inline overrides (shown for manual mode or editing before saving as profile) */}
          {!selectedProfile && (
            <>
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

              <div className="rounded-md border border-border bg-background/60 p-3">
                <button
                  type="button"
                  onClick={() => setTransformOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between text-left font-medium text-foreground"
                >
                  <span>Payload &amp; Description Normalizer</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-muted transition-transform ${transformOpen ? "rotate-180" : ""}`}
                  />
                </button>
                <p className="mt-0.5 text-[11px] text-faint">
                  Normalize description into structured sections/items and map fields before webhook dispatch.
                </p>

                {transformOpen && (
                  <div className="mt-3 space-y-3 border-t border-border pt-3">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <label htmlFor="wh-norm-mode" className="mb-1 block text-muted">
                          Description Mode
                        </label>
                        <select
                          id="wh-norm-mode"
                          value={mode}
                          onChange={(e) =>
                            updateTransform({
                              normalizer: {
                                mode: e.target.value as "strict_heading" | "single_description" | "off",
                              },
                            })
                          }
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-foreground"
                        >
                          <option value="strict_heading">Strict Heading Parser (default)</option>
                          <option value="single_description">Single Description Section</option>
                          <option value="off">Off (raw payload only)</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="wh-bullets" className="mb-1 block text-muted">
                          Bullet Delimiters (comma-separated)
                        </label>
                        <input
                          id="wh-bullets"
                          type="text"
                          value={bulletText}
                          onChange={(e) => {
                            const list = e.target.value
                              .split(",")
                              .map((s) => s.trim())
                              .filter(Boolean);
                            updateTransform({ normalizer: { bulletDelimiters: list } });
                          }}
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-foreground"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-4">
                      <label className="flex items-center gap-2 text-foreground">
                        <input
                          type="checkbox"
                          checked={splitUrlArray}
                          onChange={(e) =>
                            updateTransform({ mapper: { splitUrlArray: e.target.checked } })
                          }
                          className="h-3.5 w-3.5 accent-brand"
                        />
                        Split URL array (`email` &amp; `applyUrl`)
                      </label>
                      <label className="flex items-center gap-2 text-foreground">
                        <input
                          type="checkbox"
                          checked={mapCustomCategory}
                          onChange={(e) =>
                            updateTransform({ mapper: { mapCustomCategory: e.target.checked } })
                          }
                          className="h-3.5 w-3.5 accent-brand"
                        />
                        Map `_custom.category` → `category`
                      </label>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label htmlFor="wh-headings" className="text-muted">
                          Heading Rules (JSON)
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setHeadingsText(JSON.stringify(DEFAULT_HEADINGS, null, 2));
                            setJsonError(null);
                            updateTransform({ normalizer: { headings: DEFAULT_HEADINGS } });
                          }}
                          className="text-[11px] text-faint hover:text-foreground"
                        >
                          Reset default
                        </button>
                      </div>
                      <textarea
                        id="wh-headings"
                        rows={5}
                        value={headingsText}
                        onChange={(e) => setHeadingsText(e.target.value)}
                        onBlur={handleHeadingsBlur}
                        className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <label htmlFor="wh-renames" className="mb-1 block text-muted">
                          Field Renames (JSON)
                        </label>
                        <textarea
                          id="wh-renames"
                          rows={3}
                          value={renamesText}
                          onChange={(e) => setRenamesText(e.target.value)}
                          onBlur={handleRenamesBlur}
                          placeholder='{"applyUrl": "source_apply_url"}'
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                        />
                      </div>
                      <div>
                        <label htmlFor="wh-static" className="mb-1 block text-muted">
                          Static Fields (JSON)
                        </label>
                        <textarea
                          id="wh-static"
                          rows={3}
                          value={staticFieldsText}
                          onChange={(e) => setStaticFieldsText(e.target.value)}
                          onBlur={handleStaticFieldsBlur}
                          placeholder='{"source": "makaryohub"}'
                          className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-[11px] text-foreground"
                        />
                      </div>
                    </div>

                    {jsonError && (
                      <div className="rounded border border-destructive-border bg-destructive-soft px-2.5 py-1.5 text-[11px] text-destructive">
                        {jsonError}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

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
