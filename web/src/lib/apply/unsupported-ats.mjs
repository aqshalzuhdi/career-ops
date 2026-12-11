import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveCodeRoot, resolveRootScript } from "../core/code-root.mjs";
import { checklistHrefFor } from "./checklist-href.mjs";
import { matchHandoffHost, readHandoffHosts } from "./handoff-hosts.mjs";

export { checklistHrefFor };

let vendorModule = null;

const LABELS = {
  workday: "Workday",
  icims: "iCIMS",
  ultipro: "UKG",
};

function atsVendorFile() {
  const explicit = (process.env.CAREER_OPS_CODE_ROOT || "").trim();
  if (explicit) return resolveRootScript(resolveCodeRoot(process.cwd(), process.env), "ats-vendor");

  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolveRootScript(resolveCodeRoot(process.cwd(), process.env), "ats-vendor"),
    resolveRootScript(path.resolve(process.cwd()), "ats-vendor"),
    resolveRootScript(path.resolve(here, "../../../.."), "ats-vendor"),
  ];
  return candidates.find((file) => existsSync(file)) || candidates[0];
}

function loadAtsVendor() {
  if (!vendorModule) {
    const file = atsVendorFile();
    const pending = import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(file).href).then(
      (mod) => mod,
      (err) => {
        if (vendorModule === pending) vendorModule = null;
        throw err;
      },
    );
    vendorModule = pending;
  }
  return vendorModule;
}

export function unsupportedAtsMessage(hit, opened = false) {
  const label = typeof hit === "string" ? hit : hit.label;
  if (typeof hit === "object" && hit.vendor === "handoff") {
    const lead = `This posting is on ${label}, which you listed in apply.handoff_hosts (config/profile.yml) as a site you sign in to yourself. Career-ops does not drive it in the app`;
    return opened ? `${lead}. The window was closed.` : `${lead}, so no browser was opened.`;
  }
  const lead = `This posting is on ${label}. Career-ops cannot fill Workday, iCIMS, or UKG forms in the app`;
  return opened ? `${lead}. The window was closed.` : `${lead}, so no browser was opened.`;
}

export async function unsupportedInAppAts(url, opts = {}) {
  const { atsVendorOf } = await loadAtsVendor();
  const vendor = atsVendorOf(url);
  if (typeof vendor === "string" && Object.hasOwn(LABELS, vendor)) {
    return {
      vendor:  (vendor),
      label: LABELS[vendor],
      postingUrl: new URL(String(url).trim()).href,
    };
  }
  const host = matchHandoffHost(url, opts.handoffHosts ?? readHandoffHosts());
  if (!host) return null;
  return { vendor: "handoff", label: host, postingUrl: new URL(String(url).trim()).href };
}

export function unsupportedSessionJson(hit, applicationNumber, opened = false) {
  
  const body = {
    unsupported: true,
    vendor: hit.vendor,
    label: hit.label,
    postingUrl: hit.postingUrl,
    message: unsupportedAtsMessage(hit, opened),
  };
  const checklistHref = checklistHrefFor(applicationNumber);
  if (checklistHref) body.checklistHref = checklistHref;
  return body;
}
