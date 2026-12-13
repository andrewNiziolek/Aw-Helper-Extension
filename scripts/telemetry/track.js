// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/track.js — analytics client for extension pages and content scripts
// Forwards to the service worker (scripts/telemetry/analytics.js), which validates against the allowlist.
// Call awhTrack() explicitly from existing handlers; never from a global click listener.

function awhTrack(name, params = {}) {
  try {
    chrome.runtime.sendMessage({ type: "AWH_TRACK", name, params }, () => {
      void chrome.runtime.lastError; // SW sends no response; ignore the closed port
    });
  } catch {
    // extension context invalidated (extension reloaded); drop the event
  }
}

// Once per page / panel lifetime per key
function awhTrackOnce(key, name, params) {
  const seen = (self.__awhOnce ||= new Set());
  if (seen.has(key)) return;
  seen.add(key);
  awhTrack(name, params);
}

self.awhTrack     = awhTrack;
self.awhTrackOnce = awhTrackOnce;

// Extension pages only: in a content script, window errors include the host page's own errors
if (location.protocol === "chrome-extension:") {
  self.addEventListener("error", e => awhTrack("extension_error", {
    where:  document.documentElement?.dataset.awhSurface || "unknown",
    result: String(e.error?.name || "Error").slice(0, 40)
  }));
}
