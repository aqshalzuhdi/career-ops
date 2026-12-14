import { mapRouteToPermission } from "@/lib/auth-rbac";
import webPkg from "../../package.json";

export type HttpMethod = "get" | "post" | "put" | "patch" | "delete";

export type OpenApiParam = {
  name: string;
  in: "query" | "path";
  required?: boolean;
  description: string;
  example?: string;
  schema: { type: string; default?: string | number | boolean };
};

export type OpenApiOperation = {
  tags: string[];
  summary: string;
  description: string;
  operationId: string;
  parameters?: OpenApiParam[];
  requestBody?: {
    required?: boolean;
    content: {
      "application/json": {
        schema: Record<string, unknown>;
        example?: unknown;
      };
    };
  };
  responses: Record<string, { description: string }>;
  "x-permission"?: string | null;
};

type EndpointSeed = {
  path: string;
  method: HttpMethod;
  tag: string;
  summary: string;
  description: string;
  parameters?: OpenApiParam[];
  exampleBody?: Record<string, unknown>;
};

const ENDPOINTS: EndpointSeed[] = [
  {
    path: "/api/auth/login",
    method: "post",
    tag: "Auth",
    summary: "Sign in with username and password",
    description: "Authenticates a user and sets the cops_sid HTTP-only session cookie.",
    exampleBody: { username: "admin", password: "your-password" },
  },
  {
    path: "/api/auth/logout",
    method: "post",
    tag: "Auth",
    summary: "Sign out current session",
    description: "Invalidates the active cops_sid session and records a logout activity log entry.",
  },
  {
    path: "/api/auth/me",
    method: "get",
    tag: "Auth",
    summary: "Get current authenticated user",
    description: "Returns the authenticated user profile, role, and resolved RBAC permissions.",
  },
  {
    path: "/api/auth/password",
    method: "post",
    tag: "Auth",
    summary: "Change current user password",
    description: "Updates the authenticated user password after verifying the current password.",
    exampleBody: { currentPassword: "old-password", newPassword: "new-password" },
  },
  {
    path: "/api/auth/register",
    method: "post",
    tag: "Auth",
    summary: "Register a new account",
    description: "Creates a new user account when self-registration is enabled in Master Settings.",
    exampleBody: { username: "newuser", displayName: "New User", password: "password123" },
  },
  {
    path: "/api/admin/users",
    method: "get",
    tag: "Admin",
    summary: "List all users and capabilities",
    description: "Returns user accounts, role options, workspace stats, and caller user-management capabilities.",
  },
  {
    path: "/api/admin/users",
    method: "post",
    tag: "Admin",
    summary: "Create, update, toggle, or delete a user",
    description: "Performs administrative user actions: create, edit, setRole, setActive, or delete.",
    exampleBody: { action: "create", username: "operator1", displayName: "Operator One", password: "password123", role: "operator" },
  },
  {
    path: "/api/admin/roles",
    method: "get",
    tag: "Admin",
    summary: "List RBAC roles and permissions",
    description: "Returns system and custom roles, built-in permissions, custom ACL permissions, and role capabilities.",
  },
  {
    path: "/api/admin/roles",
    method: "post",
    tag: "Admin",
    summary: "Manage roles and custom permissions",
    description: "Creates, updates, or deletes RBAC roles and custom ACL permission keys.",
    exampleBody: { action: "create", id: "reviewer", name: "Reviewer", description: "Read-only pipeline reviewer", permissions: ["tab_dashboard", "tab_pipeline"] },
  },
  {
    path: "/api/admin/settings",
    method: "get",
    tag: "Admin",
    summary: "Read master AI and system settings",
    description: "Returns global AI providers, model catalog, default provider/model, registration flag, and agent limits.",
  },
  {
    path: "/api/admin/settings",
    method: "post",
    tag: "Admin",
    summary: "Update master AI and system settings",
    description: "Updates global settings, AI providers, or AI model entries in .ui-master-config.json.",
    exampleBody: { defaultProvider: "gemini", defaultModel: "gemini-2.5-flash", allowRegistration: false, maxAgentSteps: 16 },
  },
  {
    path: "/api/admin/logs",
    method: "get",
    tag: "Admin",
    summary: "Read traffic and activity logs",
    description: "Returns recent authentication, RBAC, and API activity log entries in reverse chronological order.",
    parameters: [
      { name: "limit", in: "query", required: false, description: "Max entries to return (1-1000)", example: "150", schema: { type: "integer", default: 200 } },
    ],
  },
  {
    path: "/api/admin/logs",
    method: "delete",
    tag: "Admin",
    summary: "Clear traffic and activity logs",
    description: "Truncates .ui-traffic.log and writes an audit entry for the clear operation.",
  },
  {
    path: "/api/docs/openapi.json",
    method: "get",
    tag: "Admin",
    summary: "Get OpenAPI 3.1.0 specification",
    description: "Returns the live OpenAPI 3.1.0 JSON document for all career-ops API endpoints.",
  },
  {
    path: "/api/application-kit",
    method: "get",
    tag: "Workspace",
    summary: "List saved application kits",
    description: "Returns all saved application kits from data/application-kits sorted newest-first.",
  },
  {
    path: "/api/application-kit",
    method: "post",
    tag: "Workspace",
    summary: "Generate a tailored application kit",
    description: "Generates tailored CV, cover letter, outreach messages, answers, match score, and PDFs from a job description.",
    exampleBody: { jobDescription: "Senior Backend Engineer...", formQuestions: "", cliId: "direct-api" },
  },
  {
    path: "/api/application-kit",
    method: "patch",
    tag: "Workspace",
    summary: "Sync application kit to pipeline or mark applied",
    description: "Updates a saved kit and syncs report, job description archive, and tracker row (action: pipeline or apply).",
    exampleBody: { id: "2026-12-14t00-00-00-000z-company", action: "pipeline" },
  },
  {
    path: "/api/workspace/reset",
    method: "post",
    tag: "Workspace",
    summary: "Reset workspace state",
    description: "Resets temporary workspace data for the active user.",
  },
  {
    path: "/api/jd/extract",
    method: "post",
    tag: "Workspace",
    summary: "Extract job description from URL",
    description: "Fetches and extracts structured job posting text from a target URL.",
    exampleBody: { url: "https://example.com/jobs/123" },
  },
  {
    path: "/api/pipeline",
    method: "get",
    tag: "Pipeline",
    summary: "List pipeline applications",
    description: "Returns parsed applications from the user's pipeline tracker.",
  },
  {
    path: "/api/pipeline/capture",
    method: "post",
    tag: "Pipeline",
    summary: "Capture job posting into pipeline",
    description: "Saves a job posting capture directly into the user's pipeline.",
    exampleBody: { company: "Acme Corp", role: "Backend Engineer", url: "https://example.com/job" },
  },
  {
    path: "/api/status",
    method: "post",
    tag: "Pipeline",
    summary: "Update application tracker status",
    description: "Runs set-status to transition an application row to a new status.",
    exampleBody: { row: 1, status: "Applied", date: "2026-12-14" },
  },
  {
    path: "/api/tracker/delete",
    method: "post",
    tag: "Pipeline",
    summary: "Delete a tracker row",
    description: "Removes an application row and associated records from the tracker.",
    exampleBody: { row: 1 },
  },
  {
    path: "/api/followups",
    method: "get",
    tag: "Pipeline",
    summary: "List follow-up reminders",
    description: "Returns scheduled and overdue follow-up items for active applications.",
  },
  {
    path: "/api/followups/cadence",
    method: "get",
    tag: "Pipeline",
    summary: "Get follow-up cadence settings",
    description: "Returns configured follow-up cadence intervals.",
  },
  {
    path: "/api/followups/cadence",
    method: "post",
    tag: "Pipeline",
    summary: "Update follow-up cadence settings",
    description: "Saves custom follow-up cadence intervals.",
    exampleBody: { days: [3, 7, 14] },
  },
  {
    path: "/api/followups/log",
    method: "post",
    tag: "Pipeline",
    summary: "Log a sent follow-up",
    description: "Records a completed follow-up action for an application.",
    exampleBody: { id: "1", note: "Sent email follow-up" },
  },
  {
    path: "/api/followups/log",
    method: "delete",
    tag: "Pipeline",
    summary: "Delete a follow-up log entry",
    description: "Removes a logged follow-up entry.",
    exampleBody: { id: "1" },
  },
  {
    path: "/api/followups/override",
    method: "post",
    tag: "Pipeline",
    summary: "Override next follow-up date",
    description: "Sets a custom follow-up date override for an application.",
    exampleBody: { id: "1", date: "2026-12-20" },
  },
  {
    path: "/api/followups/override",
    method: "delete",
    tag: "Pipeline",
    summary: "Clear follow-up date override",
    description: "Clears a custom follow-up date override.",
    exampleBody: { id: "1" },
  },
  {
    path: "/api/followups/seed",
    method: "post",
    tag: "Pipeline",
    summary: "Seed follow-up schedule",
    description: "Initializes follow-up schedules for tracked applications.",
  },
  {
    path: "/api/answers",
    method: "get",
    tag: "Pipeline",
    summary: "Get application Q&A answers",
    description: "Returns saved application question answers.",
    parameters: [
      { name: "n", in: "query", required: false, description: "Application row number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/answers",
    method: "post",
    tag: "Pipeline",
    summary: "Save application Q&A answers",
    description: "Persists edited application question answers.",
    exampleBody: { n: "1", answers: [] },
  },
  {
    path: "/api/apply/session",
    method: "post",
    tag: "Pipeline",
    summary: "Start browser apply session",
    description: "Opens an interactive browser session for filling an application form.",
    exampleBody: { n: "1" },
  },
  {
    path: "/api/apply/prefill",
    method: "post",
    tag: "Pipeline",
    summary: "Prefill application form fields",
    description: "Extracts form fields and suggests values from candidate profile and CV.",
    exampleBody: { n: "1" },
  },
  {
    path: "/api/apply/fill",
    method: "post",
    tag: "Pipeline",
    summary: "Fill form fields in browser",
    description: "Fills matched form fields in the active browser apply session.",
    exampleBody: { n: "1", fields: {} },
  },
  {
    path: "/api/apply/drive",
    method: "post",
    tag: "Pipeline",
    summary: "Control active apply browser step",
    description: "Executes navigation or form steps in the browser apply session.",
  },
  {
    path: "/api/apply/close",
    method: "post",
    tag: "Pipeline",
    summary: "Close browser apply session",
    description: "Closes the active browser apply session cleanly.",
  },
  {
    path: "/api/company-history",
    method: "get",
    tag: "Pipeline",
    summary: "Get company application history",
    description: "Returns prior applications and notes for a company.",
    parameters: [
      { name: "company", in: "query", required: true, description: "Company name", example: "Acme", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/patterns",
    method: "get",
    tag: "Pipeline",
    summary: "Get pipeline outcome patterns",
    description: "Analyzes application outcomes across scores, archetypes, and statuses.",
  },
  {
    path: "/api/quiet-companies",
    method: "get",
    tag: "Pipeline",
    summary: "List quiet companies",
    description: "Returns companies with no response after extended time.",
  },
  {
    path: "/api/report/shape",
    method: "get",
    tag: "Pipeline",
    summary: "Inspect report structure",
    description: "Validates report sections and Machine Summary structure.",
    parameters: [
      { name: "n", in: "query", required: true, description: "Report number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/role-change-radar",
    method: "post",
    tag: "Pipeline",
    summary: "Check role change radar",
    description: "Detects changes in role requirements or posting details.",
    exampleBody: { id: "1", company: "Acme", title: "Engineer" },
  },
  {
    path: "/api/prep-progress",
    method: "get",
    tag: "Pipeline",
    summary: "Get interview prep checklist progress",
    description: "Returns completion state for interview preparation tasks.",
  },
  {
    path: "/api/prep-progress",
    method: "put",
    tag: "Pipeline",
    summary: "Update interview prep checklist progress",
    description: "Saves completion state for interview preparation tasks.",
    exampleBody: { id: "1", completed: [] },
  },
  {
    path: "/api/inbox/skip",
    method: "post",
    tag: "Pipeline",
    summary: "Skip an inbox job item",
    description: "Marks a discovered job posting as skipped.",
    exampleBody: { url: "https://example.com/job" },
  },
  {
    path: "/api/cv",
    method: "get",
    tag: "CV & PDF",
    summary: "Read master cv.md",
    description: "Returns the raw Markdown content of the user's cv.md.",
  },
  {
    path: "/api/cv",
    method: "post",
    tag: "CV & PDF",
    summary: "Save master cv.md",
    description: "Writes updated Markdown content to the user's cv.md.",
    exampleBody: { content: "# Candidate Name\n..." },
  },
  {
    path: "/api/cv/ingest",
    method: "post",
    tag: "CV & PDF",
    summary: "Ingest uploaded CV file",
    description: "Parses an uploaded PDF or DOCX resume into structured cv.md.",
  },
  {
    path: "/api/cv-pdf",
    method: "get",
    tag: "CV & PDF",
    summary: "Download or view tailored CV PDF",
    description: "Streams the generated tailored CV PDF for an application or file path.",
    parameters: [
      { name: "application", in: "query", required: false, description: "Application number", example: "1", schema: { type: "string" } },
      { name: "company", in: "query", required: false, description: "Company name fallback", example: "Acme", schema: { type: "string" } },
      { name: "file", in: "query", required: false, description: "Relative output PDF path", example: "", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cover-pdf",
    method: "get",
    tag: "CV & PDF",
    summary: "Download or view cover letter PDF",
    description: "Streams the generated cover letter PDF for an application or file path.",
    parameters: [
      { name: "application", in: "query", required: false, description: "Application number", example: "1", schema: { type: "string" } },
      { name: "file", in: "query", required: false, description: "Relative output PDF path", example: "", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cv-reveal",
    method: "post",
    tag: "CV & PDF",
    summary: "Locate CV file path",
    description: "Resolves the disk path of a generated CV artifact.",
    exampleBody: { application: "1" },
  },
  {
    path: "/api/cv-studio/{n}",
    method: "get",
    tag: "CV & PDF",
    summary: "Load CV Studio state for application",
    description: "Returns tailored CV HTML/JSON payload and reference JD/report for row n.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cv-studio/{n}",
    method: "put",
    tag: "CV & PDF",
    summary: "Save CV Studio edits",
    description: "Saves edited tailored CV content without re-rendering PDF.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
    exampleBody: { payload: {} },
  },
  {
    path: "/api/cv-studio/{n}",
    method: "post",
    tag: "CV & PDF",
    summary: "Render CV Studio PDF",
    description: "Re-renders the tailored CV PDF from the current CV Studio payload.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/cv-studio/{n}/rewrite",
    method: "post",
    tag: "CV & PDF",
    summary: "AI rewrite a CV Studio section",
    description: "Uses AI to rewrite a targeted CV section grounded in cv.md and the job description.",
    parameters: [
      { name: "n", in: "path", required: true, description: "Application number", example: "1", schema: { type: "string" } },
    ],
    exampleBody: { section: "summary", instruction: "Emphasize distributed systems" },
  },
  {
    path: "/api/pdf-ready",
    method: "post",
    tag: "CV & PDF",
    summary: "Mark PDF ready in tracker",
    description: "Updates the tracker PDF readiness indicator for a report number.",
    exampleBody: { reportNum: 1 },
  },
  {
    path: "/api/keyword-match",
    method: "get",
    tag: "CV & PDF",
    summary: "Compute CV to JD keyword coverage",
    description: "Compares keywords between the archived JD and candidate CV.",
    parameters: [
      { name: "reportId", in: "query", required: true, description: "Report ID", example: "1", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/documents",
    method: "get",
    tag: "CV & PDF",
    summary: "List user documents",
    description: "Lists Markdown and PDF documents in the user's workspace.",
  },
  {
    path: "/api/output",
    method: "get",
    tag: "CV & PDF",
    summary: "List generated output files",
    description: "Lists generated CV and cover letter PDFs in output/.",
  },
  {
    path: "/api/page-format",
    method: "get",
    tag: "CV & PDF",
    summary: "Get PDF page format setting",
    description: "Returns the configured page format (A4 or Letter).",
  },
  {
    path: "/api/page-format",
    method: "post",
    tag: "CV & PDF",
    summary: "Set PDF page format setting",
    description: "Updates the user's preferred PDF page format.",
    exampleBody: { format: "A4" },
  },
  {
    path: "/api/linkedin-import",
    method: "post",
    tag: "CV & PDF",
    summary: "Import LinkedIn profile export",
    description: "Parses LinkedIn export data into cv.md and profile fields.",
  },
  {
    path: "/api/explore",
    method: "post",
    tag: "Explore & AI",
    summary: "Run job exploration search",
    description: "Fetches or parses job listings from configured sources.",
    exampleBody: { query: "Backend Engineer" },
  },
  {
    path: "/api/explore/add",
    method: "post",
    tag: "Explore & AI",
    summary: "Add explored job to queue",
    description: "Adds a selected job posting to the evaluation queue.",
    exampleBody: { url: "https://example.com/job", company: "Acme", role: "Engineer" },
  },
  {
    path: "/api/explore/ai",
    method: "post",
    tag: "Explore & AI",
    summary: "AI-curated job discovery",
    description: "Uses AI and user personalization profile to recommend relevant roles and portals.",
  },
  {
    path: "/api/run",
    method: "post",
    tag: "Explore & AI",
    summary: "Run evaluation, tailored CV, or cover letter",
    description: "Starts a background worker job for evaluating a posting or generating tailored CV/cover artifacts.",
    exampleBody: { mode: "evaluate", url: "https://example.com/job" },
  },
  {
    path: "/api/runs/save",
    method: "post",
    tag: "Explore & AI",
    summary: "Persist worker run output",
    description: "Saves a completed evaluation report or CV artifact to disk.",
  },
  {
    path: "/api/assistant",
    method: "get",
    tag: "Explore & AI",
    summary: "Get assistant configuration and state",
    description: "Returns assistant availability and active context.",
  },
  {
    path: "/api/assistant",
    method: "post",
    tag: "Explore & AI",
    summary: "Send message to AI assistant",
    description: "Streams or returns an AI assistant response with optional tool calls.",
    exampleBody: { message: "Summarize my active pipeline" },
  },
  {
    path: "/api/assistant/chats",
    method: "get",
    tag: "Explore & AI",
    summary: "List saved assistant chats",
    description: "Returns saved assistant conversation threads.",
  },
  {
    path: "/api/assistant/chats",
    method: "put",
    tag: "Explore & AI",
    summary: "Save assistant chat thread",
    description: "Persists an assistant conversation thread.",
  },
  {
    path: "/api/assistant/chats",
    method: "delete",
    tag: "Explore & AI",
    summary: "Delete assistant chat thread",
    description: "Deletes a saved assistant conversation thread.",
  },
  {
    path: "/api/memory",
    method: "get",
    tag: "Explore & AI",
    summary: "Read profile memory notes",
    description: "Reads assistant-remembered facts from modes/_profile.md.",
  },
  {
    path: "/api/memory",
    method: "post",
    tag: "Explore & AI",
    summary: "Append a profile memory note",
    description: "Saves a durable preference or fact into modes/_profile.md.",
    exampleBody: { fact: "Prefer remote backend roles in APAC" },
  },
  {
    path: "/api/ai-usage",
    method: "get",
    tag: "Explore & AI",
    summary: "Get AI token usage ledger",
    description: "Returns recorded AI token and request usage statistics for the active user.",
  },
  {
    path: "/api/usage",
    method: "get",
    tag: "Explore & AI",
    summary: "Get usage meter summary",
    description: "Returns current usage summary for the sidebar meter.",
  },
  {
    path: "/api/upskill",
    method: "get",
    tag: "Explore & AI",
    summary: "Get skill gap recommendations",
    description: "Aggregates recurring skill gaps across evaluated pipeline reports.",
  },
  {
    path: "/api/portals",
    method: "get",
    tag: "Portals & Scans",
    summary: "List configured job portals",
    description: "Returns tracked career portals and scan metadata from portals.yml.",
  },
  {
    path: "/api/portals",
    method: "post",
    tag: "Portals & Scans",
    summary: "Add or update job portals",
    description: "Updates portals.yml entries for automated scanning.",
    exampleBody: { portals: [] },
  },
  {
    path: "/api/portals/scan",
    method: "post",
    tag: "Portals & Scans",
    summary: "Trigger portal scan",
    description: "Scans configured portals for new job postings.",
  },
  {
    path: "/api/portals/verify",
    method: "get",
    tag: "Portals & Scans",
    summary: "Verify portal connectivity",
    description: "Checks reachability and adapter compatibility for a portal URL.",
    parameters: [
      { name: "url", in: "query", required: true, description: "Portal URL", example: "https://boards.greenhouse.io/acme", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduled-jobs",
    method: "get",
    tag: "Portals & Scans",
    summary: "List scheduled scan jobs",
    description: "Returns configured recurring scan schedules.",
  },
  {
    path: "/api/scheduled-jobs",
    method: "post",
    tag: "Portals & Scans",
    summary: "Create scheduled scan job",
    description: "Creates a new recurring portal scan job.",
    exampleBody: { name: "Daily Scan", cron: "0 9 * * *", enabled: true },
  },
  {
    path: "/api/scheduled-jobs/{id}",
    method: "patch",
    tag: "Portals & Scans",
    summary: "Update scheduled scan job",
    description: "Updates schedule parameters or enabled state for a scheduled job.",
    parameters: [
      { name: "id", in: "path", required: true, description: "Scheduled job ID", example: "daily-scan", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduled-jobs/{id}",
    method: "delete",
    tag: "Portals & Scans",
    summary: "Delete scheduled scan job",
    description: "Deletes a scheduled scan job by ID.",
    parameters: [
      { name: "id", in: "path", required: true, description: "Scheduled job ID", example: "daily-scan", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduled-jobs/{id}/run",
    method: "post",
    tag: "Portals & Scans",
    summary: "Run scheduled scan job now",
    description: "Executes a scheduled scan job immediately.",
    parameters: [
      { name: "id", in: "path", required: true, description: "Scheduled job ID", example: "daily-scan", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/scheduler",
    method: "get",
    tag: "Portals & Scans",
    summary: "Get scheduler status",
    description: "Returns external or internal scheduler status.",
  },
  {
    path: "/api/scheduler",
    method: "post",
    tag: "Portals & Scans",
    summary: "Control scheduler",
    description: "Starts or triggers the scheduler tick.",
  },
  {
    path: "/api/templates",
    method: "get",
    tag: "Templates & Files",
    summary: "List CV templates",
    description: "Returns built-in and user-customized HTML CV templates.",
  },
  {
    path: "/api/templates/file",
    method: "get",
    tag: "Templates & Files",
    summary: "Read a CV template file",
    description: "Returns the HTML source of a selected CV template.",
    parameters: [
      { name: "name", in: "query", required: true, description: "Template filename", example: "cv-template.html", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/templates/file",
    method: "put",
    tag: "Templates & Files",
    summary: "Update a CV template file",
    description: "Saves edits to a user CV template.",
    exampleBody: { name: "custom.html", content: "<!doctype html>..." },
  },
  {
    path: "/api/templates/default",
    method: "post",
    tag: "Templates & Files",
    summary: "Set default CV template",
    description: "Sets the active default CV template for the user.",
    exampleBody: { name: "cv-template.html" },
  },
  {
    path: "/api/templates/duplicate",
    method: "post",
    tag: "Templates & Files",
    summary: "Duplicate a CV template",
    description: "Creates a copy of an existing CV template.",
    exampleBody: { source: "cv-template.html", target: "custom-cv.html" },
  },
  {
    path: "/api/templates/rename",
    method: "post",
    tag: "Templates & Files",
    summary: "Rename a CV template",
    description: "Renames a user-owned CV template.",
    exampleBody: { from: "old.html", to: "new.html" },
  },
  {
    path: "/api/templates/delete",
    method: "post",
    tag: "Templates & Files",
    summary: "Delete a CV template",
    description: "Deletes a user-owned CV template.",
    exampleBody: { name: "old.html" },
  },
  {
    path: "/api/templates/preview",
    method: "get",
    tag: "Templates & Files",
    summary: "Preview a CV template",
    description: "Renders an HTML preview of a CV template with sample or user data.",
    parameters: [
      { name: "name", in: "query", required: false, description: "Template filename", example: "cv-template.html", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/fm",
    method: "get",
    tag: "Templates & Files",
    summary: "Browse workspace files",
    description: "Lists directory contents or reads file content in the file manager.",
    parameters: [
      { name: "path", in: "query", required: false, description: "Relative directory or file path", example: "", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/fm",
    method: "post",
    tag: "Templates & Files",
    summary: "Modify workspace files",
    description: "Creates, writes, renames, or deletes files in the file manager.",
    exampleBody: { action: "write", path: "notes.txt", content: "Hello" },
  },
  {
    path: "/api/logo",
    method: "get",
    tag: "Templates & Files",
    summary: "Fetch company logo proxy",
    description: "Returns a company logo image for pipeline cards.",
    parameters: [
      { name: "name", in: "query", required: true, description: "Company name", example: "Google", schema: { type: "string" } },
    ],
  },
  {
    path: "/api/personalization",
    method: "get",
    tag: "Setup & System",
    summary: "Read personalization status and values",
    description: "Reads modes/_profile.md section states and parsed values for all 9 structured sections.",
  },
  {
    path: "/api/personalization",
    method: "post",
    tag: "Setup & System",
    summary: "Save personalization sections",
    description: "Merges structured personalization sections into modes/_profile.md.",
    exampleBody: { locationPolicy: ["Remote Indonesia", "Onsite Jakarta"] },
  },
  {
    path: "/api/profile",
    method: "post",
    tag: "Setup & System",
    summary: "Update config/profile.yml",
    description: "Updates candidate contact, links, and preferences in config/profile.yml.",
    exampleBody: { name: "Candidate Name", email: "user@example.com" },
  },
  {
    path: "/api/setup/apikeys",
    method: "get",
    tag: "Setup & System",
    summary: "Get masked per-user API keys",
    description: "Returns configured status and masked previews for API keys in the user's .env.",
  },
  {
    path: "/api/setup/apikeys",
    method: "post",
    tag: "Setup & System",
    summary: "Save per-user API keys",
    description: "Writes API keys to the user's isolated .env file.",
    exampleBody: { GEMINI_API_KEY: "AIza..." },
  },
  {
    path: "/api/providers",
    method: "get",
    tag: "Setup & System",
    summary: "List configured AI providers",
    description: "Returns active AI providers available to the current user.",
  },
  {
    path: "/api/providers",
    method: "post",
    tag: "Setup & System",
    summary: "Save user AI provider",
    description: "Adds or updates a user-level AI provider configuration.",
  },
  {
    path: "/api/providers",
    method: "delete",
    tag: "Setup & System",
    summary: "Delete user AI provider",
    description: "Removes a user-level AI provider configuration.",
  },
  {
    path: "/api/models",
    method: "get",
    tag: "Setup & System",
    summary: "List configured AI models",
    description: "Returns available AI models across providers.",
  },
  {
    path: "/api/models",
    method: "post",
    tag: "Setup & System",
    summary: "Save user AI model override",
    description: "Saves per-feature AI model overrides.",
  },
  {
    path: "/api/models",
    method: "delete",
    tag: "Setup & System",
    summary: "Delete user AI model override",
    description: "Clears a per-feature AI model override.",
  },
  {
    path: "/api/clis",
    method: "get",
    tag: "Setup & System",
    summary: "List available AI CLIs",
    description: "Detects installed headless AI CLIs (claude, codex, gemini, opencode).",
  },
  {
    path: "/api/appearance",
    method: "get",
    tag: "Setup & System",
    summary: "Get UI appearance settings",
    description: "Returns font and layout preferences.",
  },
  {
    path: "/api/appearance",
    method: "put",
    tag: "Setup & System",
    summary: "Update UI appearance settings",
    description: "Saves font and layout preferences.",
  },
  {
    path: "/api/stats",
    method: "get",
    tag: "Setup & System",
    summary: "Get dashboard and analytics stats",
    description: "Returns pipeline KPIs, score distribution, and weekly activity.",
  },
  {
    path: "/api/whats-new",
    method: "get",
    tag: "Setup & System",
    summary: "Get recent portal discoveries",
    description: "Returns newly discovered postings not yet in the tracker.",
  },
  {
    path: "/api/doctor",
    method: "get",
    tag: "Setup & System",
    summary: "Run system health diagnostics",
    description: "Checks cv.md, profile.yml, _profile.md, portals.yml, and runtime dependencies.",
  },
  {
    path: "/api/version",
    method: "get",
    tag: "Setup & System",
    summary: "Get application version",
    description: "Returns the running career-ops web version.",
  },
];

export function buildOpenApiSpec(serverUrl = "") {
  const paths: Record<string, Record<string, OpenApiOperation>> = {};

  for (const ep of ENDPOINTS) {
    if (!paths[ep.path]) paths[ep.path] = {};
    const perm = mapRouteToPermission(ep.path.replace(/\{[^}]+\}/g, "1"));
    const operation: OpenApiOperation = {
      tags: [ep.tag],
      summary: ep.summary,
      description: ep.description,
      operationId: `${ep.method}_${ep.path.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "")}`,
      ...(ep.parameters ? { parameters: ep.parameters } : {}),
      ...(ep.exampleBody
        ? {
            requestBody: {
              required: true,
              content: {
                "application/json": {
                  schema: { type: "object" },
                  example: ep.exampleBody,
                },
              },
            },
          }
        : {}),
      responses: {
        "200": { description: "Successful response" },
        "400": { description: "Invalid request payload or parameters" },
        "401": { description: "Unauthenticated or invalid session" },
        "403": { description: "Forbidden by RBAC policy" },
        "500": { description: "Internal server error" },
      },
      "x-permission": perm,
    };
    paths[ep.path][ep.method] = operation;
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Career-Ops Web API",
      version: webPkg.version,
      description: "Interactive OpenAPI 3.1.0 documentation for aqshalzuhdi/career-ops multi-user web platform.",
    },
    servers: serverUrl ? [{ url: serverUrl, description: "Current host" }] : [{ url: "/", description: "Current origin" }],
    tags: [
      { name: "Auth", description: "Authentication, session cookie, and password endpoints" },
      { name: "Admin", description: "User management, RBAC roles, master AI settings, and activity logs" },
      { name: "Workspace", description: "Application kit generation and tracker synchronization" },
      { name: "Pipeline", description: "Pipeline tracker, reports, follow-ups, and browser apply tools" },
      { name: "CV & PDF", description: "Master CV, CV Studio, keyword match, and PDF streaming" },
      { name: "Explore & AI", description: "Job exploration, worker runs, assistant, and usage metrics" },
      { name: "Portals & Scans", description: "Portal configuration, verification, and scheduled scans" },
      { name: "Templates & Files", description: "HTML CV templates and multi-user file manager" },
      { name: "Setup & System", description: "Personalization, profile, API keys, diagnostics, and version" },
    ],
    components: {
      securitySchemes: {
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: "cops_sid",
          description: "Session cookie issued by POST /api/auth/login",
        },
      },
    },
    security: [{ cookieAuth: [] }],
    paths,
  };
}
