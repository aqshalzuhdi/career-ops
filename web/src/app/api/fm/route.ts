import fs from "node:fs";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { careerOpsRoot } from "@/lib/career-ops";
import { hasPermission } from "@/lib/auth-rbac";
import { withApiAuth } from "@/lib/user-context";
import { deleteUserFileFromU3, pushUserFileToU3 } from "@/lib/u3-storage";
import { pushUserTextFileToMysql } from "@/lib/user-text-sync";

function resolveSafePath(root: string, rel: string): string | null {
  const cleanRel = String(rel || "").replace(/^[/\\]+/, "");
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, cleanRel);
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
    return null;
  }
  return target;
}

export async function GET(req: NextRequest) {
  return withApiAuth(
    req,
    () => {
      const root = careerOpsRoot();
      const action = req.nextUrl.searchParams.get("action") || "list";
      const rel = req.nextUrl.searchParams.get("path") || "";
      const target = resolveSafePath(root, rel);
      if (!target) {
        return NextResponse.json({ error: "Path tidak valid." }, { status: 400 });
      }

      if (action === "list") {
        if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
          return NextResponse.json({ error: "Direktori tidak ditemukan." }, { status: 404 });
        }
        const entries = fs.readdirSync(target, { withFileTypes: true }).map((ent) => {
          const full = path.join(target, ent.name);
          const stat = fs.statSync(full);
          return {
            name: ent.name,
            path: path.relative(root, full).replace(/\\/g, "/"),
            type: ent.isDirectory() ? "dir" : "file",
            size: ent.isDirectory() ? 0 : stat.size,
            mtime: stat.mtime.toISOString(),
          };
        });
        entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
        return NextResponse.json({ path: rel, entries });
      }

      if (action === "read") {
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          return NextResponse.json({ error: "File tidak ditemukan." }, { status: 404 });
        }
        const stat = fs.statSync(target);
        if (stat.size > 2 * 1024 * 1024) {
          return NextResponse.json({ error: "File terlalu besar untuk preview (>2MB)." }, { status: 413 });
        }
        const content = fs.readFileSync(target, "utf8");
        return NextResponse.json({ path: rel, content, size: stat.size });
      }

      if (action === "download") {
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          return NextResponse.json({ error: "File tidak ditemukan." }, { status: 404 });
        }
        const buf = fs.readFileSync(target);
        const filename = path.basename(target).replace(/["\r\n]/g, "_");
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": "application/octet-stream",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      }

      return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
    },
    "files.manager.read",
  );
}

export async function POST(req: NextRequest) {
  return withApiAuth(
    req,
    async (user) => {
      const root = careerOpsRoot();
      const ct = req.headers.get("content-type") || "";
      if (ct.includes("multipart/form-data")) {
        const form = await req.formData();
        const file = form.get("file");
        const dir = String(form.get("dir") || "").replace(/^[/\\]+/, "").replace(/[/\\]+$/, "");
        if (!file || !(file instanceof File)) {
          return NextResponse.json({ error: "File wajib dipilih." }, { status: 400 });
        }
        if (file.size > 50 * 1024 * 1024) {
          return NextResponse.json({ error: "Ukuran file maksimal 50MB." }, { status: 413 });
        }
        const safeName = path.basename(file.name).replace(/[/\\\0]/g, "_");
        if (!safeName || safeName === "." || safeName === "..") {
          return NextResponse.json({ error: "Nama file tidak valid." }, { status: 400 });
        }
        const rel = dir ? `${dir}/${safeName}` : safeName;
        const target = resolveSafePath(root, rel);
        if (!target || target === path.resolve(root)) {
          return NextResponse.json({ error: "Path tidak valid." }, { status: 400 });
        }
        const exists = fs.existsSync(target);
        if (user && !hasPermission(user, exists ? "files.manager.update" : "files.manager.create")) {
          return NextResponse.json({ error: exists ? "Izin files.manager.update diperlukan." : "Izin files.manager.create diperlukan." }, { status: 403 });
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, Buffer.from(await file.arrayBuffer()));
        if (user) {
          await pushUserTextFileToMysql(user.username, rel);
          await pushUserFileToU3(user.username, rel);
        }
        return NextResponse.json({ ok: true, path: rel });
      }
      let body: Record<string, unknown> = {};
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
      }
      const action = String(body.action || "");
      const rel = String(body.path || "");
      const target = resolveSafePath(root, rel);
      if (!target || target === path.resolve(root)) {
        return NextResponse.json({ error: "Path tidak valid." }, { status: 400 });
      }

      if (action === "create") {
        if (user && !hasPermission(user, "files.manager.create")) {
          return NextResponse.json({ error: "Izin files.manager.create diperlukan." }, { status: 403 });
        }
        if (fs.existsSync(target)) {
          return NextResponse.json({ error: "File sudah ada." }, { status: 409 });
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, String(body.content ?? ""), "utf8");
        if (user) {
          await pushUserTextFileToMysql(user.username, rel);
          await pushUserFileToU3(user.username, rel);
        }
        return NextResponse.json({ ok: true });
      }

      if (action === "save") {
        const isNew = !fs.existsSync(target);
        if (user && !hasPermission(user, "files.manager.update") && !(isNew && hasPermission(user, "files.manager.create"))) {
          return NextResponse.json({ error: "Izin files.manager.update diperlukan." }, { status: 403 });
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, String(body.content ?? ""), "utf8");
        if (user) {
          await pushUserTextFileToMysql(user.username, rel);
          await pushUserFileToU3(user.username, rel);
        }
        return NextResponse.json({ ok: true });
      }

      if (action === "mkdir") {
        if (user && !hasPermission(user, "files.manager.create")) {
          return NextResponse.json({ error: "Izin files.manager.create diperlukan." }, { status: 403 });
        }
        fs.mkdirSync(target, { recursive: true });
        return NextResponse.json({ ok: true });
      }

      if (action === "delete") {
        if (user && !hasPermission(user, "files.manager.delete")) {
          return NextResponse.json({ error: "Izin files.manager.delete diperlukan." }, { status: 403 });
        }
        if (!fs.existsSync(target)) {
          return NextResponse.json({ error: "Target tidak ditemukan." }, { status: 404 });
        }
        fs.rmSync(target, { recursive: true, force: true });
        if (user) {
          await deleteUserFileFromU3(user.username, rel);
        }
        return NextResponse.json({ ok: true });
      }

      return NextResponse.json({ error: "Aksi tidak dikenal." }, { status: 400 });
    },
    "files.manager.read",
  );
}
