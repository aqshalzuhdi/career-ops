"use client";

import { useCallback, useEffect, useState } from "react";
import { Folder, FileText, Download, Trash2, Save, ArrowUp } from "lucide-react";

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

  const loadDir = useCallback(async (dirPath: string) => {
    const res = await fetch(`/api/fm?action=list&path=${encodeURIComponent(dirPath)}`);
    if (res.ok) {
      const d = await res.json();
      setCwd(dirPath);
      setEntries(d.entries || []);
    }
  }, []);

  useEffect(() => {
    loadDir("");
  }, [loadDir]);

  async function openFile(filePath: string) {
    setStatus(null);
    const res = await fetch(`/api/fm?action=read&path=${encodeURIComponent(filePath)}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return setStatus(d.error || "Gagal membaca file.");
    setEditingPath(filePath);
    setContent(d.content || "");
  }

  async function saveFile() {
    if (!editingPath) return;
    const res = await fetch("/api/fm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save", path: editingPath, content }),
    });
    const d = await res.json().catch(() => ({}));
    setStatus(res.ok ? `Tersimpan: ${editingPath}` : d.error || "Gagal menyimpan.");
    loadDir(cwd);
  }

  async function deleteEntry(p: string) {
    if (!confirm(`Hapus ${p}?`)) return;
    const res = await fetch("/api/fm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", path: p }),
    });
    if (res.ok) {
      if (editingPath === p) setEditingPath(null);
      loadDir(cwd);
    }
  }

  const parentDir = cwd.includes("/") ? cwd.slice(0, cwd.lastIndexOf("/")) : "";

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Workspace Files</h1>
          <p className="text-sm text-muted">File terisolasi di workspace Anda (/{cwd || "root"}).</p>
        </div>
        {cwd && (
          <button
            type="button"
            onClick={() => loadDir(parentDir)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-sm hover:bg-surface-hover"
          >
            <ArrowUp className="size-4" /> Naik
          </button>
        )}
      </div>

      {status && (
        <div className="rounded-md border border-brand/40 bg-brand-soft px-3 py-2 text-xs text-brand-text">
          {status}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-md border border-border bg-surface p-3">
          <div className="space-y-1">
            {entries.map((ent) => (
              <div key={ent.path} className="flex items-center justify-between rounded px-2 py-1.5 text-sm hover:bg-surface-hover">
                <button
                  type="button"
                  onClick={() => (ent.type === "dir" ? loadDir(ent.path) : openFile(ent.path))}
                  className="flex flex-1 items-center gap-2 truncate text-left"
                >
                  {ent.type === "dir" ? <Folder className="size-4 text-brand" /> : <FileText className="size-4 text-muted" />}
                  <span className="truncate">{ent.name}</span>
                </button>
                <div className="flex items-center gap-1">
                  {ent.type === "file" && (
                    <a
                      href={`/api/fm?action=download&path=${encodeURIComponent(ent.path)}`}
                      className="p-1 text-muted hover:text-foreground"
                      title="Unduh"
                    >
                      <Download className="size-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => deleteEntry(ent.path)}
                    className="p-1 text-muted hover:text-red-400"
                    title="Hapus"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </div>
            ))}
            {entries.length === 0 && <p className="p-2 text-xs text-muted">Folder kosong.</p>}
          </div>
        </div>

        <div className="rounded-md border border-border bg-surface p-4 md:col-span-2">
          {editingPath ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-muted">{editingPath}</span>
                <button
                  type="button"
                  onClick={saveFile}
                  className="inline-flex items-center gap-1.5 rounded-md bg-brand px-3 py-1.5 text-xs font-medium text-brand-foreground"
                >
                  <Save className="size-3.5" /> Simpan
                </button>
              </div>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={22}
                className="w-full rounded-md border border-border bg-bg p-3 font-mono text-xs text-foreground focus:border-brand focus:outline-none"
              />
            </div>
          ) : (
            <p className="text-sm text-muted">Pilih file di sebelah kiri untuk melihat atau mengedit.</p>
          )}
        </div>
      </div>
    </div>
  );
}
