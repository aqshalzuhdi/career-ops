"use client";

export default function ApplyError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
      <p className="text-sm text-destructive">Could not load this apply checklist.</p>
      <p className="mt-2 text-sm text-muted">The report or related files could not be read.</p>
      {error.digest && <p className="mt-3 font-mono text-xs text-muted">Error digest {error.digest}</p>}
      <button
        type="button"
        className="mt-4 rounded-md border border-border px-3 py-1.5 text-sm"
        onClick={() => retry()}
      >
        Try again
      </button>
    </div>
  );
}
