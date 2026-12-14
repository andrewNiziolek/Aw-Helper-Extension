// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/flags.js — remote feature flags + cohorts (service worker only; schema R6 in PLAN.md)
// Loaded by background.js after scripts/settings.js and telemetry/identity.js.
// Never throws: any failure means "flag off".

const FLAGS_URL      = "https://www.andrewniziolek.com/aw-flags.json";
const FLAGS_MAX_AGE  = 6 * 60 * 60 * 1000;
const FLAGS_CACHE    = "awh_flags_cache";
const FLAGS_NAME_RX  = /^[a-z0-9_]{1,24}$/;

const FLAGS_RETRY_MS = 15 * 60 * 1000; // after a failure, wait before refetching a stale cache

let flagsFetchPromise = null; // one in-flight fetch at a time
let flagsLastFailAt   = 0;

function flagsSemverLt(a, b) {
  const pa = String(a || "").split(".").map(n => parseInt(n || "0", 10) || 0);
  const pb = String(b || "").split(".").map(n => parseInt(n || "0", 10) || 0);
  for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0); }
  return false;
}

// Keep only well-formed entries (R6): name rule, boolean enabled, 0-100 rollout
function sanitizeFlags(raw) {
  const out = {};
  const src = (raw && typeof raw.flags === "object" && raw.flags) ? raw.flags : {};
  for (const [name, f] of Object.entries(src)) {
    if (!FLAGS_NAME_RX.test(name) || !f || typeof f !== "object") continue;
    if (typeof f.enabled !== "boolean") continue;
    if (typeof f.rollout_pct !== "number" || !(f.rollout_pct >= 0 && f.rollout_pct <= 100)) continue;
    const flag = { enabled: f.enabled, rollout_pct: f.rollout_pct };
    if (typeof f.min_version === "string") flag.min_version = f.min_version;
    if (Array.isArray(f.markets))  flag.markets  = f.markets.filter(m => typeof m === "string");
    if (Array.isArray(f.browsers)) flag.browsers = f.browsers.filter(b => typeof b === "string");
    out[name] = flag;
  }
  return out;
}

async function readFlagsCache() {
  try {
    const { [FLAGS_CACHE]: cache } = await chrome.storage.local.get(FLAGS_CACHE);
    if (cache && typeof cache.fetchedAt === "number" && cache.flags && typeof cache.flags === "object") return cache;
  } catch (e) {
    console.warn("[AWH flags] cache read failed", e?.name || "Error");
  }
  return null;
}

async function flagsURL() {
  try {
    const { awh_flags_url_override: override } = await chrome.storage.local.get("awh_flags_url_override");
    if (typeof override === "string" && /^https:\/\//i.test(override)) return override;
  } catch {
    // storage unavailable; use the default URL
  }
  return FLAGS_URL;
}

// Fetch and cache; on failure keep the old cache (none -> {})
function refreshFlags() {
  if (flagsFetchPromise) return flagsFetchPromise;
  flagsFetchPromise = (async () => {
    try {
      const res = await fetch(await flagsURL(), { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const flags = sanitizeFlags(await res.json());
      await chrome.storage.local.set({ [FLAGS_CACHE]: { fetchedAt: Date.now(), flags } });
    } catch (e) {
      console.warn("[AWH flags] fetch failed; keeping cached flags", e?.name || "Error");
      flagsLastFailAt = Date.now();
      try {
        // No cache yet: store {} so every event doesn't refetch (retried after FLAGS_MAX_AGE)
        if (!(await readFlagsCache())) await chrome.storage.local.set({ [FLAGS_CACHE]: { fetchedAt: Date.now(), flags: {} } });
      } catch {
        // storage unavailable; flags stay off
      }
    } finally {
      flagsFetchPromise = null;
    }
  })();
  return flagsFetchPromise;
}

// Cached flags, refreshed first when missing or older than 6 h
async function getFlags() {
  let cache = await readFlagsCache();
  const isStale = !cache || Date.now() - cache.fetchedAt > FLAGS_MAX_AGE;
  if (isStale && Date.now() - flagsLastFailAt > FLAGS_RETRY_MS) {
    await refreshFlags();
    cache = await readFlagsCache();
  }
  return cache?.flags || {};
}

async function flagIsOn(flag, ctx) {
  if (!flag || flag.enabled !== true) return false;
  if (!(ctx.cohort < flag.rollout_pct)) return false;
  if (flag.min_version && flagsSemverLt(ctx.version, flag.min_version)) return false;
  if (flag.markets?.length && !flag.markets.includes(ctx.market)) return false;
  if (flag.browsers?.length && !flag.browsers.includes(ctx.browser)) return false;
  return true;
}

async function flagContext() {
  const settings = typeof self.awhGetSettings === "function" ? await self.awhGetSettings() : {};
  return {
    cohort:  await self.awhGetCohort(),
    version: chrome.runtime.getManifest().version,
    market:  settings.awh_market || "unset",
    browser: self.awhGetBrowser()
  };
}

self.awhIsFlagOn = async function awhIsFlagOn(name) {
  try {
    const flags = await getFlags();
    return await flagIsOn(flags[name], await flagContext());
  } catch (e) {
    console.warn("[AWH flags] check failed", e?.name || "Error");
    return false;
  }
};

self.awhGetActiveFlags = async function awhGetActiveFlags() {
  try {
    const flags = await getFlags();
    const ctx = await flagContext();
    const active = [];
    for (const name of Object.keys(flags)) {
      if (await flagIsOn(flags[name], ctx)) active.push(name);
    }
    return active.sort();
  } catch (e) {
    console.warn("[AWH flags] list failed", e?.name || "Error");
    return [];
  }
};

// Fetch on service worker start
refreshFlags();
