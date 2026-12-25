import { getServerUser, runWithServerUser } from "@/lib/user-context";
import { Radar } from "@/components/icons";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { PortalsView } from "@/components/portals-view";
import { PortalsVaultPanel } from "@/components/portals-vault-panel";
import { careerOpsRoot, portalsConfigPath } from "@/lib/career-ops";
import { resolveCodeRoot } from "@/lib/core/code-root.mjs";
import { loadPortalsDocument, readPortalsState, type WatchedCompany } from "@/lib/portals-config.mjs";
import { mergeExtractionsFromMysqlIntoDoc, syncPortalsYamlOnRead } from "@/lib/portals-mysql-store";
import { getT } from "@/lib/i18n/server";
import { rich } from "@/lib/i18n/rich";

export const dynamic = "force-dynamic";

function stablePortalId(entry: { id?: unknown; name?: unknown; careers_url?: unknown; provider?: unknown }): string {
  const existing = typeof entry.id === "string" ? entry.id.trim() : "";
  if (existing && /^[a-zA-Z0-9_-]{3,80}$/.test(existing)) return existing;
  const name = String(entry.name ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const careersUrl = String(entry.careers_url ?? "").trim().toLowerCase();
  const provider = String(entry.provider ?? "auto").trim().toLowerCase();
  const hash = createHash("sha256").update(`${name}|${careersUrl}|${provider}`).digest("hex").slice(0, 12);
  return `portal_${hash}`;
}

async function readInitialPortals(username: string): Promise<{
  watched: WatchedCompany[];
  titleFilter: { positive: string[]; negative: string[] };
  locationFilter: { allow: string[]; block: string[]; always_allow: string[]; block_hard: string[] };
  error: string | null;
}> {
  const root = careerOpsRoot();
  const file = portalsConfigPath(root);
  const empty = {
    watched: [] as WatchedCompany[],
    titleFilter: { positive: [] as string[], negative: [] as string[] },
    locationFilter: { allow: [] as string[], block: [] as string[], always_allow: [] as string[], block_hard: [] as string[] },
    error: null as string | null,
  };
  try {
    await syncPortalsYamlOnRead(username, file);
    if (!fs.existsSync(file)) return empty;
    const template = path.join(resolveCodeRoot(process.cwd(), process.env), "templates", "portals.example.yml");
    const { doc, seeded } = loadPortalsDocument(file, template);
    if (seeded) return empty;
    const merged = await mergeExtractionsFromMysqlIntoDoc(username, doc as Record<string, unknown>);
    const state = readPortalsState(merged.doc);
    const enriched = state.companies.map((c) => {
      const rec = c as Record<string, unknown>;
      return {
        ...c,
        id: stablePortalId(rec),
      } as WatchedCompany;
    });
    return {
      watched: enriched,
      titleFilter: state.titleFilter,
      locationFilter: state.locationFilter,
      error: null,
    };
  } catch (e) {
    return { ...empty, error: e instanceof Error ? e.message : String(e) };
  }
}

async function _PortalsPageImpl({ isSetup }: { isSetup: boolean }) {
  const t = await getT();
  const user = await getServerUser().catch(() => null);
  const username = user?.username || "default";
  const { watched, titleFilter, locationFilter, error } = await readInitialPortals(username);

  const target = process.env.CAREER_OPS_PORTALS?.trim() ? portalsConfigPath(careerOpsRoot()) : "portals.yml";
  return (
    <div className="mx-auto max-w-4xl px-6 py-8">
      <div className="flex items-center gap-3">
        <Radar className="size-6 text-brand-text" />
        <h1 className="font-display text-2xl tracking-tight text-landing">{t("Portals")}</h1>
      </div>
      <p className="mt-1.5 max-w-xl text-sm text-muted">
        {t("The companies career-ops watches for new roles. Run a health check to catch company boards that have quietly broken - a broken link means that company silently disappears from every future scan.")}
      </p>
      <p className="mt-1.5 text-xs text-faint">
        {rich(t("Tersimpan di konfigurasi portal kamu - ubah langsung di sini atau lewat asisten."), {
          code: (c) => <code className="text-muted">{c}</code>,
        })}
      </p>
      {error && (
        <p role="alert" className="mt-4 rounded-md border border-destructive-border bg-destructive-soft p-3 text-sm text-destructive">
          {rich(t("Gagal membaca konfigurasi portal: {error}"), {
            code: (c) => <code>{c}</code>,
            error,
          })}
        </p>
      )}
      <div className="mt-6">
        <PortalsView
          watched={watched}
          initialTitleFilter={titleFilter}
          initialLocationFilter={locationFilter}
          target={target}
          isSetup={isSetup}
        />
      </div>
      <PortalsVaultPanel watchedPortals={watched} />
    </div>
  );
}

export default async function PortalsPage({ searchParams }: { searchParams: Promise<{ setup?: string }> }) {
  const sp = await searchParams;
  return runWithServerUser(() => _PortalsPageImpl({ isSetup: sp?.setup === "1" }));
}
