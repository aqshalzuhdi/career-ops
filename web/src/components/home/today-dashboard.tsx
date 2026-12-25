"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  CircleHelp,
  ArrowRight,
  Undo2,
  X,
  Target,
  Search,
  ChevronLeft,
  ChevronRight,
  Clock,
  Send,
  Briefcase,
  AlertTriangle,
  CalendarClock,
  Plus,
} from "@/components/icons";
import type { AwaitingAge, Application, InboxJob } from "@/lib/career-ops";
import type { DiscoveredOffer } from "@/lib/explore";
import { DiscoveryCard } from "@/components/explore/discovery-card";
import { FollowUpCard, type FollowUp } from "@/components/home/follow-up-card";
import { DecisionCard } from "@/components/home/decision-card";
import type { CardReason } from "@/lib/machine-summary.mjs";
import { QuickEvaluate } from "@/components/quick-evaluate";
import { LinkedInPaste } from "@/components/linkedin-paste";
import { FollowupsDueSectionSkeleton } from "@/components/page-loading-skeletons";
import { scoreNum } from "@/lib/format";
import { undoStatus } from "@/lib/pipeline-status.mjs";
import { pickAwaitingDecision, groupAwaiting, pickApplyNext, includeApplyTarget } from "@/lib/home/awaiting.mjs";
import { orderTodayQueue } from "@/lib/home/today-queue.mjs";
import { selectDueFollowups } from "@/lib/core/followup-view.mjs";
import { companyPresentation } from "@/lib/company-presentation.mjs";
import { ApplyNext } from "@/components/apply-next";
import { resolveHeroState, mayClaimAllClear, showsQueue, missingSourceLabel, displayCounts } from "@/lib/home/hero-state.mjs";
import { homeFollowupRemainder } from "@/lib/home/followups-shown.mjs";
import { useT } from "@/components/i18n-provider";
import { rich } from "@/lib/i18n/rich";
import { intlLocale } from "@/lib/i18n";

const SECTION_PAGE_SIZE = 6;
const UPCOMING_PAGE_SIZE = 5;
const AWAITING_MAX_FETCH = 50;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

type FollowupFilter = "all" | "overdue" | "urgent";
type AwaitingFilter = "all" | "open" | "closing" | "closed";
type FreshFilter = "all" | "new" | "in_pipeline";

function parseIsoDayMs(day: string): number | null {
  if (!ISO_DAY_RE.test(day)) return null;
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function isoDayDiff(fromDay: string, toDay: string): number | null {
  const a = parseIsoDayMs(fromDay);
  const b = parseIsoDayMs(toDay);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 86_400_000);
}

function isClosingSoon(app: Application, age: AwaitingAge | undefined, today: string): boolean {
  if (age?.open.state === "closed") return false;
  if (!app.closesAt) return false;
  const diff = isoDayDiff(today, app.closesAt);
  return diff !== null && diff >= 0 && diff <= 7;
}

function isAppliedWithinDays(app: Application, today: string, days: number): boolean {
  const status = (app.status ?? "").toLowerCase();
  if (!/applied|screen|interview|offer/.test(status)) return false;
  const day = app.appliedDate || app.date || "";
  const diff = isoDayDiff(day, today);
  return diff !== null && diff >= 0 && diff <= days;
}

function isActiveApplication(app: Application): boolean {
  const status = (app.status ?? "").toLowerCase().trim();
  if (!status) return false;
  if (/reject|discard|skip|closed|withdraw|ghost|declin/.test(status)) return false;
  return true;
}

function clampPage(page: number, totalItems: number, pageSize: number): number {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  return Math.min(Math.max(1, page), totalPages);
}

function paginate<T>(items: T[], page: number, pageSize: number): { items: T[]; page: number; totalPages: number } {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = clampPage(page, items.length, pageSize);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    page: safePage,
    totalPages,
  };
}

export function TodayDashboard({
  applications,
  reasons,
  legitimacy,
  inbox,
  applyFacts = {},
  ages = {},
  applyDay,
}: {
  applications: Application[];
  reasons: Record<string, CardReason>;
  legitimacy: Record<string, string>;
  inbox: Pick<InboxJob, "url" | "done">[];
  inBetween: boolean;
  applyFacts?: Record<string, { pdfOnDisk: boolean; postingUrl: string }>;
  ages?: Record<string, AwaitingAge>;
  applyDay: string;
}) {
  const [followups, setFollowups] = useState<FollowUp[]>([]);
  const [overdue, setOverdue] = useState(0);
  const [followupsLoading, setFollowupsLoading] = useState(true);
  const [followupsError, setFollowupsError] = useState(false);
  const [followupsEnabled, setFollowupsEnabled] = useState(true);
  const [upcoming, setUpcoming] = useState<FollowUp[]>([]);
  const [fresh, setFresh] = useState<DiscoveredOffer[]>([]);
  const [freshCount, setFreshCount] = useState(0);
  const [freshLoading, setFreshLoading] = useState(true);
  const [freshError, setFreshError] = useState(false);
  const [decisionUndo, setDecisionUndo] = useState<{ n: string; label: string; busy?: boolean; error?: string } | null>(null);

  const [followupQuery, setFollowupQuery] = useState("");
  const [followupFilter, setFollowupFilter] = useState<FollowupFilter>("all");
  const [followupPage, setFollowupPage] = useState(1);

  const [awaitingQuery, setAwaitingQuery] = useState("");
  const [awaitingFilter, setAwaitingFilter] = useState<AwaitingFilter>("all");
  const [awaitingPage, setAwaitingPage] = useState(1);

  const [freshQuery, setFreshQuery] = useState("");
  const [freshFilter, setFreshFilter] = useState<FreshFilter>("all");
  const [freshPage, setFreshPage] = useState(1);

  const [upcomingPage, setUpcomingPage] = useState(1);

  const requestGeneration = useRef(0);
  const router = useRouter();
  const t = useT();
  const dateLabel = useMemo(
    () => new Date().toLocaleDateString(intlLocale(t.locale), { weekday: "long", month: "short", day: "numeric" }),
    [t.locale],
  );

  const refetch = useCallback(() => {
    const generation = ++requestGeneration.current;
    const isLatest = () => generation === requestGeneration.current;
    setFollowupsLoading(true);
    setFollowupsError(false);
    fetch("/api/followups")
      .then((r) => {
        if (!r.ok) throw new Error("Follow-ups request failed");
        return r.json();
      })
      .then((d) => {
        if (!isLatest()) return;
        if (d.available === false) throw new Error("Follow-ups unavailable");
        setFollowups(Array.isArray(d.entries) ? d.entries : []);
        setOverdue((d.metadata?.overdue ?? 0) + (d.metadata?.urgent ?? 0));
        setFollowupsEnabled(d.followupsEnabled !== false);
        setUpcoming(Array.isArray(d.upcoming) ? d.upcoming : []);
      })
      .catch(() => { if (isLatest()) setFollowupsError(true); })
      .finally(() => { if (isLatest()) setFollowupsLoading(false); });
    setFreshLoading(true);
    setFreshError(false);
    fetch("/api/whats-new")
      .then((r) => {
        if (!r.ok) throw new Error("Fresh matches request failed");
        return r.json();
      })
      .then((d) => {
        if (!isLatest()) return;
        const offers = Array.isArray(d.offers) ? d.offers : [];
        const count = Number(d.count);
        setFresh(offers);
        setFreshCount(Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : offers.length);
      })
      .catch(() => { if (isLatest()) setFreshError(true); })
      .finally(() => { if (isLatest()) setFreshLoading(false); });
  }, []);

  useEffect(() => {
    refetch();
    const onDone = () => {
      router.refresh();
      refetch();
    };
    window.addEventListener("co-job-done", onDone);
    return () => {
      window.removeEventListener("co-job-done", onDone);
      requestGeneration.current += 1;
    };
  }, [refetch, router]);

  useEffect(() => {
    if (!decisionUndo || decisionUndo.busy || decisionUndo.error) return;
    const timer = setTimeout(() => setDecisionUndo((current) => (current === decisionUndo ? null : current)), 5000);
    return () => clearTimeout(timer);
  }, [decisionUndo]);

  const undoDecision = async (notice: { n: string; label: string }) => {
    setDecisionUndo({ ...notice, busy: true });
    try {
      await undoStatus(notice.n);
      setDecisionUndo(null);
      router.refresh();
    } catch (cause) {
      setDecisionUndo({ ...notice, error: cause instanceof Error ? cause.message : t("Could not undo. Please try again.") });
    }
  };

  const ranked = useMemo(
    () => pickAwaitingDecision(applications, scoreNum, AWAITING_MAX_FETCH, (row) => ages[row.n]?.open.state === "closed"),
    [applications, ages],
  );
  const applyTarget = useMemo(
    () => pickApplyNext(
      applications,
      scoreNum,
      (row) => (ages[row.n]?.open.state === "closed" ? "" : reasons[row.n]?.decision ?? ""),
      (row) => legitimacy[row.n],
      applyDay,
    ),
    [applications, reasons, legitimacy, applyDay, ages],
  );
  const awaiting = useMemo(() => includeApplyTarget(ranked, applyTarget), [ranked, applyTarget]);

  const appliedThisWeekCount = useMemo(
    () => applications.filter((app) => isAppliedWithinDays(app, applyDay, 7)).length,
    [applications, applyDay],
  );
  const activePipelineCount = useMemo(
    () => applications.filter((app) => isActiveApplication(app)).length,
    [applications],
  );
  const closingSoonApps = useMemo(
    () => applications.filter((app) => isClosingSoon(app, ages[app.n], applyDay)),
    [applications, ages, applyDay],
  );
  const closingSoonCount = closingSoonApps.length;

  const newThisWeek = freshCount;
  const dataLoading = followupsLoading || freshLoading;
  const dataError = followupsError || freshError;

  const heroState = resolveHeroState({
    followupsLoading,
    freshLoading,
    followupsError,
    freshError,
    overdue,
    newThisWeek,
    awaitingCount: awaiting.length,
  });
  const allClear = mayClaimAllClear(heroState);
  const missingSources = missingSourceLabel({ followupsError, freshError });
  const localizedMissingSources =
    missingSources === "follow-ups"
      ? t("follow-ups")
      : missingSources === "fresh matches"
        ? t("fresh matches")
        : missingSources === "follow-ups and fresh matches"
          ? t("follow-ups and fresh matches")
          : missingSources;

  const shown = displayCounts({ followupsError, freshError, overdue, newThisWeek });
  const followupRest = homeFollowupRemainder(followups.length, overdue);
  const inboxUrls = useMemo(() => new Set(inbox.map((j) => j.url)), [inbox]);
  const dueFollowups = useMemo(
    () => selectDueFollowups(followups, Math.max(followups.length, 1)),
    [followups],
  );
  const queueLead = orderTodayQueue([
    { kind: "follow-up", due: true, count: shown.overdue },
    { kind: "match", due: false, count: shown.newThisWeek },
  ]).filter((item) => item.count > 0);

  const filteredFollowups = useMemo(() => {
    const q = followupQuery.trim().toLowerCase();
    return dueFollowups.filter((item) => {
      if (followupFilter === "overdue" && item.urgency !== "overdue") return false;
      if (followupFilter === "urgent" && item.urgency !== "urgent") return false;
      if (!q) return true;
      return `${item.company} ${item.role ?? ""} ${item.notes ?? ""}`.toLowerCase().includes(q);
    });
  }, [dueFollowups, followupFilter, followupQuery]);
  const pagedFollowups = useMemo(
    () => paginate(filteredFollowups, followupPage, SECTION_PAGE_SIZE),
    [filteredFollowups, followupPage],
  );

  const filteredAwaiting = useMemo(() => {
    const q = awaitingQuery.trim().toLowerCase();
    return awaiting.filter((app) => {
      const state = ages[app.n]?.open.state;
      if (awaitingFilter === "open" && state === "closed") return false;
      if (awaitingFilter === "closing" && !isClosingSoon(app, ages[app.n], applyDay)) return false;
      if (awaitingFilter === "closed" && state !== "closed") return false;
      if (!q) return true;
      return `${app.company} ${app.role} ${app.location ?? ""}`.toLowerCase().includes(q);
    });
  }, [awaiting, ages, awaitingFilter, awaitingQuery, applyDay]);
  const pagedAwaiting = useMemo(
    () => paginate(filteredAwaiting, awaitingPage, SECTION_PAGE_SIZE),
    [filteredAwaiting, awaitingPage],
  );
  const awaitingGroups = useMemo(
    () => groupAwaiting(pagedAwaiting.items, (a) => legitimacy[a.n], (a) => ages[a.n]?.open.state === "closed"),
    [pagedAwaiting.items, legitimacy, ages],
  );

  const filteredFresh = useMemo(() => {
    const q = freshQuery.trim().toLowerCase();
    return fresh.filter((offer) => {
      const inPipe = inboxUrls.has(offer.url);
      if (freshFilter === "new" && inPipe) return false;
      if (freshFilter === "in_pipeline" && !inPipe) return false;
      if (!q) return true;
      return `${offer.company} ${offer.title} ${offer.location ?? ""} ${offer.ats ?? ""}`.toLowerCase().includes(q);
    });
  }, [fresh, freshFilter, freshQuery, inboxUrls]);
  const pagedFresh = useMemo(
    () => paginate(filteredFresh, freshPage, SECTION_PAGE_SIZE),
    [filteredFresh, freshPage],
  );

  const pagedUpcoming = useMemo(
    () => paginate(upcoming, upcomingPage, UPCOMING_PAGE_SIZE),
    [upcoming, upcomingPage],
  );

  const jumpTo = (id: string, cb?: () => void) => {
    if (cb) cb();
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const overdueFollowupsCount = useMemo(
    () => dueFollowups.filter((item) => item.urgency === "overdue").length,
    [dueFollowups],
  );
  const urgentFollowupsCount = useMemo(
    () => dueFollowups.filter((item) => item.urgency === "urgent").length,
    [dueFollowups],
  );
  const awaitingClosingCount = useMemo(
    () => awaiting.filter((app) => isClosingSoon(app, ages[app.n], applyDay)).length,
    [awaiting, ages, applyDay],
  );
  const awaitingClosedCount = useMemo(
    () => awaiting.filter((app) => ages[app.n]?.open.state === "closed").length,
    [awaiting, ages],
  );
  const freshInPipelineCount = useMemo(
    () => fresh.filter((offer) => inboxUrls.has(offer.url)).length,
    [fresh, inboxUrls],
  );

  const spotlightItems = useMemo(() => {
    const items: Array<{ key: string; tone: "destructive" | "warning" | "info"; label: string; detail: string; action: string; onClick: () => void }> = [];
    if (!followupsLoading && !followupsError && overdue > 0) {
      items.push({
        key: "overdue",
        tone: "destructive",
        label: t("Follow-ups due"),
        detail: `${overdue} item siap ditindak`,
        action: t("Lihat"),
        onClick: () => jumpTo("section-followups"),
      });
    }
    if (closingSoonCount > 0) {
      items.push({
        key: "closing",
        tone: "warning",
        label: t("Closing soon"),
        detail: `${closingSoonCount} lowongan tutup <= 7 hari`,
        action: t("Cek"),
        onClick: () => jumpTo("section-awaiting", () => {
          setAwaitingFilter("closing");
          setAwaitingPage(1);
        }),
      });
    }
    if (!freshLoading && !freshError && freshCount > 0) {
      items.push({
        key: "fresh",
        tone: "info",
        label: t("Fresh matches"),
        detail: `${freshCount} peluang baru minggu ini`,
        action: t("Buka"),
        onClick: () => jumpTo("section-fresh"),
      });
    }
    return items;
  }, [followupsLoading, followupsError, overdue, closingSoonCount, freshLoading, freshError, freshCount, t]);

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 max-sm:pb-24">
      <section className="rounded-md border border-border bg-surface px-5 py-6 sm:px-8 sm:py-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-border bg-surface-hover px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
                {t("today")}
              </span>
              <span className="font-mono text-xs tabular-nums text-faint">{dateLabel}</span>
              {heroState !== "loading" && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11px] font-medium ${
                    allClear
                      ? "border-success-border bg-success-soft text-success"
                      : heroState === "unavailable"
                        ? "border-destructive-border bg-destructive-soft text-destructive"
                        : "border-warning-border bg-warning-soft text-warning"
                  }`}
                >
                  {allClear ? t("All caught up") : heroState === "unavailable" ? t("Partial data") : t("Action needed")}
                </span>
              )}
            </div>

            <h1 className="mt-3 text-2xl font-bold tracking-tight text-landing sm:text-3xl">
              {heroState === "loading" ? (
                <>{t("Your career queue is loading.")}</>
              ) : heroState === "unavailable" ? (
                <>{t("Some updates are unavailable.")}</>
              ) : allClear ? (
                <>{t("You're all caught up.")}</>
              ) : showsQueue(heroState) ? (
                <>
                  {queueLead.map((item, index) => (
                    <span key={item.kind}>
                      {index > 0 && <span className="text-faint"> · </span>}
                      {item.kind === "follow-up" ? (
                        <>
                          {rich(t.n(item.count, "{count} follow-up due", "{count} follow-ups due"), {
                            count: <span className="text-brand-text tabular-nums">{item.count}</span>,
                          })}
                        </>
                      ) : (
                        <>
                          {rich(t.n(item.count, "{count} new match this week", "{count} new matches this week"), {
                            count: <span className="text-brand-text tabular-nums">{item.count}</span>,
                          })}
                        </>
                      )}
                    </span>
                  ))}
                  {queueLead.length === 0 && <>{t("Your queue is waiting.")}</>}
                </>
              ) : (
                <>{t("Your queue is waiting.")}</>
              )}
            </h1>

            <p className="mt-2.5 max-w-xl text-sm text-muted">
              {heroState === "unavailable"
                ? t("We couldn't load all of today's updates. Try again.")
                : heroState === "queue-partial"
                  ? t("{sources} could not be read, so this may be missing work. What loaded is below.", { sources: localizedMissingSources ?? "" })
                  : allClear
                    ? t("I'll keep scanning the market in the background and surface anything that fits.")
                    : followupsEnabled
                      ? t("Your action queue for today - discovery and follow-ups, in one place.")
                      : t("Your action queue for today, in one place.")}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 lg:shrink-0 lg:justify-end">
            <Link
              href="/workspace"
              className="inline-flex items-center gap-1.5 rounded-md bg-brand px-4 py-2 text-sm font-medium text-brand-foreground transition hover:bg-brand-200 max-sm:min-h-[42px]"
            >
              <Plus className="size-4" />
              {t("New application")}
            </Link>
            <Link
              href="/explore"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-hover max-sm:min-h-[42px]"
            >
              {t("Find new roles")}
              <ArrowRight className="size-3.5" />
            </Link>
            <Link
              href="/pipeline"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface-hover max-sm:min-h-[42px]"
            >
              {t("Open pipeline")}
            </Link>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <KpiCard
            icon={Bell}
            label={t("Follow-ups Due")}
            value={followupsLoading ? "..." : followupsError ? "-" : String(overdue)}
            sub={overdueFollowupsCount > 0 ? `${overdueFollowupsCount} overdue` : t("On track")}
            tone={!followupsLoading && !followupsError && overdue > 0 ? "destructive" : "neutral"}
            onClick={() => jumpTo("section-followups")}
          />
          <KpiCard
            icon={CircleHelp}
            label={t("Awaiting Decision")}
            value={String(awaiting.length)}
            sub={awaiting.length >= AWAITING_MAX_FETCH ? `${AWAITING_MAX_FETCH}+ queued` : t("Ready to triage")}
            tone={awaiting.length > 0 ? "warning" : "neutral"}
            onClick={() => jumpTo("section-awaiting", () => {
              setAwaitingFilter("all");
              setAwaitingPage(1);
            })}
          />
          <KpiCard
            icon={Clock}
            label={t("Closing Soon")}
            value={String(closingSoonCount)}
            sub={closingSoonCount > 0 ? "<= 7 hari lagi" : t("None urgent")}
            tone={closingSoonCount > 0 ? "destructive" : "neutral"}
            onClick={() => jumpTo("section-awaiting", () => {
              setAwaitingFilter(awaitingClosingCount > 0 ? "closing" : "all");
              setAwaitingPage(1);
            })}
          />
          <KpiCard
            icon={Send}
            label={t("Applied (7d)")}
            value={String(appliedThisWeekCount)}
            sub={t("Last 7 days")}
            tone={appliedThisWeekCount > 0 ? "success" : "neutral"}
            href="/pipeline"
          />
          <KpiCard
            icon={Target}
            label={t("Fresh Matches")}
            value={freshLoading ? "..." : freshError ? "-" : String(freshCount)}
            sub={t("Free scans")}
            tone={!freshLoading && !freshError && freshCount > 0 ? "info" : "neutral"}
            onClick={() => jumpTo("section-fresh")}
          />
          <KpiCard
            icon={Briefcase}
            label={t("Active Pipeline")}
            value={String(activePipelineCount)}
            sub={`${applications.length} total`}
            tone="neutral"
            href="/pipeline"
          />
        </div>

        <QuickEvaluate />
      </section>

      {spotlightItems.length > 0 && (
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {spotlightItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={item.onClick}
              className={`flex cursor-pointer items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-left transition ${
                item.tone === "destructive"
                  ? "border-destructive-border bg-destructive-soft text-destructive hover:opacity-90"
                  : item.tone === "warning"
                    ? "border-warning-border bg-warning-soft text-warning hover:opacity-90"
                    : "border-info-border bg-info-soft text-info hover:opacity-90"
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </div>
                <p className="mt-0.5 truncate text-xs opacity-90 tabular-nums">{item.detail}</p>
              </div>
              <span className="shrink-0 rounded-sm border border-current/25 px-2 py-0.5 text-[11px] font-medium">
                {item.action}
              </span>
            </button>
          ))}
        </div>
      )}

      {dataError && !dataLoading && (
        <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive-border bg-destructive-soft px-4 py-3 text-sm text-destructive">
          <p>{t("{sources} could not be loaded.", { sources: localizedMissingSources ?? "" })}</p>
          <button type="button" onClick={refetch} className="cursor-pointer font-medium underline underline-offset-2">{t("Retry updates")}</button>
        </div>
      )}

      {followupsLoading ? (
        <FollowupsDueSectionSkeleton />
      ) : followupsError ? null : dueFollowups.length > 0 ? (
        <Section
          id="section-followups"
          icon={Bell}
          title={t("Follow-ups due")}
          count={filteredFollowups.length}
          hint={t("Keep your applications alive - a nudge beats silence")}
        >
          <SectionToolbar
            query={followupQuery}
            onQueryChange={(v) => {
              setFollowupQuery(v);
              setFollowupPage(1);
            }}
            placeholder={t("Search company or role...")}
            filters={[
              { key: "all", label: t("All"), count: dueFollowups.length },
              { key: "overdue", label: t("Overdue"), count: overdueFollowupsCount },
              { key: "urgent", label: t("Urgent"), count: urgentFollowupsCount },
            ]}
            activeFilter={followupFilter}
            onFilterChange={(k) => {
              setFollowupFilter(k as FollowupFilter);
              setFollowupPage(1);
            }}
          />
          {pagedFollowups.items.length === 0 ? (
            <EmptyFilterState
              label={t("No follow-ups match your filter.")}
              onReset={() => {
                setFollowupQuery("");
                setFollowupFilter("all");
                setFollowupPage(1);
              }}
            />
          ) : (
            <div className="grid gap-2.5">
              {pagedFollowups.items.map((f) => (
                <FollowUpCard key={`${f.num}-${f.company}`} followup={f} onLogged={refetch} />
              ))}
            </div>
          )}
          <PaginationBar
            page={pagedFollowups.page}
            totalPages={pagedFollowups.totalPages}
            totalItems={filteredFollowups.length}
            pageSize={SECTION_PAGE_SIZE}
            onPageChange={setFollowupPage}
          />
          {followupRest.hidden > 0 && (
            <Link href="/followups" className="mt-2 inline-flex items-center text-xs font-medium text-muted transition hover:text-brand-text max-sm:min-h-[36px]">
              {t.n(followupRest.total, "See all {n} follow-up", "See all {n} follow-ups")}
            </Link>
          )}
        </Section>
      ) : null}

      {!followupsLoading && !followupsError && upcoming.length > 0 && (
        <Section
          id="section-upcoming"
          icon={CalendarClock}
          title={t("Upcoming")}
          count={upcoming.length}
          hint={t("Not due yet")}
        >
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
            {pagedUpcoming.items.map((item) => (
              <Link
                key={`${item.num ?? item.company}-${item.nextFollowupDate ?? ""}`}
                href={item.num != null ? `/pipeline/${item.num}` : "/followups"}
                className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface px-4 py-3 text-sm transition hover:bg-surface-hover"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{item.company}</p>
                  {item.role ? <p className="truncate text-xs text-muted">{item.role}</p> : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {typeof item.daysUntilNext === "number" && (
                    <span className="rounded-sm border border-info-border bg-info-soft px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-info">
                      {item.daysUntilNext <= 0 ? t("Today") : `${item.daysUntilNext}d`}
                    </span>
                  )}
                  {item.nextFollowupDate ? (
                    <span className="font-mono text-xs tabular-nums text-faint">{item.nextFollowupDate}</span>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
          <PaginationBar
            page={pagedUpcoming.page}
            totalPages={pagedUpcoming.totalPages}
            totalItems={upcoming.length}
            pageSize={UPCOMING_PAGE_SIZE}
            onPageChange={setUpcomingPage}
          />
        </Section>
      )}

      {awaiting.length > 0 && (
        <Section
          id="section-awaiting"
          icon={CircleHelp}
          title={t("Awaiting your decision")}
          count={filteredAwaiting.length}
          hint={t("Best score first, closed postings last")}
        >
          {applyTarget && (
            <ApplyNext
              n={applyTarget.n}
              company={companyPresentation(applyTarget).label}
              score={applyTarget.score}
              pdfOnDisk={applyFacts[applyTarget.n]?.pdfOnDisk ?? false}
              postingUrl={applyFacts[applyTarget.n]?.postingUrl ?? ""}
            />
          )}
          <SectionToolbar
            query={awaitingQuery}
            onQueryChange={(v) => {
              setAwaitingQuery(v);
              setAwaitingPage(1);
            }}
            placeholder={t("Search company, role, or location...")}
            filters={[
              { key: "all", label: t("All"), count: awaiting.length },
              { key: "open", label: t("Open"), count: awaiting.length - awaitingClosedCount },
              { key: "closing", label: t("Closing soon"), count: awaitingClosingCount },
              { key: "closed", label: t("Closed"), count: awaitingClosedCount },
            ]}
            activeFilter={awaitingFilter}
            onFilterChange={(k) => {
              setAwaitingFilter(k as AwaitingFilter);
              setAwaitingPage(1);
            }}
          />
          {pagedAwaiting.items.length === 0 ? (
            <EmptyFilterState
              label={t("No pending roles match your filter.")}
              onReset={() => {
                setAwaitingQuery("");
                setAwaitingFilter("all");
                setAwaitingPage(1);
              }}
            />
          ) : (
            awaitingGroups.map(([label, group]) => (
              <div key={label} className="mb-3">
                <h3 className="mb-2 text-xs font-medium text-faint">{label}</h3>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {group.map((a) => (
                    <DecisionCard
                      key={a.n}
                      app={a}
                      reason={reasons[a.n]}
                      age={ages[a.n]}
                      onDecided={(status) => {
                        const company = companyPresentation(a).label;
                        setDecisionUndo({ n: a.n, label: status === "Applied" ? t("Marked {company} applied", { company }) : t("Skipped {company}", { company }) });
                      }}
                    />
                  ))}
                </div>
              </div>
            ))
          )}
          <PaginationBar
            page={pagedAwaiting.page}
            totalPages={pagedAwaiting.totalPages}
            totalItems={filteredAwaiting.length}
            pageSize={SECTION_PAGE_SIZE}
            onPageChange={setAwaitingPage}
          />
        </Section>
      )}

      {!freshError && fresh.length > 0 && (
        <Section
          id="section-fresh"
          icon={Target}
          title={t("Fresh matches this week")}
          count={filteredFresh.length}
          hint={t("Found by your free scans · 0 tokens")}
        >
          <SectionToolbar
            query={freshQuery}
            onQueryChange={(v) => {
              setFreshQuery(v);
              setFreshPage(1);
            }}
            placeholder={t("Search company, title, or location...")}
            filters={[
              { key: "all", label: t("All"), count: fresh.length },
              { key: "new", label: t("New"), count: fresh.length - freshInPipelineCount },
              { key: "in_pipeline", label: t("In pipeline"), count: freshInPipelineCount },
            ]}
            activeFilter={freshFilter}
            onFilterChange={(k) => {
              setFreshFilter(k as FreshFilter);
              setFreshPage(1);
            }}
          />
          {pagedFresh.items.length === 0 ? (
            <EmptyFilterState
              label={t("No fresh matches fit your filter.")}
              onReset={() => {
                setFreshQuery("");
                setFreshFilter("all");
                setFreshPage(1);
              }}
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {pagedFresh.items.map((o) => (
                <DiscoveryCard key={o.url} offer={o} inPipeline={inboxUrls.has(o.url)} />
              ))}
            </div>
          )}
          <PaginationBar
            page={pagedFresh.page}
            totalPages={pagedFresh.totalPages}
            totalItems={filteredFresh.length}
            pageSize={SECTION_PAGE_SIZE}
            onPageChange={setFreshPage}
          />
          <Link href="/explore?view=fresh" className="mt-2 inline-flex items-center text-xs font-medium text-muted transition hover:text-brand-text max-sm:min-h-[36px]">
            {t("See all {n} →", { n: freshCount })}
          </Link>
        </Section>
      )}

      {allClear && upcoming.length === 0 && (
        <div className="mt-8 rounded-md border border-border bg-surface px-6 py-10 text-center">
          <Target className="mx-auto size-6 text-brand-text" />
          <p className="mx-auto mt-3 max-w-md text-sm text-muted">
            {rich(t("Nothing needs you right now. Run a <scan>free scan</scan> to surface this week's roles, or check your <pipe>pipeline</pipe>."), {
              scan: (c) => <Link href="/explore" className="text-brand-text hover:underline">{c}</Link>,
              pipe: (c) => <Link href="/pipeline" className="text-brand-text hover:underline">{c}</Link>,
            })}
          </p>
        </div>
      )}

      <LinkedInPaste />

      {decisionUndo && (
        <div className="pointer-events-none fixed inset-x-0 bottom-32 z-40 flex justify-center px-4 sm:bottom-6">
          <div className="pointer-events-auto inline-flex max-w-full flex-wrap items-center gap-3 rounded-md border border-border bg-surface px-4 py-2 text-sm">
            <div className="min-w-0 flex-1 break-words">
              <span className="text-muted" role="status">{decisionUndo.label}</span>
              {decisionUndo.error && <p role="alert" className="text-destructive">{decisionUndo.error}</p>}
            </div>
            <button type="button" onClick={() => void undoDecision(decisionUndo)} disabled={decisionUndo.busy} aria-busy={Boolean(decisionUndo.busy)} className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-medium text-brand-text disabled:opacity-50 max-sm:min-h-[44px]">
              <Undo2 className="size-3.5" /> {decisionUndo.busy ? t("Undoing…") : decisionUndo.error ? t("Retry undo") : t("Undo")}
            </button>
            {decisionUndo.error && (
              <button type="button" onClick={() => setDecisionUndo(null)} aria-label={t("Dismiss")} className="inline-flex shrink-0 cursor-pointer items-center text-faint hover:text-muted max-sm:min-h-[44px] max-sm:min-w-[44px] max-sm:justify-center">
                <X className="size-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  tone,
  href,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub: string;
  tone: "neutral" | "destructive" | "warning" | "success" | "info";
  href?: string;
  onClick?: () => void;
}) {
  const toneClass =
    tone === "destructive"
      ? "border-destructive-border bg-destructive-soft text-destructive"
      : tone === "warning"
        ? "border-warning-border bg-warning-soft text-warning"
        : tone === "success"
          ? "border-success-border bg-success-soft text-success"
          : tone === "info"
            ? "border-info-border bg-info-soft text-info"
            : "border-border bg-surface text-foreground";

  const content = (
    <div className={`flex h-full flex-col justify-between rounded-md border px-3.5 py-3 transition hover:opacity-90 ${toneClass}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="truncate text-[11px] font-medium uppercase tracking-[0.06em] opacity-80">{label}</span>
        <Icon className="size-3.5 shrink-0 opacity-75" />
      </div>
      <div className="mt-2 font-mono text-2xl font-bold leading-none tabular-nums">{value}</div>
      <p className="mt-1.5 truncate text-[11px] opacity-75">{sub}</p>
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md">
        {content}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="block w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md"
    >
      {content}
    </button>
  );
}

function Section({
  id,
  icon: Icon,
  title,
  count,
  hint,
  children,
}: {
  id?: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  count?: number;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="mt-9 scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Icon className="size-4 text-brand-text" />
        <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-foreground">{title}</h2>
        {typeof count === "number" && (
          <span className="rounded-sm border border-border bg-surface-hover px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-muted">
            {count}
          </span>
        )}
        <span className="text-xs text-faint">· {hint}</span>
      </div>
      {children}
    </section>
  );
}

function SectionToolbar({
  query,
  onQueryChange,
  placeholder,
  filters,
  activeFilter,
  onFilterChange,
}: {
  query: string;
  onQueryChange: (value: string) => void;
  placeholder: string;
  filters: Array<{ key: string; label: string; count: number }>;
  activeFilter: string;
  onFilterChange: (key: string) => void;
}) {
  return (
    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative w-full sm:max-w-xs">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={placeholder}
          className="h-9 w-full rounded-md border border-border bg-surface pl-8 pr-8 text-xs text-foreground placeholder:text-faint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {query && (
          <button
            type="button"
            onClick={() => onQueryChange("")}
            aria-label="Clear search"
            className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-faint hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {filters.map((filter) => {
          const active = filter.key === activeFilter;
          return (
            <button
              key={filter.key}
              type="button"
              onClick={() => onFilterChange(filter.key)}
              className={`inline-flex cursor-pointer items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-medium transition ${
                active
                  ? "border-brand bg-brand-soft text-brand-text"
                  : "border-border bg-surface text-muted hover:bg-surface-hover hover:text-foreground"
              }`}
            >
              <span>{filter.label}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-75">{filter.count}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function EmptyFilterState({ label, onReset }: { label: string; onReset: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface px-4 py-5 text-sm text-muted">
      <span>{label}</span>
      <button
        type="button"
        onClick={onReset}
        className="cursor-pointer rounded-md border border-border px-3 py-1 text-xs font-medium text-foreground transition hover:bg-surface-hover"
      >
        Reset filter
      </button>
    </div>
  );
}

function PaginationBar({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
}) {
  if (totalItems <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted">
      <span className="font-mono tabular-nums">
        {start}-{end} / {totalItems}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="size-3.5" />
          Prev
        </button>
        <span className="px-2 font-mono tabular-nums text-foreground">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
          <ChevronRight className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
