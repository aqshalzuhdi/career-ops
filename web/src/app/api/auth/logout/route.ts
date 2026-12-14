import { NextResponse, type NextRequest } from "next/server";
import { appendTrafficLog, authenticateCookie, deleteSession } from "@/lib/auth-rbac";
import { getClientIpFromRequest } from "@/lib/user-context";

export async function POST(req: NextRequest) {
  const sid = req.cookies.get("cops_sid")?.value;
  const user = await authenticateCookie(sid);
  if (sid) await deleteSession(sid);

  if (user) {
    appendTrafficLog({
      username: user.username,
      ip: getClientIpFromRequest(req),
      category: "AUTH",
      method: "POST",
      path: "/api/auth/logout",
      status: 200,
      detail: "Logout",
    });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set("cops_sid", "", { path: "/", maxAge: 0 });
  return res;
}
