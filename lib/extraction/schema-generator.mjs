/**
 * Phase 3 Schema Draft Generator (PRD-TDD-CS-002 v3.0).
 * Converts URL analysis report + optional Page Map into an editable, validated
 * extraction schema draft without saving or modifying portals.yml.
 */

import { validateExtractionSchema } from "./schema-validator.mjs";

const STANDARD_TARGETS = new Set([
  "title",
  "url",
  "company",
  "location",
  "locations",
  "description",
  "postedAt",
  "employmentType",
  "workplaceType",
  "country",
]);

function normalizeFieldType(dataType) {
  const t = String(dataType || "string").toLowerCase();
  if (["string", "number", "boolean", "date", "url", "array", "object"].includes(t)) return t;
  return "string";
}

function makeRelativeSelector(fullSelector, containerSelector) {
  const sel = String(fullSelector || "").trim();
  const cont = String(containerSelector || "").trim();
  if (!sel) return "";
  if (cont && sel.startsWith(cont + " ")) {
    return sel.slice(cont.length + 1).trim();
  }
  return sel;
}

export function generateSchemaDraft({
  report,
  navigationEdges = [],
  selectedContainerSelector,
  selectedFieldKeys,
  engine = "auto",
  limits,
} = {}) {
  const page = report?.page || {};
  const targetUrl = String(page.url || page.requestedUrl || "").trim();
  const containers = Array.isArray(report?.candidateContainers) ? report.candidateContainers : [];
  const candidateFields = Array.isArray(report?.candidateFields) ? report.candidateFields : [];
  const actions = Array.isArray(report?.actions) ? report.actions : [];

  const chosenContainer =
    containers.find((c) => c.suggestedSelector === selectedContainerSelector) ||
    containers[0] ||
    null;
  const itemSelector = String(selectedContainerSelector || chosenContainer?.suggestedSelector || ".job-card").trim();

  const keyFilter = Array.isArray(selectedFieldKeys) && selectedFieldKeys.length > 0
    ? new Set(selectedFieldKeys.map((k) => String(k)))
    : null;

  const fields = {};
  const warnings = [];
  const unresolved = [];

  for (const f of candidateFields) {
    const key = String(f.key || "").trim();
    if (!key) continue;
    if (keyFilter && !keyFilter.has(key)) continue;

    const rawTarget = String(f.suggestedTarget || "custom").trim();
    const target = STANDARD_TARGETS.has(rawTarget) ? rawTarget : "custom";
    const dataType = normalizeFieldType(f.dataType);
    const relSelector = makeRelativeSelector(f.selector, itemSelector);
    if (!relSelector) {
      unresolved.push(key);
      continue;
    }

    fields[key] = {
      label: String(f.label || key),
      selector: relSelector,
      strategy: dataType === "url" ? "attribute" : "text",
      ...(dataType === "url" ? { attribute: "href" } : {}),
      type: dataType,
      target,
      required: target === "title" || target === "url",
    };
  }

  if (!Object.values(fields).some((f) => f.target === "title")) {
    warnings.push("No title field mapped yet; please select or add a Job Title selector.");
  }
  if (!Object.values(fields).some((f) => f.target === "url")) {
    warnings.push("No job URL field mapped yet; please select or add a Job URL selector.");
  }

  const nextAction = actions.find(
    (a) => a.category === "pagination" && a.classification === "safe_navigation" && a.locator?.css
  );
  const pagination = nextAction
    ? { strategy: "next_link", selector: String(nextAction.locator.css), max_pages: 5 }
    : { strategy: "none", max_pages: 1 };

  const safeLimits = {
    max_records: Number(limits?.max_records || 50),
    max_detail_pages: Number(limits?.max_detail_pages || 10),
    request_delay_ms: Number(limits?.request_delay_ms || 1500),
    timeout_ms: Number(limits?.timeout_ms || 25000),
    concurrency: Number(limits?.concurrency || 1),
  };

  const normalizedEngine = ["auto", "http", "playwright"].includes(String(engine || "auto"))
    ? String(engine || "auto")
    : "auto";

  const schema = {
    version: 1,
    mode: "schema",
    engine: normalizedEngine,
    listing: {
      url: targetUrl,
      item_selector: itemSelector,
      fields,
    },
    detail: {
      enabled: false,
      max_pages: safeLimits.max_detail_pages,
      fields: {},
    },
    pagination,
    limits: safeLimits,
    ...(Array.isArray(navigationEdges) && navigationEdges.length > 0
      ? {
          navigation: {
            steps: navigationEdges.map((edge, idx) => ({
              id: `step_${idx + 1}`,
              from: String(edge.fromPageId || ""),
              to: String(edge.toPageId || ""),
              action: String(edge.actionKind || "link"),
              label: String(edge.actionLabel || ""),
            })),
          },
        }
      : {}),
  };

  const validation = validateExtractionSchema(schema, { fallbackUrl: targetUrl });
  return {
    schema,
    validation,
    warnings,
    unresolved,
  };
}
