"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Upload } from "@/components/icons";
import { useJobs } from "@/components/jobs/job-store";
import { alertInfo } from "@/lib/swal";
import { pasteCaptureRequest, pasteJobLabels, readPasteResult } from "@/lib/paste-job.mjs";
import { MIN_JD_CHARS } from "@/lib/jd-source.mjs";
import { JD_UPLOAD_ACCEPT, jdUploadError, requestJdExtract, shortFileName, uploadedTextStatus } from "@/lib/jd-upload.mjs";

export function PasteJobForm({ evaluationSections }: { evaluationSections: string[] }) {
  const router = useRouter();
  const { startJob } = useJobs();
  const [text, setText] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);

  const [status, setStatus] = useState<{ text: string; error: boolean; link: boolean; field?: "text" | "file" } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const helpId = `${id}-help`;
  const statusId = `${id}-status`;

  async function readFile(file: File) {
    if (busy || reading) return;

    const refuse = (message: string) => {
      setStatus({ text: message, error: true, link: false, field: "file" });
      chooseRef.current?.focus();
    };
    const refused = jdUploadError(file);
    if (refused) return refuse(refused);
    setReading(true);
    setStatus({ text: `Reading ${shortFileName(file.name)}…`, error: false, link: false });
    try {

      const result = await requestJdExtract(file);
      if (!result.ok) return refuse(result.message);
      const read = uploadedTextStatus({ name: file.name, text: result.text, replaced: text.trim() !== "" });
      setText(result.text);
      setStatus({ text: read.message, error: read.error, link: false, field: "text" });

      requestAnimationFrame(() => {
        textRef.current?.focus();
        textRef.current?.setSelectionRange(0, 0);
        textRef.current?.scrollTo({ top: 0 });
      });
    } catch {
      refuse("Could not reach career-ops to read that file.");
    } finally {
      setReading(false);
    }
  }

  async function submit(evaluate: boolean) {
    if (busy || reading) return;
    const request = pasteCaptureRequest({ text, company, role, evaluate });
    if (!request.ok) {
      setStatus({ text: request.error, error: true, link: false, field: "text" });
      textRef.current?.focus();
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/pipeline/capture", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request.body),
      });
      const result = readPasteResult(await res.json().catch(() => null), { evaluate });
      if (!result.ok) {
        setStatus({ text: result.message, error: true, link: false });
        return;
      }
      if (evaluate) {
        const labels = pasteJobLabels({ company, role, reference: result.reference });
        const jobId = startJob({ ...labels, kind: "evaluate", input: result.reference, page: "/", evaluationSections });
        if (jobId) {
          void alertInfo(
            "Evaluasi Masuk Antrean",
            "Permintaan evaluasi berhasil masuk ke worker queue. Klik tombol di bawah untuk memantau prosesnya.",
            "Lihat Detail Worker",
          ).then(() => {
            router.push(`/jobs/${jobId}`);
          });
        }
      }
      setText("");
      setCompany("");
      setRole("");
      setStatus({ text: result.message, error: false, link: !evaluate });
    } catch {
      setStatus({ text: "Could not reach career-ops to save the job description.", error: true, link: false });
    } finally {
      setBusy(false);
    }
  }

  const invalid = status?.error === true;
  const textInvalid = invalid && status?.field === "text";
  const locked = busy || reading;
  const field = "w-full rounded-md border border-border bg-surface px-3 py-1.5 outline-none focus:border-brand/50 placeholder:text-faint";

  return (
    <div className="max-w-xl space-y-2">
      <label className="block">
        <span className="text-xs font-medium text-foreground">Job description</span>
        <textarea
          ref={textRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (status) setStatus(null);
          }}
          rows={8}
          placeholder="Paste the whole posting: title, responsibilities, requirements, location, salary if listed. Or choose a file below."
          aria-describedby={`${helpId}${status ? ` ${statusId}` : ""}`}
          aria-invalid={textInvalid || undefined}

          readOnly={locked}
          className={`mt-1 ${field} text-xs`}
        />
      </label>
      <p id={helpId} className="text-xs text-faint">
        At least {MIN_JD_CHARS} characters, or the text of a PDF, Word (.docx), Markdown or text file, up to 10 MB. Saved to jds/ so an evaluation reads it instead of opening a browser.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium text-foreground">Company <span className="font-normal text-faint">(optional)</span></span>
          <input value={company} onChange={(e) => setCompany(e.target.value)} readOnly={locked} maxLength={80} autoComplete="off" className={`mt-1 ${field} text-sm`} />
        </label>
        <label className="block">
          <span className="text-xs font-medium text-foreground">Role <span className="font-normal text-faint">(optional)</span></span>
          <input value={role} onChange={(e) => setRole(e.target.value)} readOnly={locked} maxLength={80} autoComplete="off" className={`mt-1 ${field} text-sm`} />
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        
        <button
          ref={chooseRef}
          type="button"
          onClick={() => {
            if (!locked) fileRef.current?.click();
          }}
          aria-disabled={locked || undefined}
          aria-describedby={`${helpId}${status?.field === "file" ? ` ${statusId}` : ""}`}
          className="mr-auto inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand-text aria-disabled:opacity-60"
        >
          {reading ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Upload className="size-3.5" aria-hidden />}
          Choose file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={JD_UPLOAD_ACCEPT}
          hidden
          tabIndex={-1}
          aria-label="Job description file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) readFile(file);
          }}
        />
        <button
          type="button"
          onClick={() => submit(false)}

          aria-disabled={locked || undefined}
          title="Saves the job description to your Inbox. No evaluation, no tokens. Evaluate it later from the Pipeline."
          className="inline-flex items-center gap-1 rounded-md border border-border px-3 py-1.5 text-sm font-medium text-foreground transition-colors hover:border-brand/40 hover:text-brand-text aria-disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
          Add to pipeline
        </button>
        <button
          type="button"
          onClick={() => submit(true)}
          aria-disabled={locked || undefined}
          className="rounded-md bg-brand px-4 py-1.5 text-sm font-medium text-brand-foreground transition-colors hover:bg-brand-200 aria-disabled:opacity-60"
        >
          Evaluate
        </button>
      </div>
      <p id={statusId} className={`text-xs ${invalid ? "text-destructive" : "text-faint"}`} role="status">
        {status?.text}
        {status?.link && (
          <>
            {" "}
            <a href="/pipeline" className="text-brand-text hover:underline">Open the pipeline</a>
          </>
        )}
      </p>
    </div>
  );
}
