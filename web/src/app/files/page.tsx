"use client";

import { useCallback, useEffect, useState } from "react";
import { Folder, FileText, Download, Trash2, Save, ArrowUp } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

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
    <div className="mx-auto flex max-w-6xl flex-col gap-4 p-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold text-foreground">Workspace Files</h1>
          <p className="text-sm text-muted-foreground">File terisolasi di workspace Anda (/{cwd || "root"}).</p>
        </div>
        {cwd && (
          <Button type="button" variant="outline" size="sm" onClick={() => loadDir(parentDir)}>
            <ArrowUp data-icon="inline-start" />
            Naik
          </Button>
        )}
      </div>

      {status && (
        <Alert>
          <AlertDescription>{status}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-3">
          <CardContent className="flex flex-col gap-1 pt-0">
            {entries.map((ent) => (
              <div key={ent.path} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm hover:bg-surface-hover">
                <button
                  type="button"
                  onClick={() => (ent.type === "dir" ? loadDir(ent.path) : openFile(ent.path))}
                  className="flex flex-1 items-center gap-2 truncate text-left"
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
                  <button
                    type="button"
                    onClick={() => deleteEntry(ent.path)}
                    className="rounded-sm p-1 text-muted-foreground hover:text-destructive"
                    title="Hapus"
                    aria-label={`Hapus ${ent.name}`}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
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
          </CardContent>
        </Card>

        <Card className="p-4 md:col-span-2">
          {editingPath ? (
            <div className="flex flex-col gap-3">
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle className="truncate font-mono text-xs font-normal text-muted-foreground">
                  {editingPath}
                </CardTitle>
                <Button type="button" size="sm" onClick={saveFile}>
                  <Save data-icon="inline-start" />
                  Simpan
                </Button>
              </CardHeader>
              <CardContent className="pt-0">
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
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
