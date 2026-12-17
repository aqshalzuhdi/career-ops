import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import {
  classifyCorePath,
  classifyFunctionalDomain,
  compareUpstreamWithLocal,
  computeFileDiff,
  fetchUpstreamChangelogAndReleases,
  isProtectedCustomPath,
  loadCoreUpdateRules,
  MAX_PATCH_FILES,
} from "@/lib/core-update";
import { callDirectAiWithUsage } from "@/lib/direct-ai";
import { resolveV1AiEnv } from "@/lib/public-api-v1";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PRIORITY_DOMAIN_ORDER = [
  "Job Portals / JobStreet",
  "Apply / Lamaran",
  "Templates & CV",
  "Modes / Prompt",
  "CLI & Scripts",
  "Config",
  "Docs",
  "Lainnya",
];

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user || !hasPermission(user, "admin.core_update.read")) {
        return NextResponse.json({ error: "Akses ditolak (butuh izin: admin.core_update.read)." }, { status: 403 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = (await req.json()) as Record<string, unknown>;
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }

      const insightMode = body.mode === "selected" ? "selected" : "full_release";
      const aiProvider = typeof body.aiProvider === "string" && body.aiProvider.trim() ? body.aiProvider.trim() : undefined;
      const aiModel = typeof body.aiModel === "string" && body.aiModel.trim() ? body.aiModel.trim() : undefined;

      const envRes = await resolveV1AiEnv(user, { aiProvider, aiModel });
      if (!envRes.ok) {
        return envRes.response;
      }

      const rules = await loadCoreUpdateRules();
      const rawPaths = Array.isArray(body.paths) ? body.paths.map(String) : [];
      const selectedPaths = Array.from(new Set(rawPaths.map((s) => s.trim()).filter(Boolean)));

      if (insightMode === "selected") {
        const paths = selectedPaths.slice(0, Math.min(MAX_PATCH_FILES, 10));
        if (paths.length === 0) {
          return NextResponse.json(
            { error: "Pilih minimal 1 file core untuk mode Selected Files Only (maksimal 10 file)." },
            { status: 400 },
          );
        }
        for (const p of paths) {
          if (isProtectedCustomPath(p, rules)) {
            return NextResponse.json({ error: `File "${p}" masuk blacklist custom.` }, { status: 400 });
          }
        }

        let totalAdd = 0;
        let totalDel = 0;
        const diffBlocks: string[] = [];
        let budget = 11_000;
        const fetchedCount = { ok: 0 };

        for (const p of paths) {
          try {
            const d = await computeFileDiff(p, rules);
            fetchedCount.ok += 1;
            totalAdd += d.additions;
            totalDel += d.deletions;
            if (budget > 200 && d.diff) {
              const slice = d.diff.slice(0, Math.min(budget, 2_500));
              const cat = classifyCorePath(d.path, rules);
              diffBlocks.push(`### ${d.path} (${d.status} | ${cat}, +${d.additions}/-${d.deletions})\n\`\`\`diff\n${slice}\n\`\`\``);
              budget -= slice.length;
            }
          } catch {
          }
        }

        if (diffBlocks.length === 0) {
          return NextResponse.json(
            { error: "Tidak ada diff yang berhasil diambil dari file yang dipilih untuk dianalisis AI." },
            { status: 502 },
          );
        }

        try {
          const prompt = [
            "Kamu adalah senior engineer yang membantu mereview update core dari repo career-ops-hq/career-ops ke repo custom aqshalzuhdi/career-ops.",
            "Jelaskan secara ringkas, konkret, dan actionable dalam bahasa Indonesia:",
            "1. Apa saja perubahan fungsi utama dari tiap file di bawah (hindari sekadar mengulang daftar file/jumlah baris).",
            "2. Apakah ada dampak ke Job Portals / JobStreet, alur pengiriman lamaran (Apply), atau Template CV.",
            "3. Apakah ada risiko bentrok dengan aplikasi web custom / MySQL / RBAC / U3 (jika tidak ada, sebutkan aman).",
            "4. Rekomendasi singkat: aman diadopsi langsung atau perlu penyesuaian.",
            "",
            diffBlocks.join("\n\n"),
          ].join("\n");

          const { text, usage } = await callDirectAiWithUsage(prompt, envRes.childEnv, {
            providerOverride: envRes.aiProvider,
            modelOverride: envRes.aiModel,
            maxTokens: 1500,
            temperature: 0.2,
          });
          const cleaned = text.trim();
          if (!cleaned) {
            return NextResponse.json(
              { error: `AI (${envRes.aiProvider || "default"}/${envRes.aiModel || "default"}) mengembalikan respons kosong.` },
              { status: 502 },
            );
          }

          return NextResponse.json({
            mode: "selected",
            provider: usage.provider || envRes.aiProvider || "default",
            model: usage.model || envRes.aiModel || "default",
            insight: cleaned,
            usage,
            stats: { files: fetchedCount.ok, additions: totalAdd, deletions: totalDel },
          });
        } catch (err) {
          return NextResponse.json(
            {
              error: `Gagal memanggil AI (${envRes.aiProvider || "default"}/${envRes.aiModel || "default"}): ${err instanceof Error ? err.message : String(err)}`,
            },
            { status: 502 },
          );
        }
      }

      // Mode: full_release
      try {
        const comparison = await compareUpstreamWithLocal(false, rules);
        const changelog = await fetchUpstreamChangelogAndReleases(comparison.localVersion);

        const changedCore = comparison.files.filter((f) => !f.protected && (f.status === "NEW" || f.status === "MODIFIED"));
        const byDomain = new Map<string, typeof changedCore>();
        for (const f of changedCore) {
          const dom = classifyFunctionalDomain(f.path);
          const list = byDomain.get(dom) || [];
          list.push(f);
          byDomain.set(dom, list);
        }

        const domainSummaryLines: string[] = [];
        for (const dom of PRIORITY_DOMAIN_ORDER) {
          const items = byDomain.get(dom);
          if (!items || items.length === 0) continue;
          const newCnt = items.filter((i) => i.status === "NEW").length;
          const modCnt = items.filter((i) => i.status === "MODIFIED").length;
          const sample = items.slice(0, 10).map((i) => `${i.path} (${i.status})`).join(", ");
          domainSummaryLines.push(
            `- ${dom}: ${items.length} file (${newCnt} baru, ${modCnt} berubah) -> ${sample}${items.length > 10 ? ", ..." : ""}`,
          );
        }

        // Priority sample diffs for concrete grounding
        const priorityPaths: string[] = [];
        const addPriority = (p: string) => {
          if (priorityPaths.length >= 6) return;
          if (!priorityPaths.includes(p) && !isProtectedCustomPath(p, rules)) {
            priorityPaths.push(p);
          }
        };
        for (const p of selectedPaths) addPriority(p);
        for (const dom of ["Job Portals / JobStreet", "Apply / Lamaran", "Templates & CV", "Modes / Prompt"]) {
          const items = byDomain.get(dom) || [];
          for (const it of items.slice(0, 2)) addPriority(it.path);
        }

        const diffBlocks: string[] = [];
        let diffBudget = 6_500;
        for (const p of priorityPaths) {
          if (diffBudget <= 250) break;
          try {
            const d = await computeFileDiff(p, rules);
            if (!d.diff) continue;
            const slice = d.diff.slice(0, Math.min(diffBudget, 1_400));
            diffBlocks.push(`### ${d.path} (${d.status}, +${d.additions}/-${d.deletions})\n\`\`\`diff\n${slice}\n\`\`\``);
            diffBudget -= slice.length;
          } catch {
          }
        }

        const promptParts = [
          `Kamu adalah senior engineer yang menganalisis perbedaan rilis upstream career-ops-hq/career-ops dari versi lokal (${comparison.localVersion}) ke versi upstream (${comparison.upstreamVersion}) untuk repo custom aqshalzuhdi/career-ops.`,
          "Jawab secara konkret, jujur (berdasarkan bukti di bawah, jangan mengarang fitur yang tidak tertulis), dan terstruktur dalam bahasa Indonesia:",
          "",
          "## Format Jawaban yang Diminta",
          "1. **Ringkasan Utama Rilis** (apa saja lompatan besar dari versi lokal ke upstream).",
          "2. **Job Portals / JobStreet**: apakah ada penambahan job portal baru, perubahan URL JobStreet, atau perbaikan scanner? Sebutkan bukti file/changelog jika ada, atau tulis 'tidak terdeteksi di data perubahan'.",
          "3. **Pengiriman Lamaran (Apply Flow)**: apakah ada peningkatan alur/otomatisasi apply atau batch lamaran?",
          "4. **Templates & CV**: apakah ada template CV baru, perbaikan ATS/format, atau perubahan render PDF?",
          "5. **Perubahan Lain & Risiko Bentrok**: dampak penting lain (modes/prompt/scripts/config) serta risiko terhadap custom web/MySQL/RBAC/U3.",
          "6. **Prioritas Adopsi**: file atau area mana yang paling layak diambil duluan.",
          "",
          `## Ringkasan File Core Berubah (${changedCore.length} file selectable)`,
          domainSummaryLines.length > 0
            ? domainSummaryLines.join("\n")
            : "- Tidak ada file core berbeda antara lokal dan upstream saat ini (atau seluruh file sudah selaras).",
        ];

        if (changelog.releasesExcerpt) {
          promptParts.push("", `## GitHub Releases (${changelog.releaseTags.join(", ") || "terbaru"})`, changelog.releasesExcerpt);
        }
        if (changelog.changelogExcerpt) {
          promptParts.push("", "## Cuplikan CHANGELOG.md Upstream", changelog.changelogExcerpt);
        }
        if (diffBlocks.length > 0) {
          promptParts.push("", "## Sampel Diff File Prioritas", diffBlocks.join("\n\n"));
        }

        const { text, usage } = await callDirectAiWithUsage(promptParts.join("\n"), envRes.childEnv, {
          providerOverride: envRes.aiProvider,
          modelOverride: envRes.aiModel,
          maxTokens: 1800,
          temperature: 0.2,
        });
        const cleaned = text.trim();
        if (!cleaned) {
          return NextResponse.json(
            { error: `AI (${envRes.aiProvider || "default"}/${envRes.aiModel || "default"}) mengembalikan respons kosong.` },
            { status: 502 },
          );
        }

        return NextResponse.json({
          mode: "full_release",
          provider: usage.provider || envRes.aiProvider || "default",
          model: usage.model || envRes.aiModel || "default",
          insight: cleaned,
          usage,
          stats: {
            files: changedCore.length,
            sampledDiffs: diffBlocks.length,
            hasChangelog: Boolean(changelog.changelogExcerpt),
            hasReleases: Boolean(changelog.releasesExcerpt),
          },
        });
      } catch (err) {
        return NextResponse.json(
          {
            error: `Gagal membuat Full Release AI Insight (${envRes.aiProvider || "default"}/${envRes.aiModel || "default"}): ${err instanceof Error ? err.message : String(err)}`,
          },
          { status: 502 },
        );
      }
    },
    "admin.core_update.read",
  );
}
