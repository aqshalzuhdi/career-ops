import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { appendTrafficLog, hasPermission } from "@/lib/auth-rbac";
import { recordErrorLog } from "@/lib/error-logger";
import fs from "node:fs";
import path from "node:path";
import { redactLogLine } from "@/lib/safe-log-reader";
import { isAllowedEnvFile } from "@/lib/server-control-env-manager";
import { readAlertsConfig, sendAlertNotification } from "@/lib/server-control-alerts";
import { enqueueServerCommandAsync, updateServerCommandProgressAsync } from "@/lib/server-control-queue";
import {
  buildBootstrapBuildAndStartCommand,
  buildBootstrapEnvCommand,
  buildEnvSyncCommand,
  buildGitCloneCommand,
  buildPrerequisitesInstallCommand,
  buildRemoteLogTailCommand,
  buildRollbackCommand,
  buildTunnelStartCommand,
  buildZeroDowntimeDeployCommand,
  probeNodeLiveServicesViaSsh,
  runSshRemote,
  validateSshTarget,
  provisionNodeCrontab,
  sanitizeCronFiles,
  testSshConnection,
  type NodeCronFile,
} from "@/lib/server-control-ssh";
import {
  decryptServerSecret,
  encryptServerSecret,
  readServerControlConfig,
  writeServerControlConfigAtomic,
} from "@/lib/server-control-store";
import { isU3Enabled, uploadServerControlConfigToU3 } from "@/lib/u3-storage";
import { getActiveUserContext, withApiAuth } from "@/lib/user-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const activeSshOps = new Set<string>();

function redactBootstrapDetail(input: string): string {
  return String(input || "")
    .replace(/co_node_[a-f0-9]+/gi, "[REDACTED_TOKEN]")
    .replace(/gh[pousr]_[A-Za-z0-9_]+/g, "[REDACTED_PAT]")
    .replace(/(password|token|secret|authorization)[=:]\s*[^\s,;]+/gi, "$1=[REDACTED]")
    .slice(0, 600);
}

function appendBootstrapAuditLog(dataRoot: string, entry: Record<string, unknown>): void {
  try {
    const dir = path.join(dataRoot, ".career-ops-web");
    fs.mkdirSync(dir, { recursive: true });
    const logFile = path.join(dir, "server-control-agent.log");
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
    fs.appendFileSync(logFile, `${line}\n`, "utf8");
  } catch {
    // Best effort audit append.
  }
}

export async function POST(req: NextRequest) {
  return withApiAuth(req, async () => {
    const user = getActiveUserContext();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!hasPermission(user, "admin.server_master.manage")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    let acquiredLockKey = "";
    try {
      const body = (await req.json().catch(() => ({}))) as {
        action?: "test_ssh" | "provision_cron" | "generate_and_register" | "probe_services" | "sync_worker_cron" | "clone_repo" | "tail_remote_log" | "deploy_zero_downtime" | "rollback_deploy" | "sync_env" | "bootstrap_node";
        envFile?: string;
        branch?: string;
        runNpmCi?: boolean;
        commitSha?: string;
        logKey?: string;
        lines?: number;
        nodeId?: string;
        workerAction?: "start" | "restart" | "stop";
        cronFiles?: unknown;
        autoRegisterCron?: boolean;
        ssh?: {
          host?: string;
          port?: number;
          user?: string;
          authType?: "key" | "password";
          secret?: string;
        };
      };
      const action = body.action || "test_ssh";
      const nodeId = String(body.nodeId || "").trim();
      const cfg = readServerControlConfig();
      const existingNode = cfg.nodes.find((n) => n.id === nodeId);

      const resolvedSsh =
        body.ssh && body.ssh.host
          ? {
              host: String(body.ssh.host).trim(),
              port: Number(body.ssh.port || existingNode?.ssh?.port || 22),
              user: String(body.ssh.user || existingNode?.ssh?.user || "root").trim(),
              authType: (body.ssh.authType || existingNode?.ssh?.authType || "key") as "key" | "password",
              secret:
                typeof body.ssh.secret === "string" && body.ssh.secret.trim()
                  ? body.ssh.secret.trim()
                  : decryptServerSecret(existingNode?.ssh?.secretEnc),
            }
          : existingNode?.ssh?.host
            ? {
                host: existingNode.ssh.host,
                port: existingNode.ssh.port || 22,
                user: existingNode.ssh.user || "root",
                authType: existingNode.ssh.authType || "key",
                secret: decryptServerSecret(existingNode.ssh.secretEnc),
              }
            : undefined;

      if (action === "test_ssh") {
        if (!resolvedSsh || !resolvedSsh.host) {
          return NextResponse.json({ ok: false, latencyMs: 0, detail: "SSH host is required." }, { status: 400 });
        }
        const res = await testSshConnection(resolvedSsh);
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: res.ok ? 200 : 502,
          detail: `test_ssh node=${nodeId || "draft"} host=${resolvedSsh.host} ok=${res.ok}`,
        });
        return NextResponse.json(res);
      }

      if (!existingNode) {
        return NextResponse.json({ error: "Node not found. Save config first." }, { status: 404 });
      }

      if (action === "tail_remote_log") {
        if (!resolvedSsh || !resolvedSsh.host) {
          return NextResponse.json({ ok: false, detail: "SSH host is required." }, { status: 400 });
        }
        const opKey = `log:${existingNode.id}`;
        if (activeSshOps.has(opKey)) {
          return NextResponse.json({ ok: false, detail: "Another remote log read is running on this node." }, { status: 429 });
        }
        activeSshOps.add(opKey);
        try {
          const validated = validateSshTarget(resolvedSsh);
          const cmd = buildRemoteLogTailCommand(String(body.logKey || "co"), Number(body.lines || 120));
          const { stdout } = await runSshRemote(validated, cmd, 15000);
          const safeOut = stdout.split(/\r?\n/).map(redactLogLine).join("\n");
          return NextResponse.json({ ok: true, nodeId: existingNode.id, logKey: body.logKey || "co", output: safeOut });
        } finally {
          activeSshOps.delete(opKey);
        }
      }

      if (action === "deploy_zero_downtime" || action === "rollback_deploy") {
        if (!resolvedSsh || !resolvedSsh.host) {
          return NextResponse.json({ ok: false, detail: "SSH host is required." }, { status: 400 });
        }
        const opKey = `deploy:${existingNode.id}`;
        if (activeSshOps.has(opKey)) {
          return NextResponse.json({ ok: false, detail: "Another deploy/rollback is already running on this node." }, { status: 429 });
        }
        const validated = validateSshTarget(resolvedSsh);
        const queueAction = action === "rollback_deploy" ? "node.rollback" : "node.deploy";
        const branch = String(body.branch || existingNode.gitRepoBranch || cfg.gitRepo?.branch || "main");
        const commitSha = String(body.commitSha || "");
        const runNpmCi = Boolean(body.runNpmCi);
        const shellCmd = action === "rollback_deploy"
          ? buildRollbackCommand(commitSha)
          : buildZeroDowntimeDeployCommand(branch, runNpmCi);
        const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
        const nodeIdSnap = existingNode.id;
        const actorUsername = user.username;

        const qCmd = await enqueueServerCommandAsync({
          action: queueAction,
          targetNodeId: nodeIdSnap,
          requestedBy: actorUsername,
          params: action === "rollback_deploy" ? { commitSha } : { branch, runNpmCi },
        });
        activeSshOps.add(opKey);
        void appendTrafficLog({
          username: actorUsername,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: 202,
          detail: `${action} queued cmd=${qCmd.id} node=${nodeIdSnap}`,
        });
        void (async () => {
          try {
            await updateServerCommandProgressAsync({
              id: qCmd.id,
              status: "running",
              claimedBy: "web-background-runner",
              startedAt: new Date().toISOString(),
              result: `Running ${queueAction} on ${nodeIdSnap}...`,
            });
            const { stdout } = await runSshRemote(validated, shellCmd, 360000);
            const summary = redactBootstrapDetail(stdout.trim().slice(-600) || "Completed successfully.");
            await updateServerCommandProgressAsync({ id: qCmd.id, status: "succeeded", result: summary, completedAt: new Date().toISOString() });
            appendBootstrapAuditLog(dataRoot, { level: "info", category: "deploy", nodeId: nodeIdSnap, commandId: qCmd.id, action: queueAction, status: "succeeded", detail: summary });
            void appendTrafficLog({ username: actorUsername, category: "ADMIN", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 200, detail: `${action} succeeded cmd=${qCmd.id} node=${nodeIdSnap}` });
            if (readAlertsConfig().thresholds.notifyDeploy) void sendAlertNotification({ severity: "info", eventKey: `deploy:${nodeIdSnap}`, title: `${action === "rollback_deploy" ? "Rollback" : "Deploy"} Completed on ${nodeIdSnap}`, message: summary.slice(-240) });
          } catch (depErr) {
            const msg = redactBootstrapDetail(depErr instanceof Error ? depErr.message : String(depErr));
            await updateServerCommandProgressAsync({ id: qCmd.id, status: "failed", result: `FAILED ${queueAction}: ${msg}`, completedAt: new Date().toISOString() });
            appendBootstrapAuditLog(dataRoot, { level: "error", category: "error_trace", nodeId: nodeIdSnap, commandId: qCmd.id, action: queueAction, status: "failed", detail: msg });
            void appendTrafficLog({ username: actorUsername, category: "ADMIN", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 502, detail: `${action} failed cmd=${qCmd.id} node=${nodeIdSnap}` });
            void recordErrorLog({ username: actorUsername, source: "api-admin-server-control-deploy", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 502, error: depErr, context: { commandId: qCmd.id, nodeId: nodeIdSnap, action: queueAction } });
            void sendAlertNotification({ severity: "critical", eventKey: `deploy_fail:${nodeIdSnap}`, title: `${action === "rollback_deploy" ? "Rollback" : "Deploy"} Failed on ${nodeIdSnap}`, message: `${qCmd.id}: ${msg}` });
          } finally {
            activeSshOps.delete(opKey);
          }
        })();

        return NextResponse.json(
          { ok: true, queued: true, commandId: qCmd.id, status: "pending", nodeId: nodeIdSnap, detail: `${action === "rollback_deploy" ? "Rollback" : "Deploy"} queued in background (${qCmd.id}). Monitor progress in Logs & Commands.` },
          { status: 202 },
        );
      }

      if (action === "provision_cron" || action === "sync_worker_cron" || action === "probe_services" || action === "generate_and_register") {
        const lockKey = `ssh:${existingNode.id}`;
        if (activeSshOps.has(lockKey)) {
          return NextResponse.json({ ok: false, detail: `Another SSH operation is already running on ${existingNode.id}.` }, { status: 429 });
        }
        activeSshOps.add(lockKey);
        acquiredLockKey = lockKey;
      }

      if (action === "sync_env") {
        if (!resolvedSsh || !resolvedSsh.host) {
          return NextResponse.json({ ok: false, detail: "SSH host is required to sync env file." }, { status: 400 });
        }
        const envFile = String(body.envFile || "");
        if (!isAllowedEnvFile(envFile)) {
          return NextResponse.json({ ok: false, detail: "Unsupported env file." }, { status: 400 });
        }
        const opKey = `env:${existingNode.id}`;
        if (activeSshOps.has(opKey)) {
          return NextResponse.json({ ok: false, detail: "Another env sync is running on this node." }, { status: 429 });
        }
        activeSshOps.add(opKey);
        try {
          const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
          const localPath = envFile === ".env.local" ? path.join(dataRoot, "web", ".env.local") : path.join(dataRoot, envFile);
          if (!fs.existsSync(localPath)) {
            return NextResponse.json({ ok: false, detail: `Local ${envFile} does not exist.` }, { status: 404 });
          }
          const b64 = fs.readFileSync(localPath).toString("base64");
          const cmd = buildEnvSyncCommand(envFile, b64);
          const validated = validateSshTarget(resolvedSsh);
          const { stdout } = await runSshRemote(validated, cmd, 20000);
          void appendTrafficLog({
            username: user.username,
            category: "ADMIN",
            method: "POST",
            path: "/api/admin/server-control/nodes/provision",
            status: 200,
            detail: `sync_env node=${existingNode.id} file=${envFile}`,
          });
          return NextResponse.json({ ok: true, detail: stdout.trim() || `Synced ${envFile} to ${existingNode.id}` });
        } finally {
          activeSshOps.delete(opKey);
        }
      }

      if (action === "bootstrap_node") {
        if (!resolvedSsh || !resolvedSsh.host) {
          return NextResponse.json({ ok: false, detail: "SSH host is required to bootstrap a new node." }, { status: 400 });
        }
        const opKey = `bootstrap:${existingNode.id}`;
        if (activeSshOps.has(opKey)) {
          return NextResponse.json({ ok: false, detail: `Bootstrap is already running on ${existingNode.id}.` }, { status: 429 });
        }
        const validated = validateSshTarget(resolvedSsh);
        const cfToken = existingNode.cfTunnelTokenEnc ? decryptServerSecret(existingNode.cfTunnelTokenEnc) : "";
        const repoUrl = (existingNode.gitRepoUrl || cfg.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git").trim();
        const branch = (existingNode.gitRepoBranch || cfg.gitRepo?.branch || "main").trim() || "main";
        const pat = cfg.gitRepo?.patEnc ? decryptServerSecret(cfg.gitRepo.patEnc) : "";
        const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
        const cronFilesBoot: NodeCronFile[] = sanitizeCronFiles(body.cronFiles ?? existingNode.cronFiles);
        const sshSnapshot = { ...resolvedSsh };
        const nodeSnapshot = { ...existingNode };
        const actorUsername = user.username;

        const cmd = await enqueueServerCommandAsync({
          action: "node.bootstrap",
          targetNodeId: nodeSnapshot.id,
          requestedBy: actorUsername,
          params: { nodeId: nodeSnapshot.id, branch, hasTunnel: Boolean(cfToken) },
        });
        activeSshOps.add(opKey);
        void appendTrafficLog({
          username: actorUsername,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: 202,
          detail: `bootstrap_node queued cmd=${cmd.id} node=${nodeSnapshot.id}`,
        });
        appendBootstrapAuditLog(dataRoot, {
          level: "info",
          category: "bootstrap",
          nodeId: nodeSnapshot.id,
          commandId: cmd.id,
          action: "node.bootstrap",
          status: "queued",
          detail: `Queued 7-step bootstrap on ${nodeSnapshot.id} (${branch})`,
        });

        const runAsyncBootstrap = async () => {
          const steps: Array<{ step: string; ok: boolean; detail: string }> = [];
          let currentStep = "init";
          const formatProgress = () =>
            steps.map((s, idx) => `[${idx + 1}/7] ${s.step}: ${s.ok ? "OK" : "FAIL"} (${redactBootstrapDetail(s.detail).slice(0, 140)})`).join(" | ");
          try {
            await updateServerCommandProgressAsync({
              id: cmd.id,
              status: "running",
              claimedBy: "web-background-runner",
              startedAt: new Date().toISOString(),
              result: "[0/7] Starting bootstrap...",
            });

            // Step 1: Prerequisites
            currentStep = "prerequisites";
            try {
              const { stdout } = await runSshRemote(validated, buildPrerequisitesInstallCommand(Boolean(cfToken)), 180000);
              steps.push({ step: "prerequisites", ok: true, detail: stdout.trim().split(/\r?\n/).pop() || "ok" });
              await updateServerCommandProgressAsync({ id: cmd.id, status: "running", result: formatProgress() });
            } catch (err) {
              const msg = redactBootstrapDetail(err instanceof Error ? err.message : String(err));
              steps.push({ step: "prerequisites", ok: false, detail: msg });
              throw new Error(`step=prerequisites action=node.bootstrap detail=${msg}`);
            }

            // Step 2: Clone / Pull repository
            currentStep = "clone_repo";
            try {
              const { stdout } = await runSshRemote(validated, buildGitCloneCommand(repoUrl, branch, pat), 180000);
              steps.push({ step: "clone_repo", ok: true, detail: stdout.trim().slice(-200) || `Synced ${repoUrl} (${branch})` });
              await updateServerCommandProgressAsync({ id: cmd.id, status: "running", result: formatProgress() });
            } catch (err) {
              const msg = redactBootstrapDetail(err instanceof Error ? err.message : String(err));
              steps.push({ step: "clone_repo", ok: false, detail: msg });
              throw new Error(`step=clone_repo action=node.bootstrap detail=${msg}`);
            }

            // Step 3: Shared env sync + node-specific .env.agent generation
            currentStep = "env_setup";
            let nodeToken = nodeSnapshot.agentTokenEnc ? decryptServerSecret(nodeSnapshot.agentTokenEnc) : "";
            if (!nodeToken) {
              nodeToken = `co_node_${crypto.randomBytes(12).toString("hex")}`;
              const tokenHash = crypto.createHash("sha256").update(nodeToken, "utf8").digest("hex");
              const tokenPreview = `••••${nodeToken.slice(-4)}`;
              const latestCfg = readServerControlConfig();
              const nextNodes = latestCfg.nodes.map((n) =>
                n.id === nodeSnapshot.id
                  ? { ...n, authMode: "token" as const, agentTokenEnc: encryptServerSecret(nodeToken), agentTokenHash: tokenHash, agentTokenPreview: tokenPreview }
                  : n,
              );
              const updatedCfg = { ...latestCfg, nodes: nextNodes, updatedAt: new Date().toISOString(), updatedBy: actorUsername };
              writeServerControlConfigAtomic(updatedCfg);
              if (isU3Enabled()) void uploadServerControlConfigToU3(`${JSON.stringify(updatedCfg, null, 2)}\n`);
            }
            try {
              const sharedFiles: Array<{ fileKey: string; base64Payload: string }> = [];
              for (const fileKey of [".env.mysql", ".env.u3", ".env.cf-failover", ".env.local"]) {
                const localPath = fileKey === ".env.local" ? path.join(dataRoot, "web", ".env.local") : path.join(dataRoot, fileKey);
                if (fs.existsSync(localPath)) {
                  sharedFiles.push({ fileKey, base64Payload: fs.readFileSync(localPath).toString("base64") });
                }
              }
              const envCmd = buildBootstrapEnvCommand(sharedFiles, nodeSnapshot.id, nodeToken);
              const { stdout } = await runSshRemote(validated, envCmd, 30000);
              steps.push({ step: "env_setup", ok: true, detail: stdout.trim().split(/\r?\n/).join(", ") || "ok" });
              await updateServerCommandProgressAsync({ id: cmd.id, status: "running", result: formatProgress() });
            } catch (err) {
              const msg = redactBootstrapDetail(err instanceof Error ? err.message : String(err));
              steps.push({ step: "env_setup", ok: false, detail: msg });
              throw new Error(`step=env_setup action=node.bootstrap detail=${msg}`);
            }

            // Step 4: npm ci, next build, start cron & co-run.sh, healthcheck
            currentStep = "build_and_start";
            try {
              const { stdout } = await runSshRemote(validated, buildBootstrapBuildAndStartCommand(), 420000);
              const healthOk = stdout.includes("health_ok=1");
              steps.push({
                step: "build_and_start",
                ok: healthOk,
                detail: healthOk ? "Build OK, cron & co-run started, :3090 healthy" : `Build finished; healthcheck warming up (${stdout.trim().slice(-120)})`,
              });
              await updateServerCommandProgressAsync({ id: cmd.id, status: "running", result: formatProgress() });
            } catch (err) {
              const msg = redactBootstrapDetail(err instanceof Error ? err.message : String(err));
              steps.push({ step: "build_and_start", ok: false, detail: msg });
              throw new Error(`step=build_and_start action=node.bootstrap detail=${msg}`);
            }

            // Step 5: Cloudflare Tunnel
            currentStep = "cloudflare_tunnel";
            if (cfToken) {
              try {
                await runSshRemote(validated, buildTunnelStartCommand(cfToken), 20000);
                steps.push({ step: "cloudflare_tunnel", ok: true, detail: "cloudflared started with node token" });
              } catch (err) {
                steps.push({ step: "cloudflare_tunnel", ok: false, detail: redactBootstrapDetail(err instanceof Error ? err.message : String(err)) });
              }
            } else {
              steps.push({ step: "cloudflare_tunnel", ok: true, detail: "skipped (no per-node tunnel token)" });
            }
            await updateServerCommandProgressAsync({ id: cmd.id, status: "running", result: formatProgress() });

            // Step 6: Crontab
            currentStep = "crontab";
            try {
              const cronRes = await provisionNodeCrontab({
                nodeId: nodeSnapshot.id,
                cronFiles: cronFilesBoot,
                token: nodeToken,
                ssh: sshSnapshot,
              });
              steps.push({ step: "crontab", ok: cronRes.ok, detail: cronRes.detail });
            } catch (err) {
              steps.push({ step: "crontab", ok: false, detail: redactBootstrapDetail(err instanceof Error ? err.message : String(err)) });
            }
            await updateServerCommandProgressAsync({ id: cmd.id, status: "running", result: formatProgress() });

            // Step 7: Live service probe verification
            currentStep = "verify";
            const probeRes = await probeNodeLiveServicesViaSsh({ nodeId: nodeSnapshot.id, ssh: sshSnapshot });
            steps.push({ step: "verify", ok: probeRes.ok, detail: probeRes.detail });

            const allOk = steps.every((s) => s.ok);
            const summary = formatProgress();
            await updateServerCommandProgressAsync({
              id: cmd.id,
              status: allOk ? "succeeded" : "failed",
              result: summary,
              completedAt: new Date().toISOString(),
            });
            appendBootstrapAuditLog(dataRoot, {
              level: allOk ? "info" : "error",
              category: allOk ? "bootstrap" : "error_trace",
              nodeId: nodeSnapshot.id,
              commandId: cmd.id,
              action: "node.bootstrap",
              step: allOk ? "completed" : steps.find((s) => !s.ok)?.step || "verify",
              status: allOk ? "succeeded" : "failed",
              detail: summary,
            });
            void appendTrafficLog({
              username: actorUsername,
              category: "ADMIN",
              method: "POST",
              path: "/api/admin/server-control/nodes/provision",
              status: allOk ? 200 : 207,
              detail: `bootstrap_node finished cmd=${cmd.id} node=${nodeSnapshot.id} ok=${allOk}`,
            });
            if (!allOk) {
              void recordErrorLog({
                username: actorUsername,
                source: "api-admin-server-control-bootstrap",
                method: "POST",
                path: "/api/admin/server-control/nodes/provision",
                status: 207,
                error: new Error(`Bootstrap partial failure on ${nodeSnapshot.id}: ${summary}`),
                context: { commandId: cmd.id, nodeId: nodeSnapshot.id, action: "node.bootstrap", failedSteps: steps.filter((s) => !s.ok).map((s) => s.step) },
              });
            }
            if (readAlertsConfig().thresholds.notifyDeploy || !allOk) {
              void sendAlertNotification({
                severity: allOk ? "info" : "warn",
                eventKey: `bootstrap:${nodeSnapshot.id}`,
                title: `Bootstrap ${allOk ? "Completed" : "Partial/Failed"} on ${nodeSnapshot.id}`,
                message: `${cmd.id}: ${steps.map((s) => `${s.ok ? "OK" : "FAIL"}:${s.step}`).join(", ")}`,
              });
            }
          } catch (err) {
            const msg = redactBootstrapDetail(err instanceof Error ? err.message : "Bootstrap failed.");
            const resultText = `${formatProgress()}${steps.length ? " | " : ""}FAILED at ${currentStep}: ${msg}`;
            await updateServerCommandProgressAsync({
              id: cmd.id,
              status: "failed",
              result: resultText,
              completedAt: new Date().toISOString(),
            });
            appendBootstrapAuditLog(dataRoot, {
              level: "error",
              category: "error_trace",
              nodeId: nodeSnapshot.id,
              commandId: cmd.id,
              action: "node.bootstrap",
              step: currentStep,
              status: "failed",
              detail: msg,
            });
            void appendTrafficLog({
              username: actorUsername,
              category: "ADMIN",
              method: "POST",
              path: "/api/admin/server-control/nodes/provision",
              status: 502,
              detail: `bootstrap_node failed cmd=${cmd.id} node=${nodeSnapshot.id} step=${currentStep}`,
            });
            void recordErrorLog({
              username: actorUsername,
              source: "api-admin-server-control-bootstrap",
              method: "POST",
              path: "/api/admin/server-control/nodes/provision",
              status: 502,
              error: err,
              context: { commandId: cmd.id, nodeId: nodeSnapshot.id, action: "node.bootstrap", step: currentStep },
            });
            void sendAlertNotification({
              severity: "warn",
              eventKey: `bootstrap:${nodeSnapshot.id}`,
              title: `Bootstrap Failed on ${nodeSnapshot.id} (${currentStep})`,
              message: `${cmd.id} | action=node.bootstrap | step=${currentStep} | ${msg}`,
            });
          } finally {
            activeSshOps.delete(opKey);
          }
        };

        void runAsyncBootstrap();

        return NextResponse.json(
          {
            ok: true,
            queued: true,
            commandId: cmd.id,
            status: "pending",
            nodeId: nodeSnapshot.id,
            detail: `Bootstrap queued in background (${cmd.id}). Monitor step progress and errors in Logs & Commands.`,
          },
          { status: 202 },
        );
      }

      if (action === "clone_repo") {
        if (!resolvedSsh || !resolvedSsh.host) {
          return NextResponse.json({ ok: false, detail: "SSH host is required to clone repository." }, { status: 400 });
        }
        const opKey = `clone:${existingNode.id}`;
        if (activeSshOps.has(opKey)) {
          return NextResponse.json({ ok: false, detail: "Another clone/sync operation is already running on this node." }, { status: 429 });
        }
        const repoUrl = (existingNode.gitRepoUrl || cfg.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git").trim();
        const branch = (existingNode.gitRepoBranch || cfg.gitRepo?.branch || "main").trim() || "main";
        const pat = cfg.gitRepo?.patEnc ? decryptServerSecret(cfg.gitRepo.patEnc) : "";
        const shellCmd = buildGitCloneCommand(repoUrl, branch, pat);
        const validated = validateSshTarget(resolvedSsh);
        const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");
        const nodeIdSnap = existingNode.id;
        const actorUsername = user.username;

        const qCmd = await enqueueServerCommandAsync({
          action: "node.clone_repo",
          targetNodeId: nodeIdSnap,
          requestedBy: actorUsername,
          params: { branch },
        });
        activeSshOps.add(opKey);
        void appendTrafficLog({
          username: actorUsername,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: 202,
          detail: `clone_repo queued cmd=${qCmd.id} node=${nodeIdSnap} branch=${branch}`,
        });
        void (async () => {
          try {
            await updateServerCommandProgressAsync({
              id: qCmd.id,
              status: "running",
              claimedBy: "web-background-runner",
              startedAt: new Date().toISOString(),
              result: `Cloning/pulling ${branch} on ${nodeIdSnap}...`,
            });
            const { stdout } = await runSshRemote(validated, shellCmd, 180000);
            const summary = redactBootstrapDetail(stdout.trim().slice(-400) || `Synced ${repoUrl} (${branch})`);
            await updateServerCommandProgressAsync({ id: qCmd.id, status: "succeeded", result: summary, completedAt: new Date().toISOString() });
            appendBootstrapAuditLog(dataRoot, { level: "info", category: "clone_repo", nodeId: nodeIdSnap, commandId: qCmd.id, action: "node.clone_repo", status: "succeeded", detail: summary });
            void appendTrafficLog({ username: actorUsername, category: "ADMIN", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 200, detail: `clone_repo succeeded cmd=${qCmd.id} node=${nodeIdSnap}` });
          } catch (err) {
            const msg = redactBootstrapDetail(err instanceof Error ? err.message : "Git clone failed.");
            await updateServerCommandProgressAsync({ id: qCmd.id, status: "failed", result: `FAILED node.clone_repo: ${msg}`, completedAt: new Date().toISOString() });
            appendBootstrapAuditLog(dataRoot, { level: "error", category: "error_trace", nodeId: nodeIdSnap, commandId: qCmd.id, action: "node.clone_repo", status: "failed", detail: msg });
            void appendTrafficLog({ username: actorUsername, category: "ADMIN", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 502, detail: `clone_repo failed cmd=${qCmd.id} node=${nodeIdSnap}` });
            void recordErrorLog({ username: actorUsername, source: "api-admin-server-control-provision", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 502, error: err, context: { commandId: qCmd.id, nodeId: nodeIdSnap, action: "node.clone_repo" } });
            void sendAlertNotification({ severity: "warn", eventKey: `clone_fail:${nodeIdSnap}`, title: `Clone/Pull Failed on ${nodeIdSnap}`, message: `${qCmd.id}: ${msg}` });
          } finally {
            activeSshOps.delete(opKey);
          }
        })();

        return NextResponse.json(
          { ok: true, queued: true, commandId: qCmd.id, status: "pending", nodeId: nodeIdSnap, detail: `Clone/pull queued in background (${qCmd.id}). Monitor progress in Logs & Commands.` },
          { status: 202 },
        );
      }

      const cronFiles: NodeCronFile[] = sanitizeCronFiles(body.cronFiles ?? existingNode.cronFiles);

      if (action === "probe_services") {
        const res = await probeNodeLiveServicesViaSsh({
          nodeId: existingNode.id,
          ssh: resolvedSsh,
        });
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: res.ok ? 200 : 502,
          detail: `probe_services node=${existingNode.id} mode=${res.mode} ok=${res.ok}`,
        });
        return NextResponse.json(res, { status: res.ok ? 200 : 502 });
      }

      if (action === "sync_worker_cron") {
        const rawWorkerAction = String(body.workerAction || "start").trim();
        const workerAction: "start" | "restart" | "stop" =
          rawWorkerAction === "stop" ? "stop" : rawWorkerAction === "restart" ? "restart" : "start";
        const effectiveCronFiles: NodeCronFile[] =
          workerAction === "stop"
            ? cronFiles.filter((f) => f !== "mysql-queue-worker" && f !== "scheduled-jobs-runner")
            : cronFiles;
        const token = decryptServerSecret(existingNode.agentTokenEnc);
        const cronResult = await provisionNodeCrontab({
          nodeId: existingNode.id,
          cronFiles: effectiveCronFiles,
          token,
          ssh: resolvedSsh,
        }).catch((err) => ({
          ok: false,
          mode: resolvedSsh?.host ? ("ssh" as const) : ("local" as const),
          user: "unknown",
          blockApplied: "",
          crontab: "",
          detail: err instanceof Error ? err.message : "Failed to sync crontab block.",
        }));
        const command = await enqueueServerCommandAsync({
          action: `worker.${workerAction}`,
          targetNodeId: existingNode.id,
          params: {
            cronFiles: effectiveCronFiles,
            cronSynced: cronResult.ok,
            mode: cronResult.mode,
          },
          requestedBy: user.username,
        });
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: 200,
          detail: `sync_worker_cron node=${existingNode.id} workerAction=${workerAction} cronOk=${cronResult.ok}`,
        });
        return NextResponse.json({
          ok: true,
          nodeId: existingNode.id,
          workerAction,
          command,
          cron: cronResult,
        });
      }

      if (action === "provision_cron") {
        const token = decryptServerSecret(existingNode.agentTokenEnc);
        const res = await provisionNodeCrontab({
          nodeId: existingNode.id,
          cronFiles,
          token,
          ssh: resolvedSsh,
        });
        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: res.ok ? 200 : 502,
          detail: `provision_cron node=${existingNode.id} mode=${res.mode} user=${res.user} ok=${res.ok}`,
        });
        return NextResponse.json(res);
      }

      if (action === "generate_and_register") {
        const rawToken = crypto.randomBytes(24).toString("base64url");
        const tokenHash = crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
        const tokenPreview = `••••${rawToken.slice(-4)}`;
        const nextNodes = cfg.nodes.map((n) =>
          n.id === existingNode.id
            ? {
                ...n,
                authMode: "token" as const,
                agentTokenEnc: encryptServerSecret(rawToken),
                agentTokenHash: tokenHash,
                agentTokenPreview: tokenPreview,
                cronFiles,
              }
            : n,
        );
        const updated = { ...cfg, nodes: nextNodes, updatedAt: new Date().toISOString(), updatedBy: user.username };
        writeServerControlConfigAtomic(updated);
        if (isU3Enabled()) {
          void uploadServerControlConfigToU3(`${JSON.stringify(updated, null, 2)}\n`);
        }

        let cronResult = null;
        if (body.autoRegisterCron !== false) {
          cronResult = await provisionNodeCrontab({
            nodeId: existingNode.id,
            cronFiles,
            token: rawToken,
            ssh: resolvedSsh,
          }).catch((err) => ({
            ok: false,
            mode: resolvedSsh?.host ? "ssh" : "local",
            user: "unknown",
            blockApplied: "",
            crontab: "",
            detail: err instanceof Error ? err.message : "Auto-register crontab failed.",
          }));
        }

        void appendTrafficLog({
          username: user.username,
          category: "ADMIN",
          method: "POST",
          path: "/api/admin/server-control/nodes/provision",
          status: 200,
          detail: `generate_and_register node=${existingNode.id} cronOk=${Boolean(cronResult?.ok)}`,
        });

        return NextResponse.json({
          ok: true,
          nodeId: existingNode.id,
          token: rawToken,
          tokenPreview,
          cron: cronResult,
        });
      }

      return NextResponse.json({ error: "Invalid action." }, { status: 400 });
    } catch (err) {
      void recordErrorLog({
        username: user.username,
        source: "api-admin-server-control-nodes-provision",
        method: "POST",
        path: "/api/admin/server-control/nodes/provision",
        status: 500,
        error: err,
      });
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Provisioning request failed." },
        { status: 500 },
      );
    } finally {
      if (acquiredLockKey) activeSshOps.delete(acquiredLockKey);
    }
  });
}
