import fs from "node:fs";
import path from "node:path";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { readJsonObject } from "@/lib/json-body";
import { careerOpsRoot } from "@/lib/career-ops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _POSTImpl(req: Request) {
  const body = await readJsonObject<{ markdown?: unknown }>(req);
  const markdown = typeof body?.markdown === "string" ? body.markdown.trim() : "";
  if (!markdown) {
    return NextResponse.json({ error: "Konten CV tidak boleh kosong." }, { status: 400 });
  }
  const root = careerOpsRoot();
  const cvPath = path.join(root, "cv.md");
  try {
    let nextMarkdown = markdown;
    if (fs.existsSync(cvPath)) {
      const existing = fs.readFileSync(cvPath, "utf8");
      const backupPath = path.join(root, `cv.md.bak-${Date.now()}`);
      fs.copyFileSync(cvPath, backupPath);
      if (!/^#\s+/m.test(markdown)) {
        const match = existing.match(/^([\s\S]*?)(?=\r?\n##\s)/);
        const header = match?.[1]?.trim();
        if (header) {
          nextMarkdown = `${header}\n\n${markdown}`;
        }
      }
    }
    fs.writeFileSync(cvPath, `${nextMarkdown}\n`, "utf8");
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Gagal memperbarui CV utama." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
