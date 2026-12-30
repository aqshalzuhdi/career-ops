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

interface ParsedRespReply {
  kind: "+" | "-" | ":" | "$";
  value: string | null;
  bytesRead: number;
}

function tryParseRespReply(buf: Buffer, offset = 0): ParsedRespReply | null {
  if (offset >= buf.length) return null;
  const prefix = String.fromCharCode(buf[offset]) as "+" | "-" | ":" | "$";
  const lineEnd = buf.indexOf("\r\n", offset);
  if (lineEnd === -1) return null;
  const line = buf.slice(offset + 1, lineEnd).toString("utf8");

  if (prefix === "+" || prefix === "-" || prefix === ":") {
    return { kind: prefix, value: line, bytesRead: lineEnd + 2 - offset };
  }
  if (prefix === "$") {
    const len = Number(line);
    if (!Number.isFinite(len) || len < 0) {
      return { kind: "$", value: null, bytesRead: lineEnd + 2 - offset };
    }
    const payloadStart = lineEnd + 2;
    const payloadEnd = payloadStart + len;
    if (buf.length < payloadEnd + 2) return null;
    const value = buf.slice(payloadStart, payloadEnd).toString("utf8");
    return { kind: "$", value, bytesRead: payloadEnd + 2 - offset };
  }
  return { kind: "-", value: `Unsupported RESP prefix: ${prefix}`, bytesRead: buf.length - offset };
}

async function sendRedisCommands(commands: string[][], timeoutMs = 2000): Promise<ParsedRespReply[]> {
  const cfg = getActiveRedisProfile(readServerControlConfig());
  if (!cfg.enabled || !cfg.host) return [];
  const password = decryptServerSecret(cfg.secretEnc);
  const authCmds: string[][] = [];
  if (password) {
    authCmds.push(cfg.username ? ["AUTH", cfg.username, password] : ["AUTH", password]);
  }
  const allCmds = [...authCmds, ...commands];
  const rejectUnauthorized = process.env.CO_REDIS_TLS_REJECT_UNAUTHORIZED !== "0";

  return new Promise((resolve) => {
    const socket = cfg.tls
      ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized, timeout: timeoutMs })
      : net.createConnection({ host: cfg.host, port: cfg.port, timeout: timeoutMs });

    let buffer = Buffer.alloc(0);
    const replies: ParsedRespReply[] = [];
    let settled = false;
    const finish = (out: ParsedRespReply[]) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(out);
    };

    socket.on("timeout", () => finish([]));
    socket.on("error", () => finish([]));
    socket.once(cfg.tls ? "secureConnect" : "connect", () => {
      for (const cmd of allCmds) {
        socket.write(encodeRespCommand(cmd));
      }
    });
    socket.on("data", (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      let offset = 0;
      while (replies.length < allCmds.length) {
        const parsed = tryParseRespReply(buffer, offset);
        if (!parsed) break;
        replies.push(parsed);
        offset += parsed.bytesRead;
      }
      if (offset > 0) buffer = buffer.slice(offset);
      if (replies.length >= allCmds.length) {
        finish(replies);
      }
    });
  });
}

export async function redisCacheGet(key: string): Promise<string | null> {
  try {
    const cfg = getActiveRedisProfile(readServerControlConfig());
    if (!cfg.enabled) return null;
    const replies = await sendRedisCommands([["GET", `${cfg.keyPrefix}${key}`]]);
    const last = replies[replies.length - 1];
    if (!last || last.kind === "-") return null;
    return last.value;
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
    const last = replies[replies.length - 1];
    return Boolean(last && last.kind === "+" && last.value === "OK");
  } catch {
    return false;
  }
}

export async function redisCacheDel(key: string): Promise<boolean> {
  try {
    const cfg = getActiveRedisProfile(readServerControlConfig());
    if (!cfg.enabled) return false;
    const replies = await sendRedisCommands([["DEL", `${cfg.keyPrefix}${key}`]]);
    const last = replies[replies.length - 1];
    return Boolean(last && last.kind === ":");
  } catch {
    return false;
  }
}
