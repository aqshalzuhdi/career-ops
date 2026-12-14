import { NextResponse, type NextRequest } from "next/server";
import { hashPassword, loadUsersDb, saveUsersDb, verifyPassword } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      if (!user) {
        return NextResponse.json({ error: "Mode single-user tidak mendukung ubah password." }, { status: 400 });
      }
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const oldPassword = String(body.oldPassword || "");
      const newPassword = String(body.newPassword || "");
      if (newPassword.length < 6) {
        return NextResponse.json({ error: "Password baru minimal 6 karakter." }, { status: 400 });
      }

      const db = await loadUsersDb();
      const target = db.users.find((u) => u.username === user.username);
      if (!target || !verifyPassword(oldPassword, target.salt, target.passwordHash)) {
        return NextResponse.json({ error: "Password lama tidak sesuai." }, { status: 400 });
      }
      const { salt, hash } = hashPassword(newPassword);
      target.salt = salt;
      target.passwordHash = hash;
      await saveUsersDb(db);
      return NextResponse.json({ ok: true });
    },
    null,
  );
}
