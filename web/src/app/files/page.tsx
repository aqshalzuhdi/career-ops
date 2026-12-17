"use client";

import { alertError, confirmAction, toastSuccess } from "@/lib/swal";
import { useCallback, useEffect, useRef, useState } from "react";
import { Folder, FileText, Download, Trash2, Save, ArrowUp, FilePlus, FolderPlus, Upload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";

type FileEntry = {
  name: string;
  path: string;
  type: "dir" | "file";
  size: number;
  mtime: string;
};

export default function FilesPage() {
  const [cwd, setCwd] = useState("");
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    if (!status) return;
    if (/gagal|error|ditolak|tidak/i.test(status)) alertError("Terjadi Kesalahan", status);
    else toastSuccess(status);
    setStatus(null);
  }, [status]);
  const [permissions, setPermissions] = useState<string[] | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingFile, setLoadingFile] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<"file" | "folder" | null>(null);
  const [newName, setNewName] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.user) {
          setPermissions(Array.isArray(d.user.permissions) ? d.user.permissions : []);
        } else {
          setPermissions(null);
        }
      })
      .catch(() => {
        setPermissions(null);
      });
  }, []);

  const hasPerm = (p: string) => permissions === null || permissions.includes(p);
  const canCreate = hasPerm("files.manager.create");
  const canEdit = hasPerm("files.manager.update");
  const canDelete = hasPerm("files.manager.delete");

  const loadDir = useCallback(async (dirPath: string) => {
    setLoadingList(true);
    try {
      const res = await fetch(`/api/fm?action=list&path=${encodeURIComponent(dirPath)}`);
      if (res.ok) {
        const d = await res.json();
        setCwd(dirPath);
        setEntries(d.entries || []);
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    loadDir("");
  }, [loadDir]);

  async function openFile(filePath: string) {
    setStatus(null);
    setLoadingFile(true);
    try {
      const res = await fetch(`/api/fm?action=read&path=${encodeURIComponent(filePath)}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) return setStatus(d.error || "Gagal membaca file.");
      setEditingPath(filePath);
      setContent(d.content || "");
    } finally {
      setLoadingFile(false);
    }
  }

  async function saveFile() {
    if (!editingPath || saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch("/api/fm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", path: editingPath, content }),
      });
      const d = await res.json().catch(() => ({}));
      setStatus(res.ok ? `Tersimpan: ${editingPath}` : d.error || "Gagal menyimpan.");
      await loadDir(cwd);
    } finally {
      setSaving(false);
    }
  }

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    const clean = newName.trim().replace(/^\/+/, "");
    if (!clean || !createMode || creating) return;
    const targetPath = cwd ? `${cwd}/${clean}` : clean;
    setCreating(true);
    setStatus(null);
    try {
      const action = createMode === "folder" ? "mkdir" : "create";
      const res = await fetch("/api/fm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, path: targetPath, content: "" }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(d.error || "Gagal membuat item.");
        return;
      }
      setStatus(`${createMode === "folder" ? "Folder" : "File"} dibuat: ${targetPath}`);
      setCreateMode(null);
      setNewName("");
      await loadDir(cwd);
      if (createMode === "file") {
        await openFile(targetPath);
      }
    } finally {
      setCreating(false);
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || uploading) return;
    setUploading(true);
    setStatus(null);
    try {
      const form = new FormData();
      form.append("file", file);
      if (cwd) form.append("dir", cwd);
      const res = await fetch("/api/fm", { method: "POST", body: form });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(d.error || "Gagal mengunggah file.");
        return;
      }
      setStatus(`File diunggah: ${d.path || file.name}`);
      await loadDir(cwd);
    } finally {
      setUploading(false);
    }
  }

  async function deleteEntry(p: string) {
    if (deletingPath || !(await confirmAction({ title: "Hapus File?", text: `Hapus ${p}?`, confirmText: "Ya, Hapus", danger: true }))) return;
    setDeletingPath(p);
    setStatus(null);
    try {
      const res = await fetch("/api/fm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", path: p }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(d.error || "Gagal menghapus.");
        return;
      }
      if (editingPath === p) setEditingPath(null);
      setStatus(`Dihapus: ${p}`);
      await loadDir(cwd);
    } finally {
      setDeletingPath(null);
    }
  }

  const parentDir = cwd.includes("/") ? cwd.slice(0, cwd.lastIndexOf("/")) : "";

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-foreground">Workspace Files</h1>
          <p className="text-sm text-muted-foreground">File terisolasi di workspace Anda (/{cwd || "root"}).</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleUpload}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {uploading ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Upload data-icon="inline-start" />}
                {uploading ? "Mengunggah..." : "Upload File"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={creating}
                onClick={() => {
                  setCreateMode(createMode === "file" ? null : "file");
                  setNewName("");
                }}
              >
                <FilePlus data-icon="inline-start" />
                File Baru
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={creating}
                onClick={() => {
                  setCreateMode(createMode === "folder" ? null : "folder");
                  setNewName("");
                }}
              >
                <FolderPlus data-icon="inline-start" />
                Folder Baru
              </Button>
            </>
          )}
          {cwd && (
            <Button type="button" variant="outline" size="sm" disabled={loadingList} onClick={() => loadDir(parentDir)}>
              {loadingList ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <ArrowUp data-icon="inline-start" />}
              Naik
            </Button>
          )}
        </div>
      </div>

      {createMode && (
        <form onSubmit={submitCreate} className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card p-3">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={createMode === "folder" ? "Nama folder (mis. notes)" : "Nama file (mis. catatan.md)"}
            className="max-w-xs text-sm"
            autoFocus
            disabled={creating}
          />
          <Button type="submit" size="sm" disabled={creating || !newName.trim()}>
            {creating && <Loader2 className="size-3.5 animate-spin" data-icon="inline-start" />}
            {creating ? "Membuat..." : createMode === "folder" ? "Buat Folder" : "Buat File"}
          </Button>
          <Button type="button" variant="ghost" size="sm" disabled={creating} onClick={() => setCreateMode(null)}>
            Batal
          </Button>
        </form>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-3">
          <CardContent className="flex flex-col gap-1 pt-0">
            {loadingList ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Memuat daftar file...
              </div>
            ) : (
              <>
                {entries.map((ent) => {
                  const isDeleting = deletingPath === ent.path;
                  return (
                    <div key={ent.path} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-surface-hover">
                      <button
                        type="button"
                        disabled={loadingFile || isDeleting}
                        onClick={() => (ent.type === "dir" ? loadDir(ent.path) : openFile(ent.path))}
                        className="flex flex-1 items-center gap-2 truncate text-left disabled:opacity-60"
                      >
                        {ent.type === "dir" ? (
                          <Folder className="size-4 shrink-0 text-brand-text" aria-hidden="true" />
                        ) : (
                          <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        )}
                        <span className="truncate">{ent.name}</span>
                      </button>
                      <div className="flex items-center gap-1">
                        {ent.type === "file" && (
                          <a
                            href={`/api/fm?action=download&path=${encodeURIComponent(ent.path)}`}
                            className="rounded-sm p-1 text-muted-foreground hover:text-foreground"
                            title="Unduh"
                            aria-label={`Unduh ${ent.name}`}
                          >
                            <Download className="size-3.5" aria-hidden="true" />
                          </a>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => deleteEntry(ent.path)}
                            className="rounded-sm p-1 text-muted-foreground hover:text-destructive disabled:opacity-60"
                            title="Hapus"
                            aria-label={`Hapus ${ent.name}`}
                          >
                            {isDeleting ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Trash2 className="size-3.5" aria-hidden="true" />}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {entries.length === 0 && (
                  <Empty className="border-0 p-6">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <Folder />
                      </EmptyMedia>
                      <EmptyTitle>Folder kosong</EmptyTitle>
                      <EmptyDescription>Belum ada file di direktori ini.</EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card className="p-4 md:col-span-2">
          {loadingFile ? (
            <div className="flex h-full min-h-[260px] items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Membuka file...
            </div>
          ) : editingPath ? (
            <div className="flex flex-col gap-3">
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="truncate font-mono text-xs font-normal text-muted-foreground">
                  {editingPath}
                </CardTitle>
                {canEdit && (
                  <Button type="button" size="sm" onClick={saveFile} disabled={saving}>
                    {saving ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Save data-icon="inline-start" />}
                    {saving ? "Menyimpan..." : "Simpan"}
                  </Button>
                )}
              </CardHeader>
              <CardContent className="pt-0">
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  readOnly={!canEdit || saving}
                  rows={22}
                  aria-label="Editor konten file"
                  className="w-full rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                />
              </CardContent>
            </div>
          ) : (
            <Empty className="h-full min-h-[260px] border-0">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FileText />
                </EmptyMedia>
                <EmptyTitle>Belum ada file dipilih</EmptyTitle>
                <EmptyDescription>Pilih file di sebelah kiri untuk melihat atau mengedit isinya.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
