/**
 * Phase 2 Interactive Page Explorer & Page Map builder (PRD-TDD-CS-002 v3.0).
 * Reuses analyzePortalUrl and validateExtractionUrl. Enforces safe-action policy,
 * origin checks, loop prevention, and bounded session limits.
 */

import { validateExtractionUrl } from "./extraction-runner.mjs";
import { analyzePortalUrl } from "./url-analyzer.mjs";

export const DEFAULT_EXPLORER_LIMITS = {
  maxPages: 10,
  maxDepth: 3,
  maxActions: 20,
};

export function createExplorerGraph(initialReport) {
  const page = initialReport?.page || {};
  const pageId = initialReport?.analysisId || `page_${Date.now()}`;
  return {
    startUrl: String(page.url || page.requestedUrl || ""),
    currentPageId: pageId,
    nodes: [
      {
        pageId,
        depth: 0,
        url: String(page.url || page.requestedUrl || ""),
        title: String(page.title || ""),
        pageType: String(page.pageType || "unknown"),
        confidence: Number(page.confidence || 0),
        accessStatus: String(page.accessStatus || "accessible"),
        report: initialReport,
      },
    ],
    edges: [],
  };
}

export async function exploreActionTransition({
  graph,
  action,
  allowCrossOrigin = false,
  limits = DEFAULT_EXPLORER_LIMITS,
  engine = "auto",
  analyzeFn = analyzePortalUrl,
} = {}) {
  if (!graph || !Array.isArray(graph.nodes) || graph.nodes.length === 0) {
    const err = new Error("Explorer graph is empty.");
    err.code = "EXPLORER_INVALID_GRAPH";
    throw err;
  }
  if (!action || typeof action !== "object") {
    const err = new Error("Action candidate is required.");
    err.code = "NAVIGATION_ACTION_NOT_FOUND";
    throw err;
  }
  if (action.classification === "blocked") {
    const err = new Error(action.reason || "Blocked action cannot be executed.");
    err.code = "NAVIGATION_ACTION_BLOCKED";
    throw err;
  }
  if (action.classification === "requires_review" && !allowCrossOrigin) {
    const err = new Error(action.reason || "Action requires explicit confirmation before execution.");
    err.code = "NAVIGATION_CONFIRMATION_REQUIRED";
    throw err;
  }
  if (graph.edges.length >= Number(limits.maxActions || DEFAULT_EXPLORER_LIMITS.maxActions)) {
    const err = new Error("Maximum explorer action limit reached.");
    err.code = "EXPLORER_ACTION_LIMIT";
    throw err;
  }

  const currentNode = graph.nodes.find((n) => n.pageId === graph.currentPageId) || graph.nodes[0];
  if (currentNode.depth >= Number(limits.maxDepth || DEFAULT_EXPLORER_LIMITS.maxDepth)) {
    const err = new Error("Maximum exploration depth reached.");
    err.code = "EXPLORER_DEPTH_LIMIT";
    throw err;
  }

  const targetUrl = String(action.href || "").trim();
  if (!targetUrl) {
    const err = new Error("Action does not have a navigable URL target.");
    err.code = "NAVIGATION_TRANSITION_FAILED";
    throw err;
  }

  const check = validateExtractionUrl(targetUrl);
  if (!check.ok) {
    const err = new Error(check.error || "Invalid destination URL.");
    err.code = "SOURCE_URL_INVALID";
    throw err;
  }

  let currentOrigin = "";
  let targetOrigin = "";
  try {
    currentOrigin = new URL(currentNode.url).origin;
    targetOrigin = new URL(check.url).origin;
  } catch {
    // handled by validateExtractionUrl above
  }
  if (currentOrigin && targetOrigin && currentOrigin !== targetOrigin && !allowCrossOrigin) {
    const err = new Error("Cross-origin navigation requires explicit confirmation.");
    err.code = "NAVIGATION_CROSS_ORIGIN_BLOCKED";
    throw err;
  }

  const existing = graph.nodes.find((n) => n.url === check.url);
  if (existing) {
    return {
      graph: { ...graph, currentPageId: existing.pageId },
      node: existing,
      revisited: true,
    };
  }

  if (graph.nodes.length >= Number(limits.maxPages || DEFAULT_EXPLORER_LIMITS.maxPages)) {
    const err = new Error("Maximum analyzed pages limit reached.");
    err.code = "EXPLORER_PAGE_LIMIT";
    throw err;
  }

  const nextReport = await analyzeFn({ startUrl: check.url, engine });
  const nextPage = nextReport?.page || {};
  const nextId = nextReport?.analysisId || `page_${Date.now()}`;
  const nextNode = {
    pageId: nextId,
    depth: currentNode.depth + 1,
    url: String(nextPage.url || check.url),
    title: String(nextPage.title || ""),
    pageType: String(nextPage.pageType || "unknown"),
    confidence: Number(nextPage.confidence || 0),
    accessStatus: String(nextPage.accessStatus || "accessible"),
    report: nextReport,
  };
  const edge = {
    fromPageId: currentNode.pageId,
    toPageId: nextId,
    actionId: String(action.actionId || ""),
    actionLabel: String(action.label || targetUrl),
    actionKind: String(action.kind || "link"),
    approvedAt: new Date().toISOString(),
  };

  return {
    graph: {
      ...graph,
      currentPageId: nextId,
      nodes: [...graph.nodes, nextNode],
      edges: [...graph.edges, edge],
    },
    node: nextNode,
    edge,
    revisited: false,
  };
}
