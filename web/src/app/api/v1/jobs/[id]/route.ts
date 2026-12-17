import { NextResponse, type NextRequest } from "next/server";
import { lookupV1JobStatus } from "@/lib/public-api-v1";
import { withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "Autentikasi dibutuhkan." }, { status: 401 });
      }
      const { id } = await context.params;
      const cleanId = String(id || "").trim();
      if (!cleanId) {
        return NextResponse.json({ error: "ID job wajib diisi." }, { status: 400 });
      }
      const job = await lookupV1JobStatus(cleanId, user.username);
      if (!job) {
        return NextResponse.json({ error: "Job tidak ditemukan." }, { status: 404 });
      }
      return NextResponse.json(job, { status: 200 });
    },
    "api.jobs.read",
  );
}
