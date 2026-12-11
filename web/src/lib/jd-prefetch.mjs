

export const MIN_PREFETCH_JD_CHARS = 400;

export function isTruncatedJd(text) {
  return typeof text === "string" && /\[Job description truncated here:/.test(text);
}

const BROWSER_TEXT_CAP = 20_000;

const BROWSER_REQUEST_CHARS = BROWSER_TEXT_CAP + 1;
const BROWSER_TIMEOUT_MS = 20_000;
const MIN_BROWSER_JD_WORDS = 80;

const browserTruncationNotice = (cap) =>
  `[Job description truncated here: the posting is longer than ${cap} characters. This text is NOT the complete job description.]`;

const MAX_BROWSER_READS = 2;
let activeBrowserReads = 0;
const browserQueue = [];

async function withBrowserSlot(signal, fn) {
  if (signal?.aborted) return null;
  if (activeBrowserReads < MAX_BROWSER_READS) {
    activeBrowserReads++;
  } else {
    const granted = await new Promise((resolve) => {
      const onAbort = () => {
        const i = browserQueue.indexOf(waiter);
        if (i !== -1) browserQueue.splice(i, 1);
        resolve(false);
      };
      const waiter = () => { signal?.removeEventListener("abort", onAbort); resolve(true); };
      browserQueue.push(waiter);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
    if (!granted) return null;
  }
  try {
    return signal?.aborted ? null : await fn();
  } finally {
    const next = browserQueue.shift();
    if (next) next(); else activeBrowserReads--;
  }
}

const TRACKING_PARAM = /^(?:utm_.*|gclid|fbclid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi|gh_src|lever-source|lever-origin|src|source|ref|referrer|trk|trkinfo)$/i;

function samePage(requested, final) {
  try {
    const withoutTracking = (params) => [...params]
      .filter(([key]) => !TRACKING_PARAM.test(key))
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .sort()
      .join("&");
    const norm = (u) => {
      const x = new URL(u);

      let route = "";
      const hash = /^#!?(\/.*)$/.exec(x.hash);
      if (hash) {
        const [path, ...rest] = hash[1].split("?");
        route = `#${path.replace(/\/+$/, "")}?${withoutTracking(new URLSearchParams(rest.join("?")))}`;
      }
      return `${x.hostname.toLowerCase().replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "")}?${withoutTracking(x.searchParams)}${route}`;
    };
    return norm(requested) === norm(final);
  } catch { return false; }
}

function browserJdText(result, requestedUrl) {
  if (result.timedOut || result.spawnFailed || result.code !== 0) return null;
  let data;
  try { data = JSON.parse(String(result.stdout ?? "")); } catch { return null; }

  if (typeof data?.url === "string" && !samePage(requestedUrl, data.url)) return null;
  const text = typeof data?.text === "string" ? data.text.trim() : "";
  if (text.length < MIN_PREFETCH_JD_CHARS || text.split(/\s+/).length < MIN_BROWSER_JD_WORDS) return null;
  return text.length > BROWSER_TEXT_CAP ? `${text}\n\n${browserTruncationNotice(BROWSER_TEXT_CAP)}` : text;
}

export function postingUrlFrom(input) {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!/^https?:\/\//i.test(value)) return null;
  try { new URL(value); } catch { return null; }
  return value;
}

const MAX_NATIVE_PACKET_BYTES = 128 * 1024;
const NATIVE_TEXT_CAP = 20_000;

function nativePacket(stdout, url) {
  if (typeof stdout !== "string" || Buffer.byteLength(stdout) > MAX_NATIVE_PACKET_BYTES) return null;
  try {
    const packet = JSON.parse(stdout);
    return packet?.version === 2 && packet.originalURL === url && packet.textCap === NATIVE_TEXT_CAP ? packet : null;
  } catch {
    return null;
  }
}

function nativePrefetch(packet) {
  const jd = packet?.result;
  if (!jd || typeof packet.sourcePostingURL !== "string" || jd.url !== packet.sourcePostingURL) return null;
  if (jd.closed === true && typeof jd.evidence === "string" && jd.evidence.trim().length > 0 && jd.evidence.length <= 200) {
    return { text: null, closedEvidence: jd.evidence };
  }
  if (typeof jd.title !== "string" || jd.title.length > 1000 || typeof jd.text !== "string") return null;
  const text = jd.text.trim();

  if (jd.text.length > NATIVE_TEXT_CAP) return { text: "[Job description truncated here: native ATS read reached the text limit.]", closedEvidence: null };
  return text.length >= MIN_PREFETCH_JD_CHARS
    ? { text: [jd.title.trim(), text].filter(Boolean).join("\n\n"), closedEvidence: null }
    : null;
}

export async function prefetchJd(input, run, signal) {
  const miss = { text: null, closedEvidence: null };
  const url = postingUrlFrom(input);
  if (!url || signal?.aborted) return miss;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.+$/, "");
    if (host === "linkedin.com" || host.endsWith(".linkedin.com")) return miss;

    const timeout = AbortSignal.timeout(30_000);
    const prefetchSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const native = await run("read-known-jd", ["--request", "-"], { signal: prefetchSignal, input: JSON.stringify({ url }), maxBuffer: MAX_NATIVE_PACKET_BYTES });
    if (prefetchSignal.aborted) return miss;
    const packet = native.code === 0 && !native.timedOut && !native.spawnFailed ? nativePacket(native.stdout, url) : null;
    const prefetched = nativePrefetch(packet);
    if (prefetched) return prefetched;

    const pageArgs = packet ? [url, "--page-only"] : [url];

    const result = await run("fetch-jd", [...pageArgs, "--visible"], { signal: prefetchSignal });
    if (result.timedOut || result.spawnFailed) return miss;
    const out = String(result.stdout ?? "").trim();
    if (result.code === 3) {
      const m = /^CLOSED_POSTING ([\s\S]{1,200})$/.exec(out);
      return m ? { text: null, closedEvidence: m[1] } : miss;
    }

    if (result.code === 1 && !signal?.aborted) {

      const browser = await withBrowserSlot(signal, () => run("browser-extract", [url, "--mode", "jd", "--max-chars", String(BROWSER_REQUEST_CHARS), "--timeout", String(BROWSER_TIMEOUT_MS)], { signal }));
      return { text: browser ? browserJdText(browser, url) : null, closedEvidence: null };
    }
    if (result.code !== 0) return miss;
    return { text: out.length >= MIN_PREFETCH_JD_CHARS ? out : null, closedEvidence: null };
  } catch {
    return miss;
  }
}
