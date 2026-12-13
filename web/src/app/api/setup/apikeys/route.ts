import { NextResponse, type NextRequest } from "next/server";
import { loadUserEnv, saveUserEnv } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

const ALLOWED_KEYS = [
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "JOBSTREET_PROXY",
] as const;

function maskValue(v: string | undefined): string {
  if (!v) return "";
  if (v.length <= 8) return "••••••••";
  return `${v.slice(0, 4)}••••${v.slice(-4)}`;
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    (user) => {
      const env = user ? loadUserEnv(user.username) : {};
      const keys: Record<string, { configured: boolean; masked: string }> = {};
      for (const k of ALLOWED_KEYS) {
        const val = env[k] || "";
        keys[k] = { configured: Boolean(val), masked: maskValue(val) };
      }
      return NextResponse.json({ keys, aiProvider: env.CAREER_OPS_AI_PROVIDER || "", aiModel: env.CAREER_OPS_AI_MODEL || "" });
    },
    "tab_setup",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "API key per-user membutuhkan mode multi-user." }, { status: 400 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const updates: Record<string, string> = {};
      for (const k of ALLOWED_KEYS) {
        if (typeof body[k] === "string") {
          updates[k] = body[k];
        }
      }
      if (typeof body.aiProvider === "string") updates.CAREER_OPS_AI_PROVIDER = body.aiProvider.trim().toLowerCase();
      if (typeof body.aiModel === "string") updates.CAREER_OPS_AI_MODEL = body.aiModel.trim();
      saveUserEnv(user.username, updates);
      return NextResponse.json({ ok: true });
    },
    "tab_setup",
  );
}
