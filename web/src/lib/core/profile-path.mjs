
import path from "node:path";

function resolveOverride(value, root) {
  return path.resolve(root, value);
}

export function getProfilePath(root, { explicitRoot = false, env = process.env } = {}) {
  const override = explicitRoot ? undefined : env.CAREER_OPS_PROFILE?.trim();
  return override ? resolveOverride(override, root) : path.join(root, "config", "profile.yml");
}

export function coreProfileEnv(root, env = process.env) {
  return env.CAREER_OPS_PROFILE?.trim()
    ? { ...env, CAREER_OPS_PROFILE: getProfilePath(root, { env }) }
    : { ...env };
}

export const DEFAULT_PROFILE_REF = "config/profile.yml";

export function profileRef(root, { env = process.env } = {}) {
  return env.CAREER_OPS_PROFILE?.trim() ? getProfilePath(root, { env }) : DEFAULT_PROFILE_REF;
}

export function profileNote(ref) {
  return ref === DEFAULT_PROFILE_REF
    ? ""
    : `Profile location: the profile for this install is ${ref}, not ${DEFAULT_PROFILE_REF}. Wherever this prompt or a file you read names ${DEFAULT_PROFILE_REF}, read ${ref} instead.\n\n`;
}
