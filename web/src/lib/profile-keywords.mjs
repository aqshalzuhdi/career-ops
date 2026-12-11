

import { explicitSeniority, SENIORITY_ORDER } from "./seniority.mjs";

export function profileTargetKeywords(profile) {
  const roles = profile && typeof profile === "object" ? profile.target_roles : null;
  if (!roles || typeof roles !== "object") return [];
  return [
    ...(Array.isArray(roles.primary) ? roles.primary : []),
    ...(Array.isArray(roles.archetypes) ? roles.archetypes.map((a) => a && a.name) : []),
  ].filter((k) => typeof k === "string");
}

export function profileAuthorizedRegions(profile) {
  const loc = profile && typeof profile === "object" ? profile.location : null;
  if (!loc || typeof loc !== "object") return [];
  const out = [
    ...(Array.isArray(loc.authorized_in) ? loc.authorized_in : []),
    ...(typeof loc.country === "string" ? [loc.country] : []),
  ].filter((r) => typeof r === "string" && r.trim());
  return [...new Set(out.map((r) => r.trim().toLowerCase()))];
}

export function profileTargetSeniority(profile) {
  const roles = profile && typeof profile === "object" ? profile.target_roles : null;
  if (!roles || typeof roles !== "object") return null;
  const phrases = [
    ...(Array.isArray(roles.archetypes) ? roles.archetypes.map((a) => a && a.level) : []),
    ...(Array.isArray(roles.primary) ? roles.primary : []),
  ].filter((s) => typeof s === "string");
  let boundary = null;
  for (const phrase of phrases) {

    for (const tok of phrase.split(/[\s/,()+&-]+/)) {
      const s = explicitSeniority(tok);
      if (s && (boundary == null || SENIORITY_ORDER.indexOf(s) > SENIORITY_ORDER.indexOf(boundary))) boundary = s;
    }
  }
  return boundary;
}
