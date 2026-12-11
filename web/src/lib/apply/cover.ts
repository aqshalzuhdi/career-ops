import fs from "node:fs";
import path from "node:path";
import { careerOpsRoot, findApplication, isRegularContainedFile, pdfPathStatusForReport, readReport } from "@/lib/career-ops";
import { reportNumberFor } from "@/lib/apply-checklist.mjs";
import { companySlug } from "@/lib/company-slug.mjs";
import { reportNumberFromCell } from "./cv-selection.mjs";
import { hasToken, isStandardName, matchesCompanyKeys, matchesTailoredCover, sortNewestFirst, standardKind } from "./cv-match.mjs";

const ROLE_SLUG_MAX = 30;

export async function resolveTailoredCover(company?: string, applicationNumber?: string): Promise<string | null> {
  const n = applicationNumber?.trim();

  const app = n ? findApplication(n) : null;
  if (n && !app) return null;

  const linkedReport = app ? reportNumberFromCell(app.report) != null : false;
  const reportNumber = n && app ? reportNumberFor(n, app, readReport(n)?.file ?? null) : null;
  if (n && app) {
    if (reportNumber != null) {
      const indexed = await pdfPathStatusForReport(String(reportNumber), "cover");
      if (indexed.status === "found") return indexed.path;
      if (indexed.status === "rejected") return null;
    }
  }

  const key = companySlug(app?.company ?? company);
  if (!key) return null;
  const dir = path.join(careerOpsRoot(), "output");

  let files: string[];
  try {
    files = fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith(".pdf"))

      .filter((f) => (linkedReport && isStandardName(f.toLowerCase())) || matchesCompanyKeys(matchesTailoredCover, f.toLowerCase(), key.keys))

      .filter((f) => isRegularContainedFile(path.join(dir, f), dir));
  } catch {
    return null;
  }

  if (app) {
    const roleKey = companySlug(app.role);

    const roles = roleKey ? [...new Set([roleKey.slug, roleKey.legacy])] : [];
    const wanted = roles.flatMap((r) => [r, r.slice(0, ROLE_SLUG_MAX)]);

    files = files.filter((f) => {
      const lower = f.toLowerCase();
      if (isStandardName(lower)) {
        return reportNumber != null && parseInt(lower, 10) === reportNumber && standardKind(lower, null) === "cover";
      }
      return wanted.some((r) => hasToken(lower, r));
    });
  }

  if (!files.length) return null;
  const sorted = sortNewestFirst(dir, files);
  if (!sorted.length) return null;
  return path.join(dir, sorted[0]);
}
