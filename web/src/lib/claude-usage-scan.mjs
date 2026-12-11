

import fsPromises from "node:fs/promises";
import path from "node:path";
import { claudeUsageTokens } from "./claude-usage.mjs";

const HOUR = 3600 * 1000;

const CHUNK_BYTES = 1 << 20;

const STAT = { bigint: true };

export function createUsageScanner({ root, now = Date.now, fs = fsPromises }) {
  
  const files = new Map();
  let inFlight = null;

  async function* walk(dir) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) yield* walk(p);
      else if (e.isFile() && e.name.endsWith(".jsonl")) yield p;
    }
  }

  function parseLines(entry, bytes) {
    for (const line of bytes.toString("utf8").split("\n")) {
      if (!line.includes('"usage"')) continue;
      let d;
      try {
        d = JSON.parse(line);
      } catch {
        continue;
      }
      const u = d?.message?.usage;
      const ts = d?.timestamp ? Date.parse(d.timestamp) : NaN;
      if (!u || Number.isNaN(ts)) continue;

      const id = d.message?.id;
      const key = id ? `${id}:${d.requestId ?? ""}` : null;
      entry.events.push({ ts, tokens: claudeUsageTokens(u), key });
    }
  }

  async function readAppended(handle, entry, size) {
    let pos = entry.offset;
    let carry = Buffer.alloc(0);
    while (pos < size) {
      const want = Math.min(CHUNK_BYTES, size - pos);
      const buf = Buffer.allocUnsafe(want);
      let got = 0;
      while (got < want) {
        const { bytesRead } = await handle.read(buf, got, want - got, pos + got);
        if (bytesRead === 0) break;
        got += bytesRead;
      }
      if (got === 0) break;
      pos += got;
      const data = carry.length ? Buffer.concat([carry, buf.subarray(0, got)]) : buf.subarray(0, got);
      const end = data.lastIndexOf(0x0a);
      if (end === -1) {
        carry = data;
      } else {

        parseLines(entry, data.subarray(0, end));
        entry.offset += end + 1;
        carry = data.subarray(end + 1);
      }
      if (got < want) break;
    }
    return pos;
  }

  async function scan() {
    const t = now();
    const w5 = t - 5 * HOUR;
    const w7 = t - 7 * 24 * HOUR;
    const cutoffMtime = w7 - HOUR;
    const present = new Set();
    for await (const file of walk(root)) {
      let st;
      try {
        st = await fs.stat(file, STAT);
      } catch {
        continue;
      }
      if (Number(st.mtimeMs) < cutoffMtime) continue;
      present.add(file);
      const cached = files.get(file);

      if (cached && cached.ino === st.ino && cached.size === Number(st.size) && cached.mtimeNs === st.mtimeNs) continue;
      let handle;
      try {
        handle = await fs.open(file, "r");
      } catch {
        continue;
      }
      try {

        const hs = await handle.stat(STAT);
        const size = Number(hs.size);
        let entry = cached;
        const rewritten = !entry
          || entry.ino !== hs.ino
          || size < entry.offset
          || (size === entry.size && hs.mtimeNs !== entry.mtimeNs);
        if (rewritten) {
          entry = { offset: 0, size: 0, mtimeNs: 0n, ino: hs.ino, events: [] };
          files.set(file, entry);
        }

        entry.size = await readAppended(handle, entry, size);
        entry.mtimeNs = hs.mtimeNs;
      } catch {

      } finally {
        await handle.close().catch(() => {});
      }
    }
    let t5 = 0;
    let t7 = 0;
    let m5 = 0;
    let m7 = 0;

    const by7 = new Map();
    const by5 = new Map();
    const keep = (map, e) => {
      const prev = map.get(e.key);
      if (!prev || e.tokens > prev.tokens) map.set(e.key, e);
    };
    for (const [file, entry] of files) {
      if (!present.has(file)) {
        files.delete(file);
        continue;
      }
      entry.events = entry.events.filter((e) => e.ts >= w7);
      for (const e of entry.events) {
        if (!e.key) {

          t7 += e.tokens;
          m7 += 1;
          if (e.ts >= w5) {
            t5 += e.tokens;
            m5 += 1;
          }
          continue;
        }
        keep(by7, e);
        if (e.ts >= w5) keep(by5, e);
      }
    }
    for (const e of by7.values()) {
      t7 += e.tokens;
      m7 += 1;
    }
    for (const e of by5.values()) {
      t5 += e.tokens;
      m5 += 1;
    }
    return { window5h: { tokens: t5, messages: m5 }, window7d: { tokens: t7, messages: m7 }, computedAt: t };
  }

  return {
    
    compute() {
      if (!inFlight) inFlight = scan().finally(() => { inFlight = null; });
      return inFlight;
    },
  };
}
