// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/identity.js — install ID, cohort and browser (window + service worker)
// The install ID exists even when analytics is off: flags and cohorts depend on it.

let awhInstallIdPromise = null; // shared so concurrent first calls can't create two IDs

self.awhGetInstallId = function awhGetInstallId() {
  if (!awhInstallIdPromise) {
    awhInstallIdPromise = (async () => {
      const { awh_install_id: stored } = await chrome.storage.local.get("awh_install_id");
      if (typeof stored === "string" && stored) return stored;
      const id = crypto.randomUUID();
      await chrome.storage.local.set({ awh_install_id: id });
      return id;
    })().catch((e) => {
      awhInstallIdPromise = null; // retry on next call
      console.warn("[AWH identity] install ID unavailable", e?.name || "Error");
      return "";
    });
  }
  return awhInstallIdPromise;
};

// Stable 0-99 bucket from the install ID; awh_cohort_override (debug) wins when valid
self.awhGetCohort = async function awhGetCohort() {
  try {
    const { awh_cohort_override: override } = await chrome.storage.local.get("awh_cohort_override");
    if (Number.isInteger(override) && override >= 0 && override <= 99) return override;
  } catch {
    // storage unavailable; fall through to the computed cohort
  }
  const id = await self.awhGetInstallId();
  const hex = id.replace(/-/g, "").slice(0, 8);
  const n = parseInt(hex, 16);
  return Number.isFinite(n) ? n % 100 : 0;
};

self.awhGetBrowser = function awhGetBrowser() {
  const brands = (navigator.userAgentData?.brands || []).map(b => b.brand);
  if (brands.includes("Microsoft Edge")) return "edge";
  if (!brands.length && /Edg\//.test(navigator.userAgent || "")) return "edge";
  if (brands.includes("Google Chrome") || brands.includes("Chromium")) return "chrome";
  return "other";
};
