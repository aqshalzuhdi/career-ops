import { NextResponse, type NextRequest } from "next/server";
import { hasPermission } from "@/lib/auth-rbac";
import { classifyCorePath, computeFileDiff, isProtectedCustomPath, MAX_PATCH_FILES } from "@/lib/core-update";
import { callDirectAi } from "@/lib/direct-ai";
import { resolveV1AiEnv } from "@/lib/public-api-v1";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
      const rawPaths = Array.isArray(body.paths) ? body.paths.map(String) : [];
      const paths = Array.from(new Set(rawPaths.map((s) => s.trim()).filter(Boolean))).slice(0, Math.min(MAX_PATCH_FILES, 10));
      if (paths.length === 0) {
        return NextResponse.json({ error: "Pilih minimal 1 file core untuk dianalisis (maksimal 10 file per analisis)." }, { status: 400 });
      }
      for (const p of paths) {
        if (isProtectedCustomPath(p)) {
          return NextResponse.json({ error: `File "${p}" masuk blacklist custom.` }, { status: 400 });
        }
      }

      const diffs = [];
      let totalAdd = 0;
      let totalDel = 0;
      const diffBlocks: string[] = [];
      let budget = 11_000;

      for (const p of paths) {
        try {
          const d = await computeFileDiff(p);
          diffs.push({ path: d.path, status: d.status, category: classifyCorePath(d.path), additions: d.additions, deletions: d.deletions });
          totalAdd += d.additions;
          totalDel += d.deletions;
          if (budget > 200 && d.diff) {
            const slice = d.diff.slice(0, Math.min(budget, 2_500));
            diffBlocks.push(`### ${d.path} (${d.status}, +${d.additions}/-${d.deletions})\n\`\`\`diff\n${slice}\n\`\`\``);
            budget -= slice.length;
          }
        } catch {
        }
      }

      const fallbackSummary = [
        `Ringkasan otomatis untuk ${diffs.length} file terpilih (+${totalAdd} / -${totalDel} baris):`,
        ...diffs.map((d) => `- ${d.path} [${d.status} | ${d.category}]: +${d.additions} / -${d.deletions}`),
      ].join("\n");

      if (diffBlocks.length === 0) {
        return NextResponse.json(
          { error: "Tidak ada diff yang berhasil diambil dari file yang dipilih untuk dianalisis AI." },
          { status: 502 },
        );
      }

      const aiProvider = typeof body.aiProvider === "string" && body.aiProvider.trim() ? body.aiProvider.trim() : undefined;
      const aiModel = typeof body.aiModel === "string" && body.aiModel.trim() ? body.aiModel.trim() : undefined;
      const envRes = await resolveV1AiEnv(user, { aiProvider, aiModel });
      if (!envRes.ok) {
        return NextResponse.json({
          mode: "deterministic",
          insight: fallbackSummary,
          stats: { files: diffs.length, additions: totalAdd, deletions: totalDel },
        });
      }

      try {
        const prompt = [
          "Kamu adalah senior engineer yang membantu mereview update core dari repo career-ops-hq/career-ops ke repo custom aqshalzuhdi/career-ops.",
          "Jelaskan secara ringkas, jelas, dan actionable dalam bahasa Indonesia:",
          "1. Apa saja perubahan fungsi utama dari tiap file di bawah.",
          "2. Apakah ada risiko bentrok dengan aplikasi web custom/MySQL/RBAC (jika tidak ada, sebutkan aman).",
          "3. Rekomendasi singkat: aman diadopsi langsung atau perlu penyesuaian.",
          "",
          diffBlocks.join("\n\n"),
        ].join("\n");

        const text = await callDirectAi(prompt, envRes.childEnv, {
          providerOverride: envRes.aiProvider,
          modelOverride: envRes.aiModel,
          maxTokens: 1200,
          temperature: 0.2,
        });

        return NextResponse.json({
          mode: "ai",
          insight: text.trim() || fallbackSummary,
          stats: { files: diffs.length, additions: totalAdd, deletions: totalDel },
        });
      } catch {
        return NextResponse.json({
          mode: "deterministic",
          insight: fallbackSummary,
          stats: { files: diffs.length, additions: totalAdd, deletions: totalDel },
        });
      }
    },
    "admin.core_update.read",
  );
}
