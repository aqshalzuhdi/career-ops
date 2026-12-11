

import { unsafeDataRootMessage } from "./core/data-root.mjs";

const RUNS_WITH_REFUSED_ROOT = new Set(["/api/doctor"]);

function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export function dataRootGate(pathname, resolveRoot) {
  if (RUNS_WITH_REFUSED_ROOT.has(pathname)) return null;
  try {
    resolveRoot();
    return null;
  } catch (err) {
    const message = unsafeDataRootMessage(err);
    return message ? { api: isApiPath(pathname), message } : null;
  }
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export function refusalPage(message) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>career-ops: data folder refused</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font: 15px/1.6 system-ui, sans-serif; background: #f7f6f3; color: #1a1a1a; }
  main { max-width: 40rem; margin: 12vh auto; padding: 0 1.25rem; }
  h1 { font-size: 1.4rem; margin: 0 0 .75rem; }
  p { margin: 0 0 .75rem; }
  code { word-break: break-all; }
  @media (prefers-color-scheme: dark) { body { background: #0a0a0a; color: #e8e8e8; } }
</style>
</head>
<body>
<main>
<h1>Career-Ops will not use this data folder</h1>
<p><code>${escapeHtml(message)}</code></p>
<p>Restart the web app after you change the setting.</p>
</main>
</body>
</html>
`;
}
