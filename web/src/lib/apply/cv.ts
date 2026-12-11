import fs from "node:fs";
import path from "node:path";
import * as yaml from "js-yaml";
import { careerOpsRoot, findApplication, pdfPathStatusForReport, readReport } from "@/lib/career-ops";
import { getProfilePath } from "@/lib/core/profile-path.mjs";
import { companySlug } from "@/lib/company-slug.mjs";
import { reportNumberFor } from "@/lib/apply-checklist.mjs";
import { matchesCompanyKeys, matchesTailoredCv, sortNewestFirst } from "./cv-match.mjs";
import { styledCvNames } from "./ats-pdf.mjs";
import { cvUploadName } from "./upload-name.mjs";

export async function resolveTailoredCv(company?: string, applicationNumber?: string): Promise<string | null> {
  const root = careerOpsRoot();
  if (applicationNumber?.trim()) {
    const id = applicationNumber.trim();
    const app = findApplication(id);
    const report = readReport(id);
    const reportNumber = reportNumberFor(id, app, report?.file ?? null);
    if (!reportNumber) return null;
    const result = await pdfPathStatusForReport(String(reportNumber));
    return result.status === "found" ? result.path : null;
  }

  const c = (company ?? "").trim();
  if (!c) return null;
  const dir = path.join(root, "output");
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf"));
  } catch {
    return null;
  }

  const key = companySlug(c);
  if (!key) return null;
  const { keys } = key;

  const matches = styledCvNames(files.filter((f) => matchesCompanyKeys(matchesTailoredCv, f.toLowerCase(), keys)));
  if (!matches.length) return null;
  const sorted = sortNewestFirst(dir, matches);
  if (!sorted.length) return null;
  return path.join(dir, sorted[0]);
}

export async function resolveSessionCv(opts: { company?: string; application?: string; title?: string }): Promise<string | null> {
  const direct = await resolveTailoredCv(opts.company, opts.application);
  if (direct) return direct;

  if (opts.application) return null;
  return resolveTailoredCv(companyFromTitle(opts.title));
}

export function companyFromTitle(title?: string): string {
  const t = (title ?? "").trim();
  if (!t) return "";
  const at = t.match(/@\s*([^|@]+?)\s*$/);
  if (at) return at[1].trim();
  const atWord = t.match(/\bat\s+([A-Z][\w&.\- ]+?)\s*$/);
  if (atWord) return atWord[1].trim();
  return "";
}

export function uploadNameForCv(opts: { application?: string; title?: string }): string {
  let fullName = "";
  try {
    const profile = yaml.load(fs.readFileSync(getProfilePath(careerOpsRoot()), "utf8")) as { candidate?: { full_name?: string } } | null;
    fullName = profile?.candidate?.full_name ?? "";
  } catch {

  }
  const role = (opts.application ? findApplication(opts.application)?.role : undefined) || opts.title || "";
  return cvUploadName({ fullName, role });
}
