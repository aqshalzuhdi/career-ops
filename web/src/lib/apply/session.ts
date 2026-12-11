import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page, type Frame, type Response } from "playwright-core";
import { resolveCodeRoot, resolveRootScript } from "@/lib/core/code-root.mjs";
import { extractForm, type ApplyField, type ExtractedForm } from "./extract";
import { parseGreenhouse, fetchGreenhouseSchema } from "./greenhouse";
import { statusBlock, dismissConsent, tryApplyTrigger, blockedAfterAction, waitForBlankPopup, dropNewTabs, classifyEmpty, captchaWarning, multiStepInfo, verifyFill, LOGIN_WALL_MESSAGE, type ApplyIssue } from "./diagnose";
import { interpretFormWithAgent, type AgentInterpretation } from "./agent-interpret";
import { pickComboboxOption } from "./option-match.mjs";
import { checkboxOptionWanted, checkboxSelections, confirmCheckbox } from "./checkbox-options.mjs";
import { isResumeLabel } from "./resume-label.mjs";
import { cvUploadFile } from "./upload-name.mjs";
import { resolveCli } from "../clis";
import { fencingReport } from "../cli-fencing.mjs";
import { CAPS } from "../worker-capabilities.mjs";
import { assertSafeApplyUrl, installApplyEgressGuard, isUnsafeApplyUrlError, isBlockedNavigation, UnsafeApplyUrlError } from "./url-guard.mjs";
import { unsupportedAtsMessage, unsupportedInAppAts } from "./unsupported-ats.mjs";
import { readHandoffHosts } from "./handoff-hosts.mjs";

type ApplyLaunch = { headless?: boolean; channel?: string; args?: string[] };

function rootScriptFile(name: string): string {
  const explicit = (process.env.CAREER_OPS_CODE_ROOT || "").trim();
  if (explicit) return resolveRootScript(resolveCodeRoot(process.cwd(), process.env), name);

  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolveRootScript(resolveCodeRoot(process.cwd(), process.env), name),
    resolveRootScript(path.resolve(process.cwd()), name),
    resolveRootScript(path.resolve(here, "../../../.."), name),
  ];
  return candidates.find((file) => existsSync(file)) || candidates[0];
}

async function applyLaunch(): Promise<{ HEADED_APPLY_LAUNCH: ApplyLaunch; BUNDLED_HEADED_LAUNCH: ApplyLaunch }> {
  const file = rootScriptFile("apply-scope");
  return import(/* webpackIgnore: true */ pathToFileURL(file).href) as Promise<{ HEADED_APPLY_LAUNCH: ApplyLaunch; BUNDLED_HEADED_LAUNCH: ApplyLaunch }>;
}

type EgressLaunch = ApplyLaunch & { proxy?: { server: string; bypass?: string } };

async function withEgressFilter(options: ApplyLaunch): Promise<EgressLaunch> {
  const file = rootScriptFile("lib/egress-proxy");
  const { egressLaunchOptions } = (await import(/* webpackIgnore: true */ pathToFileURL(file).href)) as {
    egressLaunchOptions: (o: ApplyLaunch) => Promise<EgressLaunch>;
  };
  return egressLaunchOptions(options);
}

async function richestControlFrame(page: Page): Promise<Frame> {
  let best = page.mainFrame();
  let bestN = -1;
  for (const fr of page.frames()) {
    const n = await fr.evaluate(() => document.querySelectorAll('input, textarea, select, [role="combobox"], [contenteditable="true"]').length).catch(() => 0);
    if (n > bestN) {
      bestN = n;
      best = fr;
    }
  }
  return best;
}

function cssAttr(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

async function gotoResilient(page: Page, url: string): Promise<Response | null> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const resp = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await assertSafeApplyUrl(page.url());
      await page.waitForLoadState("load", { timeout: 8_000 }).catch(() => {});
      await assertSafeApplyUrl(page.url());
      return resp;
    } catch (e) {
      if (isUnsafeApplyUrlError(e)) throw e;
      if (isBlockedNavigation(e)) throw new UnsafeApplyUrlError();
      lastErr = e;
      await page.waitForTimeout(800 * (attempt + 1));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("could not open the page");
}

function formHasPassword(form: ExtractedForm): boolean {
  return form.fields.some((f) => f.type === "password" || /\bpassword\b/i.test(f.label || ""));
}

async function pageHasPassword(page: Page): Promise<boolean> {
  for (const frame of page.frames()) {
    const count = await frame.locator('input[type="password"]').count().catch(() => 0);
    if (count > 0) return true;
  }
  return false;
}

function looksLikeApplicationForm(form: ExtractedForm): boolean {
  if (formHasPassword(form)) return false;
  const fs = form.fields;
  if (fs.length === 0) return false;
  const lab = (f: ApplyField) => (f.label || "").toLowerCase();
  const hasFile = fs.some((f) => f.type === "file");
  const hasEmail = fs.some((f) => f.type === "email" || /e-?mail/.test(lab(f)));
  const hasAppish = fs.some((f) => /first name|last name|full name|resume|résumé|\bcv\b|cover letter|phone|linkedin|github|why |portfolio|sponsorship|relocat/.test(lab(f)));
  if (hasFile || hasEmail || hasAppish) return true;
  const allSearch = fs.every(
    (f) => /search|buscar|filtr|keyword|palabra|department|departa|office|oficina|location|ubicaci|remote|category|categor/.test(lab(f)) || /filter|search|keyword/.test((f.nativeId || "").toLowerCase()),
  );
  if (allSearch) return false;
  if (fs.length <= 3 && fs.every((f) => !f.required)) return false;
  return true;
}

async function pickFormFrame(page: Page): Promise<{ frame: Frame; form: ExtractedForm }> {
  let best: { frame: Frame; form: ExtractedForm } = {
    frame: page.mainFrame(),
    form: { title: "", url: page.url(), fields: [] },
  };
  for (const fr of page.frames()) {
    try {
      const form = await extractForm(fr);
      if (form.fields.length > best.form.fields.length) best = { frame: fr, form };
    } catch {
      
    }
  }

  if (best.frame !== page.mainFrame() && !best.form.title) best.form.title = await page.title().catch(() => best.form.title);
  return best;
}

async function enrichFromAts(url: string, fields: ApplyField[]): Promise<void> {
  const gh = parseGreenhouse(url);
  if (!gh) return;
  const schema = await fetchGreenhouseSchema(gh.token, gh.jobId);
  if (!schema) return;
  for (const f of fields) {
    const hit =
      (f.nativeName && schema.get(f.nativeName)) ||
      (f.nativeId && schema.get(f.nativeId)) ||
      (f.label && schema.get(`label:${f.label.toLowerCase()}`));
    if (!hit) continue;
    if (hit.label) f.label = hit.label;
    if (hit.type) f.type = hit.type as ApplyField["type"];
    if (hit.options.length) f.options = hit.options;
    if (hit.required) f.required = true;

  }
}

type Session = { id: string; url: string; title: string; fields: ApplyField[]; context: BrowserContext; page: Page; frame: Frame; createdAt: number; formShot?: string; written?: Map<string, string>; handoffHosts?: string[] };

declare global {

  var __coApplySessions: Map<string, Session> | undefined;

  var __coHeadedBrowser: Browser | undefined;

  var __coIdleTimer: ReturnType<typeof setTimeout> | undefined;
}
const SESSIONS: Map<string, Session> = (globalThis.__coApplySessions ??= new Map());

async function headedBrowser(): Promise<Browser> {
  const b = globalThis.__coHeadedBrowser;
  if (b && b.isConnected()) return b;
  const { HEADED_APPLY_LAUNCH, BUNDLED_HEADED_LAUNCH } = await applyLaunch();
  let nb: Browser;
  try {
    nb = await chromium.launch(await withEgressFilter(HEADED_APPLY_LAUNCH));
  } catch {

    try {
      nb = await chromium.launch(await withEgressFilter(BUNDLED_HEADED_LAUNCH));
    } catch {
      throw new Error("The apply feature needs Google Chrome. Install Chrome (or run: npx playwright install chromium) and try again.");
    }
  }
  globalThis.__coHeadedBrowser = nb;
  return nb;
}

function scheduleIdleClose() {
  if (globalThis.__coIdleTimer) clearTimeout(globalThis.__coIdleTimer);
  globalThis.__coIdleTimer = setTimeout(() => {
    if (SESSIONS.size === 0) {
      const b = globalThis.__coHeadedBrowser;
      globalThis.__coHeadedBrowser = undefined;
      void b?.close().catch(() => {});
    }
  }, 5 * 60_000);
}

function prune() {
  const now = Date.now();
  for (const [id, s] of SESSIONS) if (now - s.createdAt > 15 * 60_000) void closeSession(id);
}

async function nudgeScroll(page: Page): Promise<void> {
  for (let i = 1; i <= 3; i++) {
    await page.evaluate((y) => window.scrollTo(0, y), i * 1200).catch(() => {});
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
}

type OpenedApplySession = { id: string; title: string; fields: ApplyField[]; shots: string[]; issues: ApplyIssue[]; needsDrive?: boolean };
type UnsupportedApplySession = { unsupported: { vendor: string; label: string; postingUrl: string }; message: string };

export async function openSession(url: string, cliId?: string, forceAgent?: boolean, noApplyBtn?: boolean): Promise<OpenedApplySession | UnsupportedApplySession> {

  const handoffHosts = readHandoffHosts();
  const blockedAts = await unsupportedInAppAts(url, { handoffHosts });
  if (blockedAts) return { unsupported: blockedAts, message: unsupportedAtsMessage(blockedAts) };

  await assertSafeApplyUrl(url);
  prune();
  if (globalThis.__coIdleTimer) clearTimeout(globalThis.__coIdleTimer);
  const browser = await headedBrowser();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await installApplyEgressGuard(context);
  context.setDefaultTimeout(8000);
  const page = await context.newPage();
  const abort = async (msg: string): Promise<never> => {
    await context.close().catch(() => {});
    if (SESSIONS.size === 0) scheduleIdleClose();
    throw new Error(msg);
  };

  const refuseAt = async (...hrefs: string[]): Promise<UnsupportedApplySession | null> => {
    for (const href of hrefs) {
      const hit = await unsupportedInAppAts(href, { handoffHosts });
      if (!hit) continue;
      await context.close().catch(() => {});
      if (SESSIONS.size === 0) scheduleIdleClose();
      return { unsupported: hit, message: unsupportedAtsMessage(hit, true) };
    }
    return null;
  };

  const shots: string[] = [];
  const snap = async () => {
    try {
      const b = await page.screenshot({ type: "jpeg", quality: 42 });
      shots.push(`data:image/jpeg;base64,${b.toString("base64")}`);
    } catch {
      
    }
  };

  let resp: Response | null;
  try {
    resp = await gotoResilient(page, url);
  } catch (e) {
    await context.close().catch(() => {});
    if (SESSIONS.size === 0) scheduleIdleClose();
    throw e;
  }

  const landedAts = await unsupportedInAppAts(page.url(), { handoffHosts });
  if (landedAts) {
    await context.close().catch(() => {});
    if (SESSIONS.size === 0) scheduleIdleClose();
    return { unsupported: landedAts, message: unsupportedAtsMessage(landedAts, true) };
  }
  await snap();
  const sBlock = statusBlock(resp?.status(), resp ? resp.headers() : {});
  if (sBlock) return abort(sBlock.message);

  const consentIssues = await dismissConsent(page);

  const formSel = 'form input, form textarea, input[type=file], [role=combobox], [class*="application-form" i], #application_form';
  await Promise.race(page.frames().map((f) => f.waitForSelector(formSel, { timeout: 12_000 }).catch(() => null))).catch(() => {});
  await page.waitForTimeout(1200);
  await dropNewTabs(page);
  const settledAts = await unsupportedInAppAts(page.url(), { handoffHosts });
  if (settledAts) {
    await context.close().catch(() => {});
    if (SESSIONS.size === 0) scheduleIdleClose();
    return { unsupported: settledAts, message: unsupportedAtsMessage(settledAts, true) };
  }
  await snap();

  let { frame, form } = await pickFormFrame(page);

  const embeddedAts = await refuseAt(frame.url());
  if (embeddedAts) return embeddedAts;

  if (formHasPassword(form)) return abort(LOGIN_WALL_MESSAGE);

  if (!looksLikeApplicationForm(form)) {
    await nudgeScroll(page);
    await page.waitForTimeout(400);
    ({ frame, form } = await pickFormFrame(page));

    const moved = await refuseAt(page.url(), frame.url());
    if (moved) return moved;
    if (formHasPassword(form)) return abort(LOGIN_WALL_MESSAGE);
  }
  if (!noApplyBtn && !looksLikeApplicationForm(form)) {
    const trigger = await tryApplyTrigger(page, handoffHosts);

    if (trigger && typeof trigger === "object" && "blocked" in trigger) {
      const hit = await unsupportedInAppAts(trigger.blocked, { handoffHosts });
      await context.close().catch(() => {});
      if (SESSIONS.size === 0) scheduleIdleClose();
      if (hit) return { unsupported: hit, message: unsupportedAtsMessage(hit, true) };
    } else if (trigger && typeof trigger === "object" && "followed" in trigger) {
      await Promise.race(page.frames().map((f) => f.waitForSelector(formSel, { timeout: 6_000 }).catch(() => null))).catch(() => {});
      await page.waitForTimeout(800);
      await dropNewTabs(page);
      await waitForBlankPopup(page, trigger.followed);
      const lateUrl = await blockedAfterAction(page, trigger.followed, false, handoffHosts);
      const lateAts = lateUrl ? await unsupportedInAppAts(lateUrl, { handoffHosts }) : null;
      if (lateAts) {
        await context.close().catch(() => {});
        if (SESSIONS.size === 0) scheduleIdleClose();
        return { unsupported: lateAts, message: unsupportedAtsMessage(lateAts, true) };
      }
      ({ frame, form } = await pickFormFrame(page));
      const followedAts = await refuseAt(page.url(), frame.url());
      if (followedAts) return followedAts;
      if (formHasPassword(form)) return abort(LOGIN_WALL_MESSAGE);
      await snap();
    }
  }

  const finalAts = await refuseAt(page.url(), frame.url());
  if (finalAts) return finalAts;
  await enrichFromAts(url, form.fields);
  await snap();

  let aiInterpreted = false;

  let agentSpawned = false;
  let agentRefused: string | undefined;

  if (forceAgent && cliId) {
    const aiFrame = await richestControlFrame(page);

    const aiAts = await refuseAt(aiFrame.url());
    if (aiAts) return aiAts;
    const ai: AgentInterpretation = await interpretFormWithAgent(aiFrame, cliId, form.title || (await page.title().catch(() => ""))).catch(() => ({ fields: [] as ApplyField[], spawned: false }));
    agentSpawned = ai.spawned;
    agentRefused = ai.refused;
    const aiFields = ai.fields;
    if (aiFields.length) {
      frame = aiFrame;
      form = { ...form, fields: aiFields };
      aiInterpreted = true;
      await snap();
    }
  }

  if (!aiInterpreted && !looksLikeApplicationForm(form)) {
    const why = await classifyEmpty(page, url, handoffHosts);

    if (cliId && why.code === "no-form") {
      const id = `apply-${crypto.randomUUID()}`;
      const title = form.title || (await page.title().catch(() => "")) || "Application";
      SESSIONS.set(id, { id, url, title, fields: [], context, page, frame, createdAt: Date.now(), formShot: shots[shots.length - 1], handoffHosts });
      return { id, title, fields: [], shots, issues: [], needsDrive: true };
    }
    return abort(why.message);
  }

  const [cap, multi] = await Promise.all([captchaWarning(page), multiStepInfo(page)]);
  const unlabeled = form.fields.filter((f) => !(f.label || "").trim()).length;
  const issues: ApplyIssue[] = [...consentIssues];
  if (cap) issues.push(cap);
  if (multi) issues.push(multi);
  if (aiInterpreted) issues.push({ level: "info", code: "ai-interpreted", message: "This form had an uncommon layout, so AI read its fields live - give them an extra check before submitting." });

  const interpretFencing = agentSpawned && cliId ? fencingReport({ cliId, cliName: resolveCli(cliId)?.spec.name ?? cliId, capabilities: CAPS.localReadOnly }) : null;
  if (interpretFencing?.notice) issues.push({ level: "warn", code: "cli-unfenced", message: interpretFencing.notice });

  if (agentRefused) issues.push({ level: "warn", code: "ai-interpret-refused", message: `AI couldn't read this form's fields: ${agentRefused}` });
  if (unlabeled > 0) issues.push({ level: "warn", code: "unlabeled-fields", message: `${unlabeled} field${unlabeled > 1 ? "s" : ""} couldn't be labelled cleanly - double-check ${unlabeled > 1 ? "them" : "it"} before submitting.` });

  const id = `apply-${crypto.randomUUID()}`;
  SESSIONS.set(id, { id, url, title: form.title, fields: form.fields, context, page, frame, createdAt: Date.now(), formShot: shots[shots.length - 1], handoffHosts });
  return { id, title: form.title, fields: form.fields, shots, issues };
}

export function getSession(id: string): Session | undefined {
  return SESSIONS.get(id);
}

export async function extractCurrent(page: Page, url: string): Promise<{ frame: Frame; form: ExtractedForm }> {
  const r = await pickFormFrame(page);
  await enrichFromAts(url, r.form.fields);
  return r;
}

export function isApplicationFormFn(form: ExtractedForm): boolean {
  return looksLikeApplicationForm(form);
}

export async function refusedDestination(id: string): Promise<UnsupportedApplySession["unsupported"] | null> {
  const s = SESSIONS.get(id);
  if (!s) return null;
  const { frame } = await pickFormFrame(s.page);
  return refuseSessionAt(id, s, [s.page.url(), frame.url()]);
}

async function refuseSessionAt(id: string, s: Session, hrefs: string[]): Promise<UnsupportedApplySession["unsupported"] | null> {
  for (const href of hrefs) {
    const hit = await unsupportedInAppAts(href, { handoffHosts: s.handoffHosts });
    if (!hit) continue;
    await closeSession(id);
    return hit;
  }
  return null;
}

export async function finalizeDrivenSession(id: string, cliId?: string): Promise<{ title: string; fields: ApplyField[]; issues: ApplyIssue[] } | { unsupported: UnsupportedApplySession["unsupported"] } | null> {
  const s = SESSIONS.get(id);
  if (!s) return null;
  let { frame, form } = await pickFormFrame(s.page);

  const refused = await refuseSessionAt(id, s, [s.page.url(), frame.url()]);
  if (refused) return { unsupported: refused };
  await enrichFromAts(s.url, form.fields);
  if (formHasPassword(form)) return null;
  let aiInterpreted = false;
  let agentSpawned = false;
  let agentRefused: string | undefined;
  if (!looksLikeApplicationForm(form) && cliId) {
    const aiFrame = await richestControlFrame(s.page);
    const aiHit = await refuseSessionAt(id, s, [aiFrame.url()]);
    if (aiHit) return { unsupported: aiHit };
    const ai: AgentInterpretation = await interpretFormWithAgent(aiFrame, cliId, form.title || s.title).catch(() => ({ fields: [] as ApplyField[], spawned: false }));
    agentSpawned = ai.spawned;
    agentRefused = ai.refused;
    const aiFields = ai.fields;
    if (aiFields.length && looksLikeApplicationForm({ title: form.title, url: form.url, fields: aiFields })) {
      frame = aiFrame;
      form = { ...form, fields: aiFields };
      aiInterpreted = true;
    }
  }
  if (!looksLikeApplicationForm(form)) return null;
  s.frame = frame;
  s.fields = form.fields;
  if (form.title) s.title = form.title;
  const issues: ApplyIssue[] = [{ level: "info", code: "ai-navigated", message: "AI navigated to reach this application form on your machine - review the fields before submitting." }];
  if (aiInterpreted) issues.push({ level: "info", code: "ai-interpreted", message: "AI also read the fields live (uncommon layout) - give them an extra check." });

  const interpretFencing = agentSpawned && cliId ? fencingReport({ cliId, cliName: resolveCli(cliId)?.spec.name ?? cliId, capabilities: CAPS.localReadOnly }) : null;
  if (interpretFencing?.notice) issues.push({ level: "warn", code: "cli-unfenced", message: interpretFencing.notice });

  if (agentRefused) issues.push({ level: "warn", code: "ai-interpret-refused", message: `AI couldn't read this form's fields: ${agentRefused}` });
  const cap = await captchaWarning(s.page);
  if (cap) issues.push(cap);
  return { title: s.title, fields: s.fields, issues };
}

export async function closeSession(id: string): Promise<void> {
  const s = SESSIONS.get(id);
  SESSIONS.delete(id);
  await s?.context.close().catch(() => {});
  if (SESSIONS.size === 0) scheduleIdleClose();
}

export type FillStep = { fieldId: string; label: string; ok: boolean; thumb?: string };

function isResumeField(f: ApplyField): boolean {
  return f.type === "file" && isResumeLabel(f.label);
}

export async function fillSession(
  id: string,
  answers: Record<string, string>,
  fieldsMeta: ApplyField[],
  cvPath?: string,
  cvUploadName?: string,
  
  readbackAnswers?: Record<string, string>,
): Promise<{ steps: FillStep[]; navigated: boolean; issues: ApplyIssue[] }> {
  const s = SESSIONS.get(id);
  if (!s) throw new Error("apply session not found (it may have expired)");
  if (formHasPassword({ title: s.title, url: s.url, fields: fieldsMeta }) || await pageHasPassword(s.page)) {
    return { steps: [], navigated: false, issues: [{ level: "block", code: "login-wall", message: LOGIN_WALL_MESSAGE }] };
  }
  const byId = new Map(fieldsMeta.map((f) => [f.id, f]));
  const steps: FillStep[] = [];

  const startPath = (() => {
    try {
      return new URL(s.frame.url()).pathname;
    } catch {
      return s.frame.url();
    }
  })();

  const shoot = async () => {
    try {
      const buf = await s.page.screenshot({ type: "jpeg", quality: 38 });
      return `data:image/jpeg;base64,${buf.toString("base64")}`;
    } catch {
      return undefined;
    }
  };

  if (cvPath) {

    const cvFile = cvUploadFile(cvPath, cvUploadName);
    for (const meta of fieldsMeta) {
      if (!isResumeField(meta)) continue;
      let ok = false;
      try {
        await s.frame.locator(`[data-co-field="${cssAttr(meta.id)}"]`).first().setInputFiles(cvFile);
        ok = true;
      } catch {

        ok = false;
      }
      steps.push({ fieldId: meta.id, label: `${meta.label || "Resume"} (CV attached)`, ok, thumb: await shoot() });
    }
  }

  for (const [fid, raw] of Object.entries(answers)) {
    const meta = byId.get(fid);
    const value = (raw ?? "").toString();
    if (!meta || value === "") continue;
    if (meta.type === "file") continue;

    if (meta.type === "checkbox" && /\b(i (have )?read|i agree|i consent|i accept|consent to|privacy notice|terms|gdpr|data protection)\b/i.test(meta.label || "")) {
      steps.push({ fieldId: fid, label: `${meta.label} - you confirm`, ok: false, thumb: undefined });
      continue;
    }
    let ok = false;
    let gaveUp = false;
    try {
      const loc = s.frame.locator(`[data-co-field="${cssAttr(fid)}"]`).first();
      if (meta.combobox) {

        await loc.scrollIntoViewIfNeeded().catch(() => {});
        await loc.click();
        await s.page.waitForTimeout(150);

        const typed = String(value).replace(/[\r\n]+/g, " ");
        await loc.pressSequentially(typed, { delay: 15 }).catch(async () => {
          await s.page.keyboard.insertText(typed);
        });
        await s.page.waitForTimeout(300);
        const menu = '.select__menu .select__option, .select__menu-list [role="option"], [class*="menu" i] [role="option"]';
        const options = s.frame.locator(menu);
        const pick = pickComboboxOption(await options.allInnerTexts(), value);
        if (pick >= 0) {
          await options.nth(pick).click();
        } else {

          await s.page.keyboard.press("Escape").catch(() => {});
          gaveUp = true;
        }
      } else if (meta.type === "select") {
        await loc.selectOption({ label: value }).catch(async () => {
          await loc.selectOption(value);
        });
      } else if (meta.type === "checkbox" && meta.options?.length) {
        const wanted = checkboxSelections(value, meta.options);
        const consent = (label: string) => /\b(i (have )?read|i agree|i consent|i accept|consent to|privacy notice|terms|gdpr|data protection)\b/i.test(label);
        const boxes = s.frame.locator(`[data-co-field="${cssAttr(fid)}"]`);
        const count = await boxes.count();
        let checked = 0;
        let missed = 0;
        for (let i = 0; i < count; i++) {
          const box = boxes.nth(i);
          const opt = (await box.getAttribute("data-co-option")) || "";

          if (consent(opt) || (await box.getAttribute("data-co-consent")) === "1") continue;
          const want = checkboxOptionWanted(wanted, opt);
          const did = await confirmCheckbox(
            (state, opts) => box.setChecked(state, opts),
            (opts) => box.isChecked(opts),
            want,
          );
          if (!did) missed += 1;
          else if (want) checked += 1;
        }
        const actionable = wanted.filter((opt) => !consent(opt));
        gaveUp = missed > 0 || checked !== actionable.length || actionable.length !== wanted.length;
      } else if (meta.type === "checkbox") {
        const want = ["true", "1", "yes", "on", "checked"].includes(value.toLowerCase());
        let done = false;
        try {
          await loc.setChecked(want, { timeout: 3000 });
          done = true;
        } catch {

          if ((await loc.isChecked().catch(() => false)) === want) {
            done = true;
          } else {
            const cid = await loc.getAttribute("id").catch(() => null);
            const lab = cid ? s.frame.locator(`label[for="${cssAttr(cid)}"]`).first() : null;
            if (lab && (await lab.count())) {
              await lab.click().catch(() => {});
              done = true;
            } else {
              try {
                await loc.check({ force: true });
                done = true;
              } catch {
                
              }
            }
          }
        }
        gaveUp = !done;
      } else if (meta.type === "radio") {
        const r = s.frame.locator(`[data-co-field="${cssAttr(fid)}"][data-co-option="${cssAttr(value)}"]`).first();
        await r.check({ timeout: 3000 }).catch(async () => {
          await r.check({ force: true }).catch(async () => {
            const rid = await r.getAttribute("id").catch(() => null);
            if (rid) await s.frame.locator(`label[for="${cssAttr(rid)}"]`).first().click().catch(() => { gaveUp = true; });
            else gaveUp = true;
          });
        });
      } else {
        const liveType = ((await loc.getAttribute("type").catch(() => "")) || "").toLowerCase();
        if (liveType === "password") continue;
        const current = (await loc.inputValue().catch(() => "")).trim();

        const answer = value.trim();
        const remembered = s.written?.get(fid);
        if (answer && (!current || current === remembered)) {
          if (current !== answer) await loc.fill(answer);
          (s.written ??= new Map()).set(fid, answer);
        }
      }
      ok = !gaveUp;
    } catch {
      ok = false;
    }
    steps.push({ fieldId: fid, label: meta.label, ok, thumb: await shoot() });
  }
  const endPath = (() => {
    try {
      return new URL(s.frame.url()).pathname;
    } catch {
      return s.frame.url();
    }
  })();

  const issues = await verifyFill(s.frame, fieldsMeta, readbackAnswers ?? answers).catch(() => [
    { level: "warn" as const, code: "fill-unverified", message: "Couldn't read the form back, so it is not counted as pre-filled." },
  ] as ApplyIssue[]);
  return { steps, navigated: endPath !== startPath, issues };
}

export async function handoffSession(id: string): Promise<void> {
  const s = SESSIONS.get(id);
  if (!s) throw new Error("apply session not found");
  try {
    const cdp = await s.context.newCDPSession(s.page);
    const { windowId } = (await cdp.send("Browser.getWindowForTarget")) as { windowId: number };
    await cdp.send("Browser.setWindowBounds", {
      windowId,
      bounds: { left: 80, top: 60, width: 1280, height: 920, windowState: "normal" },
    });
    await cdp.detach().catch(() => {});
  } catch {
    
  }
  await s.page.bringToFront().catch(() => {});
}
