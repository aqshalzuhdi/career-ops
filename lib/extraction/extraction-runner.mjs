import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { getStablePortalId, hashExtractionSchema, normalizePortalExtraction } from "./schema.mjs";
import { validateExtractionSchema } from "./schema-validator.mjs";
import { extractFieldValue, extractListingRecords, extractNextPageUrl } from "./selector-engine.mjs";
import { extractJsonRecords, fetchHttpJsonPayload } from "./http-json-engine.mjs";
import {
  ERROR_CODES,
  classifyErrorCode,
  createCorrelationContext,
  redactSensitiveText,
  safeDomainFromUrl,
  safeEmitEvent,
} from "./observability.mjs";

const HONEST_USER_AGENT = "career-ops-portal-extractor/0.135.0 (+https://github.com/aqshalzuhdi/career-ops)";
const BROWSER_FALLBACK_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function stripAspxCookieProbe(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    if (!parsed.searchParams.has("AspxAutoDetectCookieSupport")) return String(rawUrl || "");
    parsed.searchParams.delete("AspxAutoDetectCookieSupport");
    return parsed.toString();
  } catch {
    return String(rawUrl || "");
  }
}

function isRedirectLoopError(err) {
  const msg = err instanceof Error ? err.message : String(err || "");
  return /ERR_TOO_MANY_REDIRECTS|too many redirects/i.test(msg);
}

const CHALLENGE_MARKERS = [
  /cf-browser-verification/i,
  /__cf_chl_/i,
  /just a moment\.\.\./i,
  /performing security verification/i,
  /attention required! \| cloudflare/i,
  /incapsula incident id/i,
  /verify you are human/i,
  /g-recaptcha/i,
  /hcaptcha/i,
];

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80");
  }
  return false;
}

/**
 * Validate URL safety against SSRF targets (localhost, private IPs, metadata).
 *
 * @param {string} rawUrl
 * @returns {{ ok: boolean, url?: string, error?: string, code?: string }}
 */
/**
 * Build the next pagination URL for page_parameter or page_path strategies.
 *
 * @param {string} currentUrl
 * @param {Record<string, unknown>} pagination
 * @param {number} nextPageNum
 * @returns {string}
 */
export function buildPaginationUrl(currentUrl, pagination, nextPageNum) {
  const strategy = String(pagination?.strategy || "none");
  const base = new URL(currentUrl);
  if (strategy === "page_parameter") {
    const param = String(pagination?.param || "page").trim() || "page";
    base.searchParams.set(param, String(nextPageNum));
    return base.href;
  }
  if (strategy === "page_path") {
    const tpl = String(pagination?.path_template || "").trim();
    if (tpl) {
      const replaced = tpl.replaceAll("{page}", String(nextPageNum));
      const nextUrl = new URL(replaced, base.href);
      for (const [k, v] of base.searchParams.entries()) {
        if (!nextUrl.searchParams.has(k)) {
          nextUrl.searchParams.set(k, v);
        }
      }
      if (nextUrl.protocol !== "http:" && nextUrl.protocol !== "https:") return "";
      return nextUrl.href;
    }
    const updatedPath = base.pathname.replace(/\/(\d+)(\/?)$/, `/${nextPageNum}$2`);
    if (updatedPath !== base.pathname) {
      base.pathname = updatedPath;
      return base.href;
    }
  }
  return "";
}

export function validateExtractionUrl(rawUrl) {
  const s = String(rawUrl ?? "").trim();
  if (!s) return { ok: false, error: "URL is required.", code: "INVALID_URL" };
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    return { ok: false, error: "Invalid URL format.", code: "INVALID_URL" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTP(S) URLs are allowed.", code: "URL_NOT_ALLOWED" };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "metadata.google.internal" ||
    host === "169.254.169.254" ||
    isPrivateIp(host)
  ) {
    return { ok: false, error: "Private or loopback URLs are not allowed.", code: "URL_NOT_ALLOWED" };
  }
  return { ok: true, url: parsed.href };
}

function detectBotChallenge(html, url = "") {
  const sample = `${String(url || "")}\n${String(html || "").slice(0, 20000)}`;
  return CHALLENGE_MARKERS.some((re) => re.test(sample));
}

async function fetchHtmlHttp(url, timeoutMs, ctx) {
  if (ctx && typeof ctx.fetchText === "function") {
    const html = await ctx.fetchText(url);
    return { html, engine: "http", status: 200 };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": HONEST_USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    const finalCheck = validateExtractionUrl(res.url || url);
    if (!finalCheck.ok) {
      const err = new Error(finalCheck.error);
      err.code = finalCheck.code;
      throw err;
    }
    const html = await res.text();
    return { html: html.slice(0, 2_000_000), engine: "http", status: res.status };
  } finally {
    clearTimeout(timer);
  }
}

function createPlaywrightSession() {
  let browser = null;
  let context = null;
  let fallbackContext = null;
  async function ensureBrowser() {
    if (browser) return browser;
    let playwright;
    try {
      playwright = await import("playwright");
    } catch {
      const err = new Error("Playwright is not available in this environment.");
      err.code = "BROWSER_FAILURE";
      throw err;
    }
    browser = await playwright.chromium.launch({
      headless: true,
      args: ["--disable-dev-shm-usage", "--no-sandbox"],
    });
    return browser;
  }
  return {
    async ensureContext(opts = {}) {
      const useFallbackUa = opts?.useFallbackUa === true;
      if (useFallbackUa) {
        if (fallbackContext) return fallbackContext;
        const b = await ensureBrowser();
        fallbackContext = await b.newContext({ userAgent: BROWSER_FALLBACK_USER_AGENT });
        return fallbackContext;
      }
      if (context) return context;
      const b = await ensureBrowser();
      context = await b.newContext({ userAgent: HONEST_USER_AGENT });
      return context;
    },
    async close() {
      const fc = fallbackContext;
      const c = context;
      const b = browser;
      fallbackContext = null;
      context = null;
      browser = null;
      if (fc) await fc.close().catch(() => {});
      if (c) await c.close().catch(() => {});
      if (b) await b.close().catch(() => {});
    },
  };
}

async function openPlaywrightPageWithFallback(session, url, timeoutMs, waitSelector = "") {
  const tryOpen = async (targetUrl, useFallbackUa) => {
    const context = await session.ensureContext({ useFallbackUa });
    const page = await context.newPage();
    page.setDefaultTimeout(timeoutMs);
    await page.route("**/*", (route) => {
      const type = route.request().resourceType();
      if (type === "image" || type === "media" || type === "font") {
        return route.abort();
      }
      return route.continue();
    }).catch(() => {});
    try {
      await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      const sel = String(waitSelector || "").trim();
      if (sel) {
        await page.waitForSelector(sel, { timeout: Math.min(timeoutMs, 8000) }).catch(() => {});
      }
      await page.waitForTimeout(1500);
      return page;
    } catch (err) {
      await page.close().catch(() => {});
      throw err;
    }
  };

  try {
    return await tryOpen(url, false);
  } catch (err) {
    if (!isRedirectLoopError(err)) throw err;
    // ASP.NET WebForms (cookieless=AutoDetect) can loop non-browser UAs via ?AspxAutoDetectCookieSupport=1
    const cleanUrl = stripAspxCookieProbe(url);
    return await tryOpen(cleanUrl, true);
  }
}

async function runClickPaginationPlaywright(startUrl, normalized, session, {
  entry,
  runId,
  portalId,
  schemaHash,
  maxPages,
  maxRecords,
  delayMs,
  seenJobUrls,
  results,
  customArtifacts,
}) {
  const strategy = String(normalized.pagination?.strategy || "none");
  const buttonSelector = String(normalized.pagination?.selector || "").trim();
  const timeoutMs = Number(normalized.limits?.timeout_ms) || 25000;
  const waitSelector = String(normalized.listing?.item_selector || "").trim();
  let page = null;

  const computeFingerprint = (extracted) => {
    const urls = extracted.items.map((it) => String(it?.job?.url || it?.job?.title || "").trim()).filter(Boolean);
    return `${extracted.items.length}|${urls[0] || ""}|${urls[urls.length - 1] || ""}`;
  };

  try {
    page = await openPlaywrightPageWithFallback(session, startUrl, timeoutMs, waitSelector);
    for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
      const currentPageUrl = page.url() || startUrl;
      const html = (await page.content()).slice(0, 2_000_000);
      if (detectBotChallenge(html, currentPageUrl)) {
        const err = new Error("Bot challenge detected (Cloudflare/CAPTCHA); stopping cleanly without bypass.");
        err.code = "BOT_CHALLENGE_DETECTED";
        throw err;
      }
      const extracted = extractListingRecords(html, normalized, currentPageUrl, String(entry?.name || ""));
      let addedThisPage = 0;

      for (const item of extracted.items) {
        if (!item.valid) continue;
        const jobUrl = String(item.job.url || "").trim();
        if (!jobUrl || seenJobUrls.has(jobUrl)) continue;
        seenJobUrls.add(jobUrl);
        addedThisPage++;
        results.push(item.job);
        if (Object.keys(item.custom).length > 0) {
          customArtifacts.push({
            runId,
            portalId,
            schemaVersion: normalized.version,
            schemaHash,
            jobUrl,
            values: item.custom,
          });
        }
        if (results.length >= maxRecords) break;
      }

      if (results.length >= maxRecords || pageNum >= maxPages) break;
      if (extracted.items.length === 0) break;
      if (strategy === "next_click" && addedThisPage === 0) break;
      if (!buttonSelector) break;

      const btn = page.locator(buttonSelector).first();
      const count = await btn.count().catch(() => 0);
      if (count === 0) break;

      const isBlocked = await btn.evaluate((el) => {
        if (el.hasAttribute("disabled")) return true;
        if (el.getAttribute("aria-disabled") === "true") return true;
        if (el.classList && el.classList.contains("disabled")) return true;
        const parentLi = el.closest && el.closest("li");
        if (parentLi && parentLi.classList && parentLi.classList.contains("disabled")) return true;
        return false;
      }).catch(() => true);
      if (isBlocked) break;

      const beforeFp = computeFingerprint(extracted);
      const beforeCount = extracted.items.length;

      await btn.click({ timeout: Math.min(timeoutMs, 10000) });

      const deadline = Date.now() + Math.min(timeoutMs, 10000);
      let progressed = false;
      while (Date.now() < deadline) {
        await page.waitForTimeout(400);
        const pollHtml = (await page.content()).slice(0, 2_000_000);
        const pollExtracted = extractListingRecords(pollHtml, normalized, page.url() || currentPageUrl, String(entry?.name || ""));
        if (strategy === "load_more") {
          if (pollExtracted.items.length > beforeCount) {
            progressed = true;
            break;
          }
        } else {
          const pollFp = computeFingerprint(pollExtracted);
          if (pollFp !== beforeFp && pollExtracted.items.length > 0) {
            progressed = true;
            break;
          }
        }
      }

      if (!progressed) break;
      if (delayMs > 0) {
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

async function fetchHtmlPlaywright(url, timeoutMs, pwSession = null, waitSelector = "") {
  const ownedSession = pwSession ? null : createPlaywrightSession();
  const session = pwSession || ownedSession;
  let page = null;
  try {
    page = await openPlaywrightPageWithFallback(session, url, timeoutMs, waitSelector);
    const html = await page.content();
    return { html: html.slice(0, 2_000_000), engine: "playwright", status: 200 };
  } catch (error) {
    const err = new Error(error instanceof Error ? error.message : "Playwright navigation failed.");
    err.code = /timeout/i.test(err.message) ? "NAVIGATION_TIMEOUT" : "BROWSER_FAILURE";
    throw err;
  } finally {
    if (page) {
      await page.close().catch(() => {});
    }
    if (ownedSession) {
      await ownedSession.close();
    }
  }
}

async function loadPageHtml(url, extraction, ctx, opts = {}) {
  const safe = validateExtractionUrl(url);
  if (!safe.ok) {
    const err = new Error(safe.error);
    err.code = safe.code;
    throw err;
  }

  const engine = extraction.engine || "auto";
  const timeoutMs = Number(extraction.limits?.timeout_ms) || 25000;

  if (engine === "playwright") {
    const waitSel = opts?.isDetail ? "" : String(extraction?.listing?.item_selector || "").trim();
    const res = await fetchHtmlPlaywright(safe.url, timeoutMs, ctx?.pwSession || null, waitSel);
    if (detectBotChallenge(res.html, res.url)) {
      const err = new Error("Bot challenge detected; stopping cleanly without bypass.");
      err.code = "BOT_CHALLENGE_DETECTED";
      throw err;
    }
    return res;
  }

  const httpRes = await fetchHtmlHttp(safe.url, timeoutMs, ctx);
  if (httpRes.status === 403 || httpRes.status === 429 || detectBotChallenge(httpRes.html, httpRes.url)) {
    const err = new Error(`Target blocked or challenged (HTTP ${httpRes.status}); stopping cleanly without bypass.`);
    err.code = "BOT_CHALLENGE_DETECTED";
    throw err;
  }

  if (engine === "auto" && httpRes.html.length > 0) {
    const quick = extractListingRecords(httpRes.html, extraction, safe.url);
    if (quick.matchedElements === 0) {
      try {
        const waitSel = opts?.isDetail ? "" : String(extraction?.listing?.item_selector || "").trim();
        const pwRes = await fetchHtmlPlaywright(safe.url, timeoutMs, ctx?.pwSession || null, waitSel);
        if (detectBotChallenge(pwRes.html, pwRes.url)) {
          const err = new Error("Bot challenge detected on rendered page; stopping cleanly.");
          err.code = "BOT_CHALLENGE_DETECTED";
          throw err;
        }
        return pwRes;
      } catch (err) {
        if (err?.code === "BOT_CHALLENGE_DETECTED") throw err;
        // Return original HTTP result if Playwright is unavailable
        return httpRes;
      }
    }
  }

  return httpRes;
}

function appendCustomArtifact(dataRoot, runId, records) {
  if (!dataRoot || records.length === 0) return;
  const dir = path.join(dataRoot, "data", "extraction-results");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${runId}.jsonl`);
  const lines = records.map((r) => JSON.stringify(r)).join("\n") + "\n";
  fs.appendFileSync(file, lines, "utf8");
}

/**
 * Preview extraction against a target URL without persisting jobs.
 *
 * @param {object} params
 * @returns {Promise<object>}
 */
export async function runExtractionPreview({ targetUrl, extraction, defaultCompany = "", timeZone = undefined, ctx = null, correlation = null, onTraffic = undefined, onError = undefined }) {
  const started = Date.now();
  const corr = createCorrelationContext({ ...(correlation || {}), portalId: String(extraction?.portalId || "") });
  const normalized = normalizePortalExtraction(extraction, targetUrl);
  const validation = validateExtractionSchema(normalized, { fallbackUrl: targetUrl });
  if (!validation.valid) {
    const err = new Error(validation.errors.join("; "));
    err.code = ERROR_CODES.EXTRACTION_SCHEMA_INVALID;
    err.errors = validation.errors;
    await safeEmitEvent(onError, {
      ...corr,
      module: "extraction-runner",
      operation: "preview_validate_schema",
      errorCode: ERROR_CODES.EXTRACTION_SCHEMA_INVALID,
      message: err.message,
      domain: safeDomainFromUrl(targetUrl),
      severity: "warning",
    });
    throw err;
  }

  const url = normalized.engine === "http_json"
    ? (normalized.request?.url || normalized.listing.url || targetUrl)
    : (normalized.listing.url || targetUrl);

  if (normalized.engine === "http_json") {
    let jsonPage;
    try {
      jsonPage = await fetchHttpJsonPayload(url, normalized, {
        pageNum: 1,
        pageSize: normalized.request?.page_size || 20,
        validateUrlFn: validateExtractionUrl,
      });
    } catch (loadErr) {
      const errorCode = classifyErrorCode(loadErr);
      await safeEmitEvent(onError, {
        ...corr,
        module: "extraction-runner",
        operation: "preview_fetch_json",
        errorCode,
        message: redactSensitiveText(loadErr instanceof Error ? loadErr.message : String(loadErr)),
        domain: safeDomainFromUrl(url),
        severity: "error",
      });
      throw loadErr;
    }
    const extractedJson = extractJsonRecords(jsonPage.json, normalized, url, defaultCompany);
    const sampleRecords = extractedJson.items.slice(0, 5).map((item) => ({
      ...item.job,
      ...(Object.keys(item.custom).length > 0 ? { _custom: item.custom } : {}),
    }));
    await safeEmitEvent(onTraffic, {
      ...corr,
      category: "extraction",
      method: jsonPage.method,
      path: redactSensitiveText(url),
      domain: safeDomainFromUrl(url),
      engine: "http_json",
      status: 200,
      durationMs: Date.now() - started,
      detail: `JSON preview matched ${extractedJson.matchedElements} items (${extractedJson.segmentCount} segments)`,
    });
    return {
      success: true,
      traceId: corr.traceId,
      engine: "http_json",
      durationMs: Date.now() - started,
      matchedElements: extractedJson.matchedElements,
      detectedKeys: extractedJson.detectedKeys,
      segmentCount: extractedJson.segmentCount,
      fields: extractedJson.fieldSummaries,
      sampleRecords,
      validation: { valid: validation.valid, warnings: validation.warnings },
    };
  }

  const ownsPreviewPw = !ctx?.pwSession && (normalized.engine === "playwright" || normalized.engine === "auto");
  const previewPwSession = ownsPreviewPw ? createPlaywrightSession() : (ctx?.pwSession || null);
  const previewCtx = previewPwSession ? { ...ctx, pwSession: previewPwSession } : ctx;

  try {
    let page;
    try {
      page = await loadPageHtml(url, normalized, previewCtx);
    } catch (loadErr) {
      const errorCode = classifyErrorCode(loadErr);
      await safeEmitEvent(onError, {
        ...corr,
        module: "extraction-runner",
        operation: "preview_fetch_page",
        errorCode,
        message: redactSensitiveText(loadErr instanceof Error ? loadErr.message : String(loadErr)),
        domain: safeDomainFromUrl(url),
        severity: errorCode === ERROR_CODES.BOT_CHALLENGE_DETECTED ? "warning" : "error",
        stack: loadErr instanceof Error ? loadErr.stack : undefined,
      });
      await safeEmitEvent(onTraffic, {
        ...corr,
        category: "extraction",
        method: "GET",
        path: redactSensitiveText(url),
        domain: safeDomainFromUrl(url),
        engine: normalized.engine,
        status: errorCode === ERROR_CODES.SOURCE_ACCESS_DENIED ? 403 : errorCode === ERROR_CODES.SOURCE_RATE_LIMITED ? 429 : 502,
        durationMs: Date.now() - started,
        detail: `Preview failed (${errorCode})`,
      });
      throw loadErr;
    }
    const extracted = extractListingRecords(page.html, normalized, url, defaultCompany, { timeZone });

    const sampleRecords = extracted.items.slice(0, 5).map((item) => ({
      ...item.job,
      ...(Object.keys(item.custom).length > 0 ? { _custom: { ...item.custom } } : {}),
    }));

    const detailFieldEntries = Object.entries(normalized.detail?.fields || {});
    const detailFieldSummaries = [];
    const detailPreview = {
      enabled: Boolean(normalized.detail?.enabled && detailFieldEntries.length > 0),
      attempted: 0,
      enriched: 0,
      errors: [],
    };

    if (detailPreview.enabled && sampleRecords.length > 0) {
      // Preview only needs 1 sample detail page to verify selectors and avoid Cloudflare 504 timeouts.
      const PREVIEW_DETAIL_BUDGET_MS = 35000;
      const previewDetailLimits = {
        ...(normalized.limits || {}),
        timeout_ms: Math.min(15000, Number(normalized.limits?.timeout_ms) || 15000),
      };
      const previewDetailConfig = { ...normalized, limits: previewDetailLimits };
      const maxDetailPreview = Math.min(
        sampleRecords.length,
        Number(normalized.detail.max_pages) || 1,
        Number(normalized.limits?.max_detail_pages) || 1,
        1
      );
      const previewDelayMs = Math.max(100, Math.min(300, Number(normalized.limits?.request_delay_ms) || 200));
      const detailStats = new Map();
      for (const [key, def] of detailFieldEntries) {
        detailStats.set(key, {
          key,
          label: def?.label || key,
          selector: def?.selector || "",
          target: def?.target || "custom",
          source: "detail",
          matchedCount: 0,
          status: "not_matched",
          sampleValues: [],
        });
      }

      for (let i = 0; i < maxDetailPreview; i++) {
        if (Date.now() - started >= PREVIEW_DETAIL_BUDGET_MS) {
          detailPreview.errors.push({ url: "(budget)", message: `Preview detail time budget (${PREVIEW_DETAIL_BUDGET_MS} ms) exceeded` });
          break;
        }
        const rec = sampleRecords[i];
        const detailUrl = String(rec?.url || "").trim();
        if (!detailUrl) continue;
        detailPreview.attempted++;
        try {
          const detailPage = await loadPageHtml(detailUrl, previewDetailConfig, previewCtx, { isDetail: true });
          let recEnriched = false;
          for (const [key, def] of detailFieldEntries) {
            const valRes = extractFieldValue(detailPage.html, def, detailUrl, { timeZone });
            const stat = detailStats.get(key);
            if (valRes.status === "matched" && valRes.value !== "") {
              const target = String(def?.target || "custom");
              if (target === "custom") {
                rec._custom = rec._custom && typeof rec._custom === "object" ? rec._custom : {};
                rec._custom[key] = valRes.value;
              } else {
                rec[target] = valRes.value;
              }
              recEnriched = true;
              if (stat) {
                stat.matchedCount++;
                stat.status = "matched";
                if (stat.sampleValues.length < 3) {
                  stat.sampleValues.push(
                    Array.isArray(valRes.value)
                      ? valRes.value.join(", ").slice(0, 160)
                      : String(valRes.value).slice(0, 160)
                  );
                }
              }
            }
          }
          if (recEnriched) detailPreview.enriched++;
          if (i < maxDetailPreview - 1) {
            await new Promise((r) => setTimeout(r, previewDelayMs));
          }
        } catch (detailErr) {
          const msg = redactSensitiveText(detailErr instanceof Error ? detailErr.message : String(detailErr));
          detailPreview.errors.push({ url: detailUrl, message: msg });
          await safeEmitEvent(onError, {
            ...corr,
            module: "extraction-runner",
            operation: "preview_detail_fetch",
            errorCode: classifyErrorCode(detailErr),
            message: msg,
            domain: safeDomainFromUrl(detailUrl),
            severity: "warning",
          });
        }
      }

      for (const stat of detailStats.values()) {
        detailFieldSummaries.push(stat);
      }
    }

    const durationMs = Date.now() - started;
    await safeEmitEvent(onTraffic, {
      ...corr,
      category: "extraction",
      method: "GET",
      path: redactSensitiveText(url),
      domain: safeDomainFromUrl(url),
      engine: page.engine,
      status: 200,
      durationMs,
      detail: `Preview matched ${extracted.matchedElements} elements (${page.engine})${detailPreview.enabled ? ` · detail ${detailPreview.enriched}/${detailPreview.attempted}` : ""}`,
    });
    return {
      success: true,
      traceId: corr.traceId,
      engine: page.engine,
      durationMs: Date.now() - started,
      matchedElements: extracted.matchedElements,
      fields: [...extracted.fieldSummaries, ...detailFieldSummaries],
      sampleRecords,
      detailPreview,
      validation: {
        valid: validation.valid,
        warnings: validation.warnings,
      },
    };
  } finally {
    if (ownsPreviewPw && previewPwSession) {
      await previewPwSession.close();
    }
  }
}

/**
 * Run schema-based extraction for a tracked company entry inside scan.mjs / generic-web.
 *
 * @param {Record<string, unknown>} entry
 * @param {Record<string, unknown>} ctx
 * @returns {Promise<Array<Record<string, unknown>>>}
 */
export async function runSchemaExtraction(entry, ctx = {}) {
  const onError = typeof ctx?.onError === "function" ? ctx.onError : undefined;
  const fallbackUrl = String(entry?.careers_url || entry?.api || "").trim();
  const normalized = normalizePortalExtraction(entry?.extraction || {}, fallbackUrl);
  const validation = validateExtractionSchema(normalized, { fallbackUrl });
  if (!validation.valid) {
    throw new Error(`generic-web schema invalid for "${entry?.name}": ${validation.errors.join("; ")}`);
  }

  const portalId = getStablePortalId(entry);
  const runId = String(process.env.CAREER_OPS_SCAN_RUN || `run_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, "_");
  const schemaHash = hashExtractionSchema(normalized);
  const dataRoot = String(ctx?.dataRoot || process.env.CAREER_OPS_ROOT || "").trim();

  const seenUrls = new Set();
  const seenJobUrls = new Set();
  const results = [];
  const customArtifacts = [];

  let currentUrl = normalized.listing.url || fallbackUrl;
  const maxPages = Number(normalized.pagination?.max_pages) || 1;
  const delayMs = Number(normalized.limits?.request_delay_ms) || 1500;
  const maxRecords = Number(normalized.limits?.max_records) || 100;

  const pwSession = ctx?.pwSession || createPlaywrightSession();
  const ownsPwSession = !ctx?.pwSession;
  const runCtx = ctx?.pwSession ? ctx : { ...ctx, pwSession };
  try {
  const pStrat = String(normalized.pagination?.strategy || "none");
  if ((pStrat === "next_click" || pStrat === "load_more") && normalized.engine !== "http_json") {
    await runClickPaginationPlaywright(currentUrl, normalized, pwSession, {
      entry,
      runId,
      portalId,
      schemaHash,
      maxPages,
      maxRecords,
      delayMs,
      seenJobUrls,
      results,
      customArtifacts,
    });
  } else for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    if (normalized.engine === "http_json") {
      const apiUrl = normalized.request?.url || currentUrl;
      const jsonPage = await fetchHttpJsonPayload(apiUrl, normalized, {
        pageNum,
        pageSize: normalized.request?.page_size || 20,
        validateUrlFn: validateExtractionUrl,
      });
      const extractedJson = extractJsonRecords(jsonPage.json, normalized, apiUrl, String(entry?.name || ""));
      let addedJson = 0;
      for (const item of extractedJson.items) {
        if (!item.valid) continue;
        const jobUrl = String(item.job.url || "").trim();
        if (!jobUrl || seenJobUrls.has(jobUrl)) continue;
        seenJobUrls.add(jobUrl);
        addedJson++;
        results.push(item.job);
        if (Object.keys(item.custom).length > 0) {
          customArtifacts.push({
            runId,
            portalId,
            schemaVersion: normalized.version,
            schemaHash,
            jobUrl,
            values: item.custom,
          });
        }
        if (results.length >= maxRecords) break;
      }
      if (extractedJson.items.length === 0 || addedJson === 0 || results.length >= maxRecords) break;
      if (pageNum < maxPages) await new Promise((res) => setTimeout(res, delayMs));
      continue;
    }

    if (!currentUrl || seenUrls.has(currentUrl)) break;
    seenUrls.add(currentUrl);

    const page = await loadPageHtml(currentUrl, normalized, runCtx);
    const extracted = extractListingRecords(page.html, normalized, currentUrl, String(entry?.name || ""));
    let addedThisPage = 0;

    for (const item of extracted.items) {
      if (!item.valid) continue;
      const jobUrl = String(item.job.url || "").trim();
      if (!jobUrl || seenJobUrls.has(jobUrl)) continue;
      seenJobUrls.add(jobUrl);
      addedThisPage++;

      results.push(item.job);
      if (Object.keys(item.custom).length > 0) {
        customArtifacts.push({
          runId,
          portalId,
          schemaVersion: normalized.version,
          schemaHash,
          jobUrl,
          values: item.custom,
        });
      }

      if (results.length >= maxRecords) break;
    }

    // Early-stop when the page yields no items or only duplicate URLs
    if (extracted.items.length === 0 || addedThisPage === 0) break;
    if (results.length >= maxRecords) break;
    if (normalized.pagination?.strategy === "next_link" && pageNum < maxPages) {
      const nextUrl = extractNextPageUrl(page.html, normalized.pagination, currentUrl);
      if (!nextUrl || seenUrls.has(nextUrl)) break;
      currentUrl = nextUrl;
      await new Promise((r) => setTimeout(r, delayMs));
    } else if ((normalized.pagination?.strategy === "page_parameter" || normalized.pagination?.strategy === "page_path") && pageNum < maxPages) {
      const nextUrl = buildPaginationUrl(currentUrl, normalized.pagination, pageNum + 1);
      if (!nextUrl || seenUrls.has(nextUrl)) break;
      currentUrl = nextUrl;
      await new Promise((r) => setTimeout(r, delayMs));
    } else {
      break;
    }
  }

  // Optional bounded detail page enrichment
  if (normalized.detail?.enabled && Object.keys(normalized.detail.fields || {}).length > 0) {
    const maxDetail = Math.min(
      Number(normalized.detail.max_pages) || 30,
      Number(normalized.limits?.max_detail_pages) || 30
    );
    for (let i = 0; i < Math.min(results.length, maxDetail); i++) {
      const job = results[i];
      try {
        const detailPage = await loadPageHtml(String(job.url), normalized, runCtx, { isDetail: true });
        for (const [key, def] of Object.entries(normalized.detail.fields)) {
          const valRes = extractFieldValue(detailPage.html, def, String(job.url));
          if (valRes.status === "matched" && valRes.value !== "") {
            const target = String(def?.target || "custom");
            if (target === "custom") {
              customArtifacts.push({
                runId,
                portalId,
                schemaVersion: normalized.version,
                schemaHash,
                jobUrl: String(job.url),
                values: { [key]: valRes.value },
              });
            } else {
              job[target] = valRes.value;
            }
          }
        }
        if (i < maxDetail - 1) {
          await new Promise((r) => setTimeout(r, delayMs));
        }
      } catch (detailErr) {
        if (onError) {
          try {
            await onError({
              module: "extraction-runner",
              operation: "detail_fetch",
              portalId,
              runId,
              url: String(job.url),
              errorCode: detailErr?.code || "EXTRACTION_ENGINE_FAILURE",
              message: detailErr instanceof Error ? detailErr.message : String(detailErr),
              severity: "warning",
            });
          } catch {}
        }
      }
    }
  }

  } finally {
    if (ownsPwSession) {
      await pwSession.close();
    }
  }

  if (customArtifacts.length > 0 && dataRoot) {
    try {
      appendCustomArtifact(dataRoot, runId, customArtifacts);
    } catch (artErr) {
      if (onError) {
        try {
          await onError({
            module: "extraction-runner",
            operation: "artifact_write",
            portalId,
            runId,
            errorCode: "PIPELINE_INSERT_FAILED",
            message: artErr instanceof Error ? artErr.message : String(artErr),
            severity: "error",
          });
        } catch {}
      }
    }
  }

  return results;
}
