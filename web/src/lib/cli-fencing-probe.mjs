

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { CODEX_REQUIRED_EXEC_FLAGS, CODEX_REQUIRED_GLOBAL_FLAGS, PI_MIN_VERSION } from "./cli-fencing.mjs";
import { prepareCliLaunch } from "./cli-launch.mjs";

const IDENTITY_FIELDS = Object.freeze(["mtimeMs", "ctimeMs", "size", "ino", "dev"]);

const probeCache = new Map();

const HELP_TIMEOUT_MS = 5_000;
const HELP_CAPTURE_BYTES = 64_000;
const SIGKILL_GRACE_MS = 1_000;

function readCliHelp(binPath, args) {
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    
    let timeout;
    
    let killTimeout;

    const finish = (output) => {
      if (settled) return;
      settled = true;
      if (timeout) clearTimeout(timeout);
      if (killTimeout) clearTimeout(killTimeout);
      resolve(output);
    };

    const appendBounded = (current, chunk) => (current + chunk.toString()).slice(-HELP_CAPTURE_BYTES);

    const child = spawn(binPath, args, { env: { ...process.env, NO_COLOR: "1" }, windowsHide: true });
    child.stdin?.end();

    child.stdout.on("data", (chunk) => {
      stdout = appendBounded(stdout, chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr = appendBounded(stderr, chunk);
    });
    child.on("error", () => {
      if (!timedOut) finish("");
    });

    child.on("close", () => finish(timedOut ? "" : `${stdout}\n${stderr}`));

    timeout = setTimeout(() => {
      timedOut = true;
      try {
        child.kill("SIGTERM");
      } catch {
        
      }

      killTimeout = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          
        }
        for (const stream of [child.stdout, child.stderr]) {
          try {
            stream?.destroy();
          } catch {
            
          }
        }
        finish("");
      }, SIGKILL_GRACE_MS);
      killTimeout.unref?.();
    }, HELP_TIMEOUT_MS);
  });
}

const OPTION_TOKEN = "-{1,2}[A-Za-z0-9?][A-Za-z0-9?-]*";

const OPTION_DECLARATION = new RegExp(
  `^(${OPTION_TOKEN})(?:,\\s*(${OPTION_TOKEN}))?(?:\\s+<[^>]+>(?:\\.\\.\\.)?)?(?:\\s{2,}(?!\\[possible values:)\\S.*?)?(?:\\s*\\[possible values:\\s*([^\\]]+)\\])?\\s*$`,
  "i",
);
const POSSIBLE_VALUES = /^\[possible values:\s*([^\]]+)\]\s*$/i;

function declaresFlag(help, flag) {
  const declaredOptions = new Set();
  
  const valuesByOption = new Map();
  
  let currentOptions = [];

  const recordValues = (values) => {
    if (!values || currentOptions.length === 0) return;
    for (const option of currentOptions) {
      const owned = valuesByOption.get(option) ?? new Set();
      for (const value of values.split(",")) owned.add(value.trim());
      valuesByOption.set(option, owned);
    }
  };

  for (const line of help.split(/\r?\n/)) {
    const trimmed = line.trim();
    const declaration = trimmed.match(OPTION_DECLARATION);
    if (declaration) {
      currentOptions = declaration.slice(1, 3).filter(Boolean);
      for (const option of currentOptions) declaredOptions.add(option);
      recordValues(declaration[3]);
      continue;
    }

    recordValues(trimmed.match(POSSIBLE_VALUES)?.[1]);
  }

  if (flag.startsWith("-")) return declaredOptions.has(flag);
  return valuesByOption.get("--sandbox")?.has(flag) ?? false;
}

export function helpSatisfiesFencing({ globalHelp, execHelp }, alsoRequiresInExec = []) {

  return (
    CODEX_REQUIRED_GLOBAL_FLAGS.every((flag) => declaresFlag(globalHelp, flag)) &&
    [...CODEX_REQUIRED_EXEC_FLAGS, ...alsoRequiresInExec].every((flag) => declaresFlag(execHelp, flag))
  );
}

function readBothHelps(binPath, identity) {
  const cached = probeCache.get(binPath);
  if (cached && IDENTITY_FIELDS.every((field) => cached[field] === identity[field])) {
    return cached.help;
  }

  
  let entry;
  const help = Promise.all([readCliHelp(binPath, ["--help"]), readCliHelp(binPath, ["exec", "--help"])])
    .then(([globalHelp, execHelp]) => {

      if ((!globalHelp.trim() || !execHelp.trim()) && probeCache.get(binPath) === entry) {
        probeCache.delete(binPath);
      }
      return { globalHelp, execHelp };
    })
    .catch(() => {
      if (probeCache.get(binPath) === entry) probeCache.delete(binPath);
      return { globalHelp: "", execHelp: "" };
    });

  entry = { ...identity, help };
  probeCache.set(binPath, entry);
  return help;
}

export function codexFencingSupported(binPath, { alsoRequiresInExec = [] } = {}) {
  let stats;

  try {
    stats = fs.statSync(binPath);
  } catch {
    return Promise.resolve(false);
  }

  const identity = Object.fromEntries(IDENTITY_FIELDS.map((field) => [field, stats[field]]));
  return readBothHelps(binPath, identity).then((help) => helpSatisfiesFencing(help, alsoRequiresInExec));
}

function parseVersion(text) {
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? match.slice(1, 4).map(Number) : null;
}

export function piVersionSatisfiesFencing(output) {
  const found = parseVersion(output);
  if (!found) return { version: null, supported: false };
  const min =  (parseVersion(PI_MIN_VERSION));
  const index = found.findIndex((part, i) => part !== min[i]);
  return { version: found.join("."), supported: index === -1 || found[index] > min[index] };
}

const piVersionCache = new Map();

function launchIdentity(binPath, launch) {

  const files = [binPath];
  if (launch.command !== binPath) files.push(launch.command === process.execPath ? launch.args[0] : launch.command);
  try {
    return JSON.stringify(
      files.map((file) => {
        const stats = fs.statSync(file);
        return IDENTITY_FIELDS.map((field) => stats[field]);
      }),
    );
  } catch {
    return null;
  }
}

function readPiVersionSync(binPath) {
  let launch;
  try {
    launch = prepareCliLaunch(binPath, ["--version"]);
  } catch {
    return "";
  }
  const identity = launchIdentity(binPath, launch);
  if (identity === null) return "";
  const cached = piVersionCache.get(binPath);
  if (cached && cached.identity === identity) return cached.version;

  const result = spawnSync(launch.command, launch.args, {
    cwd: os.tmpdir(),
    env: { ...process.env, NO_COLOR: "1" },
    encoding: "utf8",
    timeout: HELP_TIMEOUT_MS,
    killSignal: "SIGKILL",
    maxBuffer: HELP_CAPTURE_BYTES,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  const output = !result.error && result.status === 0 ? (result.stdout ?? "") : "";
  if (parseVersion(output)) piVersionCache.set(binPath, { identity, version: output });
  return output;
}

export function assertPiVersionSupported(binPath) {
  const { version, supported } = piVersionSatisfiesFencing(readPiVersionSync(binPath));
  if (supported) return;
  throw new Error(
    version === null
      ? `Could not read the version of Pi at ${binPath} (\`pi --version\` printed no version number). ` +
          `career-ops needs Pi ${PI_MIN_VERSION} or later.`
      : `Pi ${version} is too old for career-ops, which needs Pi ${PI_MIN_VERSION} or later. ` +
          "Update Pi (`pi update`) and run this again.",
  );
}
