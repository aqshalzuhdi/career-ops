import test from "node:test";
import assert from "node:assert/strict";
import { generateSchemaDraft } from "../lib/extraction/schema-generator.mjs";

const SAMPLE_REPORT = {
  page: { url: "https://example.com/careers", title: "Careers" },
  candidateContainers: [{ suggestedSelector: "article.job-card", matchCount: 3, confidence: 0.9 }],
  candidateFields: [
    { key: "title", label: "Job Title", selector: "article.job-card h3", dataType: "string", suggestedTarget: "title" },
    { key: "job_url", label: "Job URL", selector: "article.job-card a[href]", dataType: "url", suggestedTarget: "url" },
    { key: "salary", label: "Salary", selector: ".salary", dataType: "string", suggestedTarget: "custom" },
  ],
  actions: [
    {
      actionId: "act_next",
      category: "pagination",
      classification: "safe_navigation",
      locator: { css: "a.next-page" },
    },
  ],
};

test("generateSchemaDraft builds validated listing schema with relative selectors, pagination, and nav steps", () => {
  const result = generateSchemaDraft({
    report: SAMPLE_REPORT,
    navigationEdges: [{ fromPageId: "home", toPageId: "jobs", actionKind: "link", actionLabel: "Open Jobs" }],
    engine: "auto",
  });
  assert.equal(result.schema.listing.item_selector, "article.job-card");
  assert.equal(result.schema.listing.fields.title.selector, "h3");
  assert.equal(result.schema.listing.fields.job_url.strategy, "attribute");
  assert.equal(result.schema.listing.fields.salary.target, "custom");
  assert.equal(result.schema.pagination.strategy, "next_link");
  assert.equal(result.schema.pagination.selector, "a.next-page");
  assert.equal(result.schema.navigation.steps.length, 1);
  assert.equal(result.warnings.length, 0);
  assert.equal(result.validation.valid, true);
});

test("generateSchemaDraft respects selectedFieldKeys and warns when title or url missing", () => {
  const result = generateSchemaDraft({
    report: SAMPLE_REPORT,
    selectedFieldKeys: ["salary"],
  });
  assert.deepEqual(Object.keys(result.schema.listing.fields), ["salary"]);
  assert.ok(result.warnings.some((w) => w.includes("title")));
  assert.ok(result.warnings.some((w) => w.includes("URL")));
});
