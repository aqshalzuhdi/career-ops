import { spawn } from "node:child_process";
import { fenceArgs } from "./cli-fencing.mjs";
import { assertPiVersionSupported } from "./cli-fencing-probe.mjs";
import { prepareCliLaunch } from "./cli-launch.mjs";
import { withSpendTierModel } from "./spend-tier-model.mjs";

export function spawnHeadlessCli(binPath, args, options, fencing) {

  if (!fencing?.cliId || !fencing?.capabilities) {
    throw new Error(
      `spawnHeadlessCli: refusing to spawn ${binPath} without {cliId, capabilities}. ` +
        "Declare what the worker needs (worker-capabilities.mjs) so its permissions can be applied.",
    );
  }
  if (fencing.cliId === "pi") assertPiVersionSupported(binPath);
  const { args: fencedArgs } = fenceArgs({ ...fencing, args });

  const launch = prepareCliLaunch(binPath, fencedArgs);

  const detached = process.platform !== "win32";

  const spawnOptions = withSpendTierModel(fencing.cliId, options);
  const child = spawn(launch.command, launch.args, { ...spawnOptions, windowsHide: true, detached });
  child.stdin?.end();
  armCliStop(child, { ...spawnOptions, windowsHide: true, detached });
  return child;
}

const CLI_STOP_GRACE_MS = 5_000;

function armCliStop(child, options) {
  if (typeof child.kill !== "function") return;
  const originalKill = child.kill.bind(child);
  
  let force = null;

  const signal = (name) => {
    if (options?.detached && child.pid && process.platform !== "win32") {
      try {
        process.kill(-child.pid, name);
        return true;
      } catch {

      }
    }
    try {
      return originalKill(name);
    } catch {
      return false;
    }
  };

  child.kill = (code) => {
    const name = code == null ? "SIGTERM" : code;
    if (name === "SIGKILL" || name === 9) {
      if (force) clearTimeout(force);
      force = null;
      return signal("SIGKILL");
    }
    const sent = signal(name);
    if ((name === "SIGTERM" || name === 15) && sent && !force) {
      force = setTimeout(() => {
        force = null;
        signal("SIGKILL");
      }, CLI_STOP_GRACE_MS);
      force.unref?.();
      child.once?.("exit", () => {

        if (options?.detached) return;
        if (force) clearTimeout(force);
        force = null;
      });
    }
    return sent;
  };
}
