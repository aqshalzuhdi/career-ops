import { companySlug } from "./company-slug.mjs";
import { matchesCompanyKeys, matchesTailoredCv, namesOtherReport } from "./apply/cv-match.mjs";

export const TAILORED_CV_MISSING =
  "No tailored CV file for this offer. On the report, choose Generate tailored CV.";

export function tailoredCvOnDisk({ indexStatus = "not-found", filenames = [], company = "", reportNumber = null } = {}) {
  if (indexStatus === "found") return true;
  if (indexStatus === "rejected") return false;
  const key = companySlug(company);
  if (!key?.slug) return false;
  for (const name of filenames) {
    if (typeof name !== "string") continue;
    const lower = name.toLowerCase();
    if (namesOtherReport(lower, reportNumber)) continue;
    if (matchesCompanyKeys(matchesTailoredCv, lower, key.keys)) return true;
  }
  return false;
}

export function reportApplyPdfReady(indexStatus) {
  return indexStatus === "found";
}
