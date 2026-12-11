
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as yaml from "js-yaml";
import { resolveCodeRoot } from "../core/code-root.mjs";
import { resolveDataRoot } from "../core/data-root.mjs";
import { getProfilePath } from "../core/profile-path.mjs";

const MAX_HOSTS = 200;

function hasYamlContent(text) {
  return String(text ?? "").split("\n").some((line) => {
    const t = line.trim();
    return t !== "" && !t.startsWith("#");
  });
}

export function handoffHostsFrom(profileText) {

  if (!hasYamlContent(profileText)) return [];
  const doc = yaml.load(String(profileText));
  const apply = doc && typeof doc === "object" ?  (doc).apply : null;
  const list = apply && typeof apply === "object" ?  (apply).handoff_hosts : null;
  if (!Array.isArray(list)) return [];
  const hosts = [];
  for (const entry of list.slice(0, MAX_HOSTS)) {
    if (typeof entry !== "string") continue;
    const host = entry
      .trim()
      .toLowerCase()
      .replace(/^[a-z]+:\/\//, "")
      .replace(/\/.*$/, "")
      .replace(/^\.+|\.+$/g, "");
    if (host && /^[a-z0-9.-]+$/.test(host) && host.includes(".")) hosts.push(host);
  }
  return hosts;
}

export function matchHandoffHost(url, hosts) {
  if (!hosts.length) return null;
  let host;
  try {
    host = new URL(String(url).trim()).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return null;
  }
  return hosts.find((h) => host === h || host.endsWith(`.${h}`)) ?? null;
}

export function readHandoffHosts(env = process.env) {
  const root = resolveDataRoot(
    resolveCodeRoot(process.cwd(), env),
    (p) => {
      try {
        return fs.readFileSync(p, "utf8");
      } catch {
        return null;
      }
    },
    env,
    path.resolve,
    path.join,
    { homedir: os.homedir, realpath: fs.realpathSync, platform: process.platform },
  );
  const file = getProfilePath(root, { env });
  try {
    return handoffHostsFrom(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if ( (err)?.code === "ENOENT") return [];
    const message = err instanceof Error ? err.message : "could not read the profile";
    throw new Error(`${file}: ${message}`);
  }
}
