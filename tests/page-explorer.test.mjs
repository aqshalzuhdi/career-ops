import test from "node:test";
import assert from "node:assert/strict";
import { createExplorerGraph, exploreActionTransition } from "../lib/extraction/page-explorer.mjs";

const HOME_REPORT = {
  analysisId: "page_home",
  page: {
    url: "https://example.com/careers",
    title: "Careers Home",
    pageType: "landing",
    confidence: 0.8,
    accessStatus: "accessible",
  },
};

test("exploreActionTransition navigates to Page B and builds Page Map edge", async () => {
  const graph = createExplorerGraph(HOME_REPORT);
  const res = await exploreActionTransition({
    graph,
    action: {
      actionId: "act_openings",
      kind: "link",
      label: "View Openings",
      href: "https://example.com/careers/jobs",
      classification: "safe_navigation",
    },
    analyzeFn: async ({ startUrl }) => ({
      analysisId: "page_jobs",
      page: { url: startUrl, title: "Open Jobs", pageType: "listing", confidence: 0.92, accessStatus: "accessible" },
    }),
  });
  assert.equal(res.revisited, false);
  assert.equal(res.graph.nodes.length, 2);
  assert.equal(res.graph.edges.length, 1);
  assert.equal(res.graph.edges[0].fromPageId, "page_home");
  assert.equal(res.graph.edges[0].toPageId, "page_jobs");
});

test("exploreActionTransition blocks destructive/apply actions and unconfirmed cross-origin links", async () => {
  const graph = createExplorerGraph(HOME_REPORT);
  await assert.rejects(
    () =>
      exploreActionTransition({
        graph,
        action: { actionId: "act_apply", label: "Apply Now", href: "https://example.com/apply", classification: "blocked", reason: "Blocked." },
      }),
    (err) => err.code === "NAVIGATION_ACTION_BLOCKED"
  );

  await assert.rejects(
    () =>
      exploreActionTransition({
        graph,
        action: { actionId: "act_ext", label: "External Board", href: "https://other.example/jobs", classification: "safe_navigation" },
      }),
    (err) => err.code === "NAVIGATION_CROSS_ORIGIN_BLOCKED"
  );
});

test("exploreActionTransition detects already visited URL instead of looping", async () => {
  const graph = createExplorerGraph(HOME_REPORT);
  const res = await exploreActionTransition({
    graph,
    action: { actionId: "act_loop", label: "Home", href: "https://example.com/careers", classification: "safe_navigation" },
  });
  assert.equal(res.revisited, true);
  assert.equal(res.graph.nodes.length, 1);
  assert.equal(res.graph.edges.length, 0);
});
