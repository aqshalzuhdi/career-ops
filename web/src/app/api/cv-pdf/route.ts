import { withApiAuth } from "@/lib/user-context";
import { NextRequest } from "next/server";
import path from "node:path";
import { getActiveUserContext } from "@/lib/user-context";
import { pushUserFileToU3 } from "@/lib/u3-storage";
import fs from "node:fs";
import { cvPdfDisposition } from "@/lib/content-disposition.mjs";
import { locateTailoredPdf } from "@/lib/cv-pdf-file";
import { cvPdfSelectors } from "@/lib/cv-pdf-query.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function servePdf(file: string, downloadFlag: string | null): Response {
  const buf = fs.readFileSync(file);
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": cvPdfDisposition(file, downloadFlag),
      "Cache-Control": "no-store",
    },
  });
}

async function _GETImpl(req: NextRequest) {
  const located = await locateTailoredPdf(cvPdfSelectors(req.nextUrl.searchParams));
  if (!("file" in located)) return new Response(located.message, { status: located.status });
  try {
    const user = getActiveUserContext();
    if (user && located.file.startsWith(user.dataDir)) {
      void pushUserFileToU3(user.username, path.relative(user.dataDir, located.file).replace(/\\/g, "/"));
    }
    return servePdf(located.file, req.nextUrl.searchParams.get("download"));
  } catch {
    return new Response("could not read the PDF", { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl(req as any));
}
