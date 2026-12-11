import type { NextRequest } from "next/server";
import { withApiAuth } from "@/lib/user-context";
import { NextResponse } from "next/server";
import { readMemory, rememberFact } from "@/lib/career-ops";
import { readJsonObject } from "@/lib/json-body";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function _GETImpl() {
  return NextResponse.json({ memory: readMemory() });
}

async function _POSTImpl(req: Request) {
  const b = await readJsonObject<{ fact?: string }>(req);
  if (!b) return NextResponse.json({ error: "bad json" }, { status: 400 });
  const fact = (b.fact ?? "").toString();
  if (!fact.trim()) return NextResponse.json({ error: "fact required" }, { status: 400 });

  const result = rememberFact(fact);

  if (result === "error") {
    return NextResponse.json(
      { error: "could not read or write modes/_profile.md - the fact was not saved and the file was left as it is" },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, deduped: result === "deduped" });
}

export async function GET(req: NextRequest) {
  return withApiAuth(req, () => _GETImpl());
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, () => _POSTImpl(req as any));
}
