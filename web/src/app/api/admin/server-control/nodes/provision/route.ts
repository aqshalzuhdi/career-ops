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
import { enqueueServerCommandAsync } from "@/lib/server-control-queue";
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
        activeSshOps.add(opKey);
        try {
          const validated = validateSshTarget(resolvedSsh);
          const cmd = action === "rollback_deploy"
            ? buildRollbackCommand(String(body.commitSha || ""))
            : buildZeroDowntimeDeployCommand(String(body.branch || existingNode.gitRepoBranch || cfg.gitRepo?.branch || "main"), Boolean(body.runNpmCi));
          const { stdout } = await runSshRemote(validated, cmd, 360000);
          if (readAlertsConfig().thresholds.notifyDeploy) void sendAlertNotification({
            severity: "info",
            eventKey: `deploy:${existingNode.id}`,
            title: `${action === "rollback_deploy" ? "Rollback" : "Deploy"} Completed on ${existingNode.id}`,
            message: stdout.trim().slice(-240) || "Completed successfully.",
          });
          void appendTrafficLog({
            username: user.username,
            category: "ADMIN",
            method: "POST",
            path: "/api/admin/server-control/nodes/provision",
            status: 200,
            detail: `${action} node=${existingNode.id}`,
          });
          return NextResponse.json({ ok: true, nodeId: existingNode.id, output: stdout.slice(-8000) });
        } catch (depErr) {
          const msg = depErr instanceof Error ? depErr.message : String(depErr);
          if (readAlertsConfig().thresholds.notifyDeploy) void sendAlertNotification({
            severity: "critical",
            eventKey: `deploy_fail:${existingNode.id}`,
            title: `${action === "rollback_deploy" ? "Rollback" : "Deploy"} Failed on ${existingNode.id}`,
            message: msg,
          });
          throw depErr;
        } finally {
          activeSshOps.delete(opKey);
        }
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
        activeSshOps.add(opKey);
        const steps: Array<{ step: string; ok: boolean; detail: string }> = [];
        try {
          const validated = validateSshTarget(resolvedSsh);
          const cfToken = existingNode.cfTunnelTokenEnc ? decryptServerSecret(existingNode.cfTunnelTokenEnc) : "";
          const repoUrl = (existingNode.gitRepoUrl || cfg.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git").trim();
          const branch = (existingNode.gitRepoBranch || cfg.gitRepo?.branch || "main").trim() || "main";
          const pat = cfg.gitRepo?.patEnc ? decryptServerSecret(cfg.gitRepo.patEnc) : "";
          const dataRoot = process.env.CAREER_OPS_DATA_ROOT?.trim() || path.resolve(process.cwd(), "..");

          // Step 1: Prerequisites (git, curl, cron, flock, ssh, sshpass, Node.js 22 LTS, optional cloudflared)
          try {
            const { stdout } = await runSshRemote(validated, buildPrerequisitesInstallCommand(Boolean(cfToken)), 180000);
            steps.push({ step: "prerequisites", ok: true, detail: stdout.trim().split(/\r?\n/).pop() || "ok" });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            steps.push({ step: "prerequisites", ok: false, detail: msg });
            throw new Error(`Prerequisites failed: ${msg}`);
          }

          // Step 2: Clone / Pull repository
          try {
            const { stdout } = await runSshRemote(validated, buildGitCloneCommand(repoUrl, branch, pat), 180000);
            steps.push({ step: "clone_repo", ok: true, detail: stdout.trim().slice(-200) || `Synced ${repoUrl} (${branch})` });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            steps.push({ step: "clone_repo", ok: false, detail: msg });
            throw new Error(`Clone failed: ${msg}`);
          }

          // Step 3: Shared env sync + node-specific .env.agent generation
          let nodeToken = existingNode.agentTokenEnc ? decryptServerSecret(existingNode.agentTokenEnc) : "";
          if (!nodeToken) {
            nodeToken = `co_node_${crypto.randomBytes(12).toString("hex")}`;
            const tokenHash = crypto.createHash("sha256").update(nodeToken, "utf8").digest("hex");
            const tokenPreview = `••••${nodeToken.slice(-4)}`;
            const nextNodes = cfg.nodes.map((n) =>
              n.id === existingNode.id
                ? { ...n, authMode: "token" as const, agentTokenEnc: encryptServerSecret(nodeToken), agentTokenHash: tokenHash, agentTokenPreview: tokenPreview }
                : n,
            );
            const updatedCfg = { ...cfg, nodes: nextNodes, updatedAt: new Date().toISOString(), updatedBy: user.username };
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
            const envCmd = buildBootstrapEnvCommand(sharedFiles, existingNode.id, nodeToken);
            const { stdout } = await runSshRemote(validated, envCmd, 30000);
            steps.push({ step: "env_setup", ok: true, detail: stdout.trim().split(/\r?\n/).join(", ") || "ok" });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            steps.push({ step: "env_setup", ok: false, detail: msg });
            throw new Error(`Env setup failed: ${msg}`);
          }

          // Step 4: npm ci, next build (1024MB), start cron & co-run.sh, healthcheck
          try {
            const { stdout } = await runSshRemote(validated, buildBootstrapBuildAndStartCommand(), 420000);
            const healthOk = stdout.includes("health_ok=1");
            steps.push({ step: "build_and_start", ok: healthOk, detail: healthOk ? "Build OK, cron & co-run started, :3090 healthy" : `Build finished; healthcheck warming up (${stdout.trim().slice(-120)})` });
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            steps.push({ step: "build_and_start", ok: false, detail: msg });
            throw new Error(`Build/start failed: ${msg}`);
          }

          // Step 5: Cloudflare Tunnel (optional when node token is set)
          if (cfToken) {
            try {
              await runSshRemote(validated, buildTunnelStartCommand(cfToken), 20000);
              steps.push({ step: "cloudflare_tunnel", ok: true, detail: "cloudflared started with node token" });
            } catch (err) {
              steps.push({ step: "cloudflare_tunnel", ok: false, detail: err instanceof Error ? err.message : String(err) });
            }
          } else {
            steps.push({ step: "cloudflare_tunnel", ok: true, detail: "skipped (no per-node tunnel token)" });
          }

          // Step 6: Provision managed crontab block (full /usr/bin/node path)
          const cronFilesBoot: NodeCronFile[] = sanitizeCronFiles(body.cronFiles ?? existingNode.cronFiles);
          try {
            const cronRes = await provisionNodeCrontab({
              nodeId: existingNode.id,
              cronFiles: cronFilesBoot,
              token: nodeToken,
              ssh: resolvedSsh,
            });
            steps.push({ step: "crontab", ok: cronRes.ok, detail: cronRes.detail });
          } catch (err) {
            steps.push({ step: "crontab", ok: false, detail: err instanceof Error ? err.message : String(err) });
          }

          // Step 7: Live service probe verification
          const probeRes = await probeNodeLiveServicesViaSsh({ nodeId: existingNode.id, ssh: resolvedSsh });
          steps.push({ step: "verify", ok: probeRes.ok, detail: probeRes.detail });

          const allOk = steps.every((s) => s.ok);
          void appendTrafficLog({
            username: user.username,
            category: "ADMIN",
            method: "POST",
            path: "/api/admin/server-control/nodes/provision",
            status: allOk ? 200 : 207,
            detail: `bootstrap_node node=${existingNode.id} ok=${allOk}`,
          });
          if (readAlertsConfig().thresholds.notifyDeploy) {
            void sendAlertNotification({
              severity: allOk ? "info" : "warn",
              eventKey: `bootstrap:${existingNode.id}`,
              title: `Bootstrap ${allOk ? "Completed" : "Partial"} on ${existingNode.id}`,
              message: steps.map((s) => `${s.ok ? "OK" : "FAIL"}:${s.step}`).join(", "),
            });
          }
          return NextResponse.json({
            ok: allOk,
            nodeId: existingNode.id,
            steps,
            detail: allOk ? `Node ${existingNode.id} bootstrapped and healthy.` : "Bootstrap completed with warnings; check step details.",
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Bootstrap failed.";
          void recordErrorLog({ username: user.username, source: "api-admin-server-control-bootstrap", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 502, error: err });
          return NextResponse.json({ ok: false, nodeId: existingNode.id, steps, detail: msg }, { status: 502 });
        } finally {
          activeSshOps.delete(opKey);
        }
      }

      if (action === "clone_repo") {
        if (!resolvedSsh || !resolvedSsh.host) {
          return NextResponse.json({ ok: false, detail: "SSH host is required to clone repository." }, { status: 400 });
        }
        const opKey = `clone:${existingNode.id}`;
        if (activeSshOps.has(opKey)) {
          return NextResponse.json({ ok: false, detail: "Another clone/sync operation is already running on this node." }, { status: 429 });
        }
        activeSshOps.add(opKey);
        try {
          const repoUrl = (existingNode.gitRepoUrl || cfg.gitRepo?.url || "https://github.com/aqshalzuhdi/career-ops.git").trim();
          const branch = (existingNode.gitRepoBranch || cfg.gitRepo?.branch || "main").trim() || "main";
          const pat = cfg.gitRepo?.patEnc ? decryptServerSecret(cfg.gitRepo.patEnc) : "";
          const cmd = buildGitCloneCommand(repoUrl, branch, pat);
          const validated = validateSshTarget(resolvedSsh);
          const { stdout } = await runSshRemote(validated, cmd, 180000);
          void appendTrafficLog({
            username: user.username,
            category: "ADMIN",
            method: "POST",
            path: "/api/admin/server-control/nodes/provision",
            status: 200,
            detail: `clone_repo node=${existingNode.id} branch=${branch}`,
          });
          return NextResponse.json({ ok: true, detail: stdout.trim().slice(-400) || `Synced ${repoUrl} (${branch})` });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Git clone failed.";
          void recordErrorLog({ username: user.username, source: "api-admin-server-control-provision", method: "POST", path: "/api/admin/server-control/nodes/provision", status: 502, error: err });
          return NextResponse.json({ ok: false, detail: msg }, { status: 502 });
        } finally {
          activeSshOps.delete(opKey);
        }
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
