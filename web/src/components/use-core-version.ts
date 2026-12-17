"use client";

import { useEffect, useState } from "react";

type VersionInfo = {
  version: string;
  coreVersion: string;
  channel: string;
};

let cachedVersion: VersionInfo | null = null;
let inflight: Promise<VersionInfo | null> | null = null;

function fetchVersionOnce(): Promise<VersionInfo | null> {
  if (cachedVersion) return Promise.resolve(cachedVersion);
  if (inflight) return inflight;
  inflight = fetch("/api/version", { cache: "no-store" })
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<VersionInfo>;
      const info: VersionInfo = {
        version: typeof data.version === "string" ? data.version : "",
        coreVersion: typeof data.coreVersion === "string" ? data.coreVersion : "",
        channel: typeof data.channel === "string" ? data.channel : "",
      };
      cachedVersion = info;
      return info;
    })
    .catch(() => null)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useCoreVersion(): VersionInfo | null {
  const [info, setInfo] = useState<VersionInfo | null>(cachedVersion);

  useEffect(() => {
    if (cachedVersion) {
      setInfo(cachedVersion);
      return;
    }
    let active = true;
    fetchVersionOnce().then((res) => {
      if (active && res) setInfo(res);
    });
    return () => {
      active = false;
    };
  }, []);

  return info;
}
