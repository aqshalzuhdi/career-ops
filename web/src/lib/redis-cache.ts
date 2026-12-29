import net from "node:net";
import tls from "node:tls";
import { decryptServerSecret, getActiveRedisProfile, readServerControlConfig } from "@/lib/server-control-store";

function encodeRespCommand(args: string[]): Buffer {
  const parts: string[] = [`*${args.length}\r\n`];
  for (const arg of args) {
    const byteLen = Buffer.byteLength(arg, "utf8");
    parts.push(`$${byteLen}\r\n${arg}\r\n`);
  }
  return Buffer.from(parts.join(""), "utf8");
}

function parseSimpleRespReply(raw: string): string | null {
  if (!raw) return null;
  if (raw.startsWith("+") || raw.startsWith(":")) {
    return raw.slice(1).split("\r\n")[0] ?? null;
  }
  if (raw.startsWith("$")) {
    const nl = raw.indexOf("\r\n");
    if (nl === -1) return null;
    const len = Number(raw.slice(1, nl));
    if (len < 0) return null;
    return raw.slice(nl + 2, nl + 2 + len);
  }
  return null;
}

async function sendRedisCommands(commands: string[][], timeoutMs = 2000): Promise<string[]> {
  const cfg = getActiveRedisProfile(readServerControlConfig());
  if (!cfg.enabled || !cfg.host) return [];
  const password = decryptServerSecret(cfg.secretEnc);
  const authCmds: string[][] = [];
  if (password) {
    authCmds.push(cfg.username ? ["AUTH", cfg.username, password] : ["AUTH", password]);
  }
  const allCmds = [...authCmds, ...commands];

  return new Promise((resolve) => {
    const socket = cfg.tls
      ? tls.connect({ host: cfg.host, port: cfg.port, timeout: timeoutMs, rejectUnauthorized: false })
      : net.createConnection({ host: cfg.host, port: cfg.port, timeout: timeoutMs });

    let buffer = "";
    let settled = false;
    const finish = (replies: string[]) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(replies);
    };

    socket.on("timeout", () => finish([]));
    socket.on("error", () => finish([]));
    socket.on("connect", () => {
      for (const cmd of allCmds) {
        socket.write(encodeRespCommand(cmd));
      }
    });
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\r\n");
      if (lines.length >= allCmds.length + 1) {
        finish(buffer.split(/(?=[+\-$:])/));
      }
    });
  });
}

export async function redisCacheGet(key: string): Promise<string | null> {
  try {
    const cfg = getActiveRedisProfile(readServerControlConfig());
    if (!cfg.enabled) return null;
    const replies = await sendRedisCommands([["GET", `${cfg.keyPrefix}${key}`]]);
    const last = replies[replies.length - 1] || "";
    return parseSimpleRespReply(last);
  } catch {
    return null;
  }
}

export async function redisCacheSet(key: string, value: string, ttlSeconds?: number): Promise<boolean> {
  try {
    const cfg = getActiveRedisProfile(readServerControlConfig());
    if (!cfg.enabled) return false;
    const ttl = Math.max(5, Number(ttlSeconds || cfg.defaultTtlSeconds || 60));
    const replies = await sendRedisCommands([["SET", `${cfg.keyPrefix}${key}`, value, "EX", String(ttl)]]);
    const last = replies[replies.length - 1] || "";
    return last.startsWith("+OK");
  } catch {
    return false;
  }
}

export async function redisCacheDel(key: string): Promise<boolean> {
  try {
    const cfg = getActiveRedisProfile(readServerControlConfig());
    if (!cfg.enabled) return false;
    const replies = await sendRedisCommands([["DEL", `${cfg.keyPrefix}${key}`]]);
    const last = replies[replies.length - 1] || "";
    return last.startsWith(":");
  } catch {
    return false;
  }
}
