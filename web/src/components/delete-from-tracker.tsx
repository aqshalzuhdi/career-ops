"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2, Loader2 } from "@/components/icons";
import { useT } from "@/components/i18n-provider";

export function DeleteFromTracker({ n }: { n: string }) {
  const router = useRouter();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [orphan, setOrphan] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function openConfirm() {
    setOpen(true);
    setErr("");
    setOrphan(null);
    try {
      const r = await fetch("/api/tracker/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ n, dryRun: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error || t("This row can’t be removed."));
        return;
      }
      setOrphan(d.orphanReport ?? null);
    } catch {
      setErr(t("Couldn’t reach the tracker."));
    }
  }

  async function confirmDelete() {
    setBusy(true);
    setErr("");
    try {
      const r = await fetch("/api/tracker/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ n }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setErr(d.error || t("Delete failed."));
        setBusy(false);
        return;
      }

      router.push("/pipeline");
      router.refresh();
    } catch {
      setErr(t("Delete failed."));
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button
        onClick={openConfirm}
        className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs text-muted max-sm:min-h-[44px] transition-colors hover:border-destructive-border hover:text-destructive"
      >
        <Trash2 className="size-3.5" /> {t("Remove from tracker")}
      </button>
    );
  }

  return (
    <div className="rounded-md border border-destructive-border bg-destructive/[0.06] p-3 text-xs">
      <p className="font-medium text-foreground">{t("Permanently remove application #{n} from your tracker?", { n })}</p>
      <p className="mt-1 text-muted">
        {t("This can’t be undone.")}{orphan ? ` ${t("Its report file ({file}) is left on disk.", { file: orphan })}` : ""}
      </p>
      {err && <p className="mt-1.5 text-destructive">{err}</p>}
      <div className="mt-2.5 flex gap-2">
        <button
          disabled={busy}
          onClick={confirmDelete}
          className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-2.5 py-1 font-medium max-sm:min-h-[44px] text-white transition-colors hover:bg-destructive disabled:opacity-50"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} {t("Delete")}
        </button>
        <button
          disabled={busy}
          onClick={() => setOpen(false)}
          className="rounded-md border border-border px-2.5 py-1 text-muted max-sm:min-h-[44px] transition-colors hover:text-foreground disabled:opacity-50"
        >
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}
