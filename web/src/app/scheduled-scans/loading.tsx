import { pageFrameWidthClass } from "@/components/page-frame";
import { Skeleton } from "@/components/ui/skeleton";

export default function ScheduledScansLoading() {
  return (
    <div className={`mx-auto px-5 py-8 md:px-8 ${pageFrameWidthClass.wide}`} aria-label="Loading scheduled scans">
      <Skeleton className="h-9 w-60" />
      <Skeleton className="mt-3 h-4 w-full max-w-lg" />
      <div className="mt-6 grid gap-3.5 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full" style={{ animationDelay: `${i * 80}ms` }} />
        ))}
      </div>
      <div className="mt-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-32 w-full" style={{ animationDelay: `${i * 90}ms` }} />
        ))}
      </div>
    </div>
  );
}
