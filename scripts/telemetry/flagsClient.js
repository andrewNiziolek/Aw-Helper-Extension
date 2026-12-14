// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/flagsClient.js — feature flag client for Glance and Dock
// Usage: if (await awhFlag("name")) { ... }
// One AWH_GET_FLAGS round trip per page load; the service worker (telemetry/flags.js) decides.

let awhActiveFlagsPromise = null;

function awhLoadActiveFlags() {
  if (!awhActiveFlagsPromise) {
    awhActiveFlagsPromise = new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "AWH_GET_FLAGS" }, (r) => {
          if (chrome.runtime.lastError) return resolve([]);
          resolve(Array.isArray(r?.active) ? r.active : []);
        });
      } catch {
        resolve([]); // extension context invalidated
      }
    });
  }
  return awhActiveFlagsPromise;
}

async function awhFlag(name) {
  const active = await awhLoadActiveFlags();
  const isOn = active.includes(name);
  if (isOn && typeof awhTrackOnce === "function") {
    awhTrackOnce("flag_" + name, "flag_exposure", { flag: name });
  }
  return isOn;
}

self.awhFlag = awhFlag;
