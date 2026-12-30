import crypto from "node:crypto";
import { execFile } from "node:child_process";
import tls from "node:tls";
import { promisify } from "node:util";
import { decryptServerSecret, readServerControlConfig } from "@/lib/server-control-store";

const execFileAsync = promisify(execFile);

export interface CertExpiryItem {
  label: string;
  source: "https" | "db_ca_pem";
  subject: string;
  validTo: string | null;
  daysLeft: number | null;
  status: "ok" | "warn" | "critical" | "error";
  authorized?: boolean;
  authError?: string;
  detail?: string;
}

export interface ListeningPortItem {
  proto: string;
  localAddr: string;
}

function classifyDaysLeft(days: number | null): "ok" | "warn" | "critical" | "error" {
  if (days === null) return "error";
  if (days <= 7) return "critical";
  if (days <= 30) return "warn";
  return "ok";
}

function checkHttpsCert(label: string, rawUrl: string, timeoutMs = 6000): Promise<CertExpiryItem> {
  return new Promise((resolve) => {
    let host = "";
    let port = 443;
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== "https:") {
        return resolve({ label, source: "https", subject: rawUrl, validTo: null, daysLeft: null, status: "error", detail: "URL is not HTTPS" });
      }
      host = u.hostname;
      port = Number(u.port || 443);
    } catch {
      return resolve({ label, source: "https", subject: rawUrl, validTo: null, daysLeft: null, status: "error", detail: "Invalid URL" });
    }

    const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout: timeoutMs }, () => {
      try {
        const cert = sock.getPeerCertificate();
        sock.destroy();
        if (!cert || !cert.valid_to) {
          return resolve({ label, source: "https", subject: host, validTo: null, daysLeft: null, status: "error", detail: "No certificate returned" });
        }
        const expMs = Date.parse(cert.valid_to);
        const daysLeft = Number.isFinite(expMs) ? Math.floor((expMs - Date.now()) / 86_400_000) : null;
        const authorized = Boolean(sock.authorized);
        const authError = authorized ? undefined : String(sock.authorizationError || "Untrusted certificate chain");
        const baseStatus = classifyDaysLeft(daysLeft);
        const status = !authorized && baseStatus === "ok" ? "warn" : baseStatus;
        resolve({
          label,
          source: "https",
          subject: (Array.isArray(cert.subject?.CN) ? cert.subject.CN.join(", ") : cert.subject?.CN) || host,
          validTo: Number.isFinite(expMs) ? new Date(expMs).toISOString() : cert.valid_to,
          daysLeft,
          status,
          authorized,
          authError,
          detail: authError,
        });
      } catch (err) {
        sock.destroy();
        resolve({ label, source: "https", subject: host, validTo: null, daysLeft: null, status: "error", detail: err instanceof Error ? err.message : String(err) });
      }
    });
    sock.on("timeout", () => {
      sock.destroy();
      resolve({ label, source: "https", subject: host, validTo: null, daysLeft: null, status: "error", detail: "TLS probe timeout" });
    });
    sock.on("error", (err) => {
      sock.destroy();
      resolve({ label, source: "https", subject: host, validTo: null, daysLeft: null, status: "error", detail: err.message });
    });
  });
}

function checkPemCert(label: string, pem: string): CertExpiryItem {
  try {
    const x509 = new crypto.X509Certificate(pem);
    const expMs = Date.parse(x509.validTo);
    const daysLeft = Number.isFinite(expMs) ? Math.floor((expMs - Date.now()) / 86_400_000) : null;
    return {
      label,
      source: "db_ca_pem",
      subject: x509.subject.replace(/\n/g, ", ").slice(0, 120),
      validTo: Number.isFinite(expMs) ? new Date(expMs).toISOString() : x509.validTo,
      daysLeft,
      status: classifyDaysLeft(daysLeft),
    };
  } catch (err) {
    return {
      label,
      source: "db_ca_pem",
      subject: label,
      validTo: null,
      daysLeft: null,
      status: "error",
      detail: err instanceof Error ? err.message : "Invalid PEM certificate",
    };
  }
}

export async function collectSecurityHygieneSnapshot(customUrls: string[] = []): Promise<{
  checkedAt: string;
  certs: CertExpiryItem[];
  listeningPorts: ListeningPortItem[];
}> {
  const cfg = readServerControlConfig();
  const httpsTargets: Array<{ label: string; url: string }> = [];
  for (const node of cfg.nodes || []) {
    if (node.healthUrl && node.healthUrl.startsWith("https://")) {
      httpsTargets.push({ label: `Node ${node.name || node.id}`, url: node.healthUrl });
    }
  }
  for (const raw of customUrls) {
    const trimmed = String(raw || "").trim();
    if (trimmed.startsWith("https://")) {
      httpsTargets.push({ label: trimmed, url: trimmed });
    }
  }

  const httpsResults = await Promise.all(
    httpsTargets.slice(0, 10).map((t) => checkHttpsCert(t.label, t.url)),
  );

  const pemResults: CertExpiryItem[] = [];
  for (const db of cfg.databases || []) {
    if (db.caCertPemEnc) {
      const pem = decryptServerSecret(db.caCertPemEnc);
      if (pem) pemResults.push(checkPemCert(`DB CA: ${db.name || db.id}`, pem));
    }
  }

  const listeningPorts: ListeningPortItem[] = [];
  try {
    const { stdout } = await execFileAsync("ss", ["-tlnH"], { timeout: 4000 });
    for (const line of stdout.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 4) {
        listeningPorts.push({ proto: "tcp", localAddr: parts[3] });
      }
    }
  } catch {
    // ss may be unavailable in minimal containers
  }

  return {
    checkedAt: new Date().toISOString(),
    certs: [...httpsResults, ...pemResults],
    listeningPorts: listeningPorts.slice(0, 30),
  };
}
