/**
 * Phase 1 URL Analyzer (PRD-TDD-CS-002 v3.0).
 * Reuses validateExtractionUrl from extraction-runner.mjs and performs read-only analysis
 * before any schema is created. Never writes to Pipeline or triggers webhooks.
 */

import crypto from "node:crypto";
import { validateExtractionUrl } from "./extraction-runner.mjs";
import { analyzePageStructure } from "./page-structure-analyzer.mjs";
import { discoverActionCandidates } from "./action-candidate-analyzer.mjs";

const MAX_BODY_BYTES = 1_500_000;
const DEFAULT_TIMEOUT_MS = 15_000;

async function defaultFetchPage(url, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "CareerOps-UrlAnalyzer/3.0 (+https://career.asal.my.id)",
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      },
    });
    const finalUrl = res.url || url;
    const finalCheck = validateExtractionUrl(finalUrl);
    if (!finalCheck.ok) {
      throw new Error(`Redirect target blocked: ${finalCheck.error}`);
    }
    const raw = await res.text();
    const html = raw.length > MAX_BODY_BYTES ? raw.slice(0, MAX_BODY_BYTES) : raw;
    return {
      html,
      finalUrl,
      httpStatus: res.status,
      engine: "http",
    };
  } finally {
    clearTimeout(timer);
  }
}


async function fetchPageWithPlaywright(url, timeoutMs = DEFAULT_TIMEOUT_MS) {
  let playwright;
  try {
    playwright = await import("playwright");
  } catch {
    throw new Error("Playwright is not installed on this server.");
  }
  const browser = await playwright.chromium.launch({
    headless: true,
    args: ["--disable-dev-shm-usage", "--no-sandbox"],
  });
  let context = null;
  let page = null;
  try {
    context = await browser.newContext({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    });
    page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    await page.route("**/*", (route) => {
      const rt = route.request().resourceType();
      if (rt === "image" || rt === "media" || rt === "font") return route.abort();
      return route.continue();
    });
    const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForLoadState("networkidle", { timeout: Math.min(timeoutMs, 8000) }).catch(() => {});
    await page.waitForTimeout(1500);
    const finalUrl = page.url() || url;
    const finalCheck = validateExtractionUrl(finalUrl);
    if (!finalCheck.ok) {
      throw new Error(`Redirect target blocked: ${finalCheck.error}`);
    }
    const raw = await page.content();
    const html = raw.length > MAX_BODY_BYTES ? raw.slice(0, MAX_BODY_BYTES) : raw;
    return {
      html,
      finalUrl,
      httpStatus: resp ? resp.status() : 200,
      engine: "playwright",
    };
  } finally {
    if (page) await page.close().catch(() => {});
    if (context) await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

export async function analyzePortalUrl({
  startUrl,
  portalId,
  engine = "auto",
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchPage,
} = {}) {
  const startedAt = Date.now();
  const check = validateExtractionUrl(String(startUrl || "").trim());
  if (!check.ok) {
    const err = new Error(check.error || "Invalid startUrl");
    err.code = "SOURCE_URL_INVALID";
    throw err;
  }

  const normalizedUrl = check.url;
  const loader = typeof fetchPage === "function"
    ? fetchPage
    : engine === "playwright"
      ? (u) => fetchPageWithPlaywright(u, timeoutMs)
      : (u) => defaultFetchPage(u, timeoutMs);
  const loaded = await loader(normalizedUrl);
  const html = String(loaded?.html || "");
  const finalUrl = String(loaded?.finalUrl || normalizedUrl);
  const httpStatus = Number(loaded?.httpStatus || 200);
  const usedEngine = String(loaded?.engine || (engine === "playwright" ? "playwright" : "http"));

  const structure = analyzePageStructure(html, { baseUrl: finalUrl, httpStatus });
  const actions = discoverActionCandidates(html, { baseUrl: finalUrl });

  const warnings = [];
  if (structure.access.challengeDetected) {
    warnings.push("Bot challenge or CAPTCHA marker detected. Analyzer will not bypass access restrictions.");
  }
  if (structure.access.loginRequired) {
    warnings.push("Login wall marker detected. Authenticated crawling is outside MVP scope.");
  }
  if (structure.access.rateLimited) {
    warnings.push("Website returned a rate-limit response (HTTP 429).");
  }
  if (structure.candidateContainers.length === 0) {
    warnings.push("No repeated job-card containers detected in the initial HTML.");
  }

  return {
    analysisId: "analysis_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12),
    portalId: portalId ? String(portalId) : undefined,
    status: structure.access.accessStatus === "accessible" ? "completed" : "warning",
    page: {
      requestedUrl: normalizedUrl,
      url: finalUrl,
      title: structure.metadata.title,
      metaDescription: structure.metadata.metaDescription,
      canonicalUrl: structure.metadata.canonicalUrl,
      lang: structure.metadata.lang,
      httpStatus,
      engine: usedEngine,
      renderDurationMs: Date.now() - startedAt,
      pageType: structure.classification.pageType,
      confidence: structure.classification.confidence,
      evidence: structure.classification.evidence,
      accessStatus: structure.access.accessStatus,
    },
    candidateContainers: structure.candidateContainers,
    candidateFields: structure.candidateFields,
    actions,
    warnings,
  };
}
