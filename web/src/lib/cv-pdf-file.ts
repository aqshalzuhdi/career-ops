import fs from "node:fs";
import path from "node:path";
import { styledCvNames } from "@/lib/apply/ats-pdf.mjs";
import { resolveTailoredCv } from "@/lib/apply/cv";
import { matchesCompanyKeys, matchesTailoredCv, namesOtherReport, sortNewestFirst } from "@/lib/apply/cv-match.mjs";
import { careerOpsRoot, isRegularContainedFile, pdfPathStatusForReport } from "@/lib/career-ops";
import { companySlug } from "@/lib/company-slug.mjs";
import { TAILORED_CV_MISSING } from "@/lib/tailored-cv-ready.mjs";

export type CvPdfSelectors = {
  n: string;
  company: string;
  application: string;
  kit?: string;
  kind: "cv" | "cover";
};

export type LocatedCvPdf = { file: string } | { status: number; message: string };

export async function locateTailoredPdf(query: CvPdfSelectors): Promise<LocatedCvPdf> {
  const n = query.n.trim();
  let company = query.company.trim();
  const application = query.application.trim();
  const kitId = (query.kit ?? "").trim();
  const kind = query.kind === "cover" ? "cover" : "cv";

  if (kitId) {
    if (!/^[a-zA-Z0-9._-]+$/.test(kitId)) {
      return { status: 400, message: "invalid kit id" };
    }
    const root = careerOpsRoot();
    const kitPath = path.join(root, "data", "application-kits", `${kitId}.json`);
    if (isRegularContainedFile(kitPath, path.join(root, "data", "application-kits"))) {
      try {
        const kitData = JSON.parse(fs.readFileSync(kitPath, "utf8")) as {
          cvPdfFile?: string;
          coverLetterPdfFile?: string;
          company?: string;
        };
        const rel = kind === "cover" ? kitData.coverLetterPdfFile : kitData.cvPdfFile;
        if (typeof rel === "string" && rel.trim()) {
          const candidate = path.resolve(root, rel.trim());
          if (isRegularContainedFile(candidate, root)) {
            return { file: candidate };
          }
        }
        if (!company && typeof kitData.company === "string") {
          company = kitData.company.trim();
        }
      } catch {
      }
    }
    if (kind === "cover" && !n) {
      return { status: 404, message: "Tailored Cover Letter PDF belum tersedia untuk aplikasi ini." };
    }
  }

  if (kind === "cover" && !n) {
    return { status: 404, message: "indexed cover letter is unavailable" };
  }

  if (n) {
    if (!/^\d+$/.test(n)) return { status: 400, message: "invalid report number" };
    const exact = await pdfPathStatusForReport(n, kind);
    if (exact.status === "found") return { file: exact.path };
    if (exact.status === "rejected" || kind === "cover") {
      return {
        status: 404,
        message: kind === "cover" ? "indexed cover letter is unavailable" : "indexed tailored CV is unavailable",
      };
    }
  }

  if (application || n) {
    const exact = await resolveTailoredCv(undefined, application || n);
    if (exact) return { file: exact };
  }

  if (!company) return { status: 400, message: "company required" };
  const key = companySlug(company);
  if (!key) return { status: 404, message: TAILORED_CV_MISSING };
  const { keys } = key;
  const dir = path.join(careerOpsRoot(), "output");

  let files: string[];
  try {
    files = fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith(".pdf"))
      .filter((f) => matchesCompanyKeys(matchesTailoredCv, f.toLowerCase(), keys))
      // A report with no indexed CV must not be served another report's
      // numbered CV for the same company (report 81 was shown 080-acme-cv-...).
      .filter((f) => !namesOtherReport(f.toLowerCase(), n))
      // sortNewestFirst already drops directories and files that vanish under
      // it, but not a symlink PLACED in output/ that resolves elsewhere: that
      // one stats as a regular file and would be served. The realpath check is
      // the same one the indexed path above applies.
      .filter((f) => isRegularContainedFile(path.join(dir, f), dir));
  } catch {
    return { status: 404, message: TAILORED_CV_MISSING };
  }
  if (!files.length) return { status: 404, message: TAILORED_CV_MISSING };

  const sorted = sortNewestFirst(dir, styledCvNames(files));
  if (!sorted.length) return { status: 404, message: TAILORED_CV_MISSING };
  return { file: path.join(dir, sorted[0]) };
}
