// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// --- Shared modules (classic service worker) ---
try { importScripts("scripts/telemetry/analyticsConfig.js"); } catch { /* absent -> analytics off */ }
try {
  importScripts("scripts/markets.js", "scripts/settings.js", "scripts/awinLinks.js", "scripts/tabLists.js");
} catch (e) {
  console.warn("[AWH] settings modules failed to load; using 3.0 defaults", e?.name || "Error");
}
try {
  importScripts("scripts/telemetry/identity.js", "scripts/telemetry/flags.js", "scripts/techConfig.js",
                "scripts/trackingDetect.js", "scripts/telemetry/reviewContext.js", "scripts/telemetry/analytics.js");
} catch (e) {
  // never let a shared module take down tab groups, badge and detection
  console.warn("[AWH analytics] shared modules failed to load; analytics off", e?.name || "Error");
}

const track = typeof self.awhTrackInternal === "function" ? self.awhTrackInternal : async () => {};

// --- Usage analytics (scripts/telemetry/analytics.js validates and no-ops when off) ---
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== "AWH_TRACK") return;
  track(msg.name, msg.params || {});
  // no sendResponse: fire-and-forget
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install" || details.reason === "update") {
    track("ext_lifecycle", { result: details.reason });
  }
});

self.addEventListener("unhandledrejection", e => track("extension_error", {
  where:  "background",
  result: String(e.reason?.name || "Error").slice(0, 40)
}));

// --- Settings (scripts/settings.js); falls back to 3.0 defaults if the module didn't load ---
const FALLBACK_SETTINGS = {
  awh_market: "unset", awh_show_update_page: true, awh_feature_badge: true, awh_tabs_focus_first: true,
  awh_tabs_disabled_impl: [], awh_tabs_disabled_ir: [], awh_clip_autoclear: "off"
};

async function getSettings() {
  if (typeof self.awhGetSettings !== "function") return { ...FALLBACK_SETTINGS };
  return self.awhGetSettings();
}

// --- Feature flags (scripts/telemetry/flags.js) ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== "AWH_GET_FLAGS") return;
  (async () => {
    let active = [];
    try {
      if (typeof self.awhGetActiveFlags === "function") active = await self.awhGetActiveFlags();
    } catch (e) {
      console.warn("[AWH flags] lookup failed", e?.name || "Error");
    }
    sendResponse({ active: Array.isArray(active) ? active : [] });
  })();
  return true; // async
});

// --- Analytics status: feedback.js reads `active` (events would really send);
//     consentPrompt.js reads `configured` (this build can send at all) ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type !== "AWH_ANALYTICS_ACTIVE") return;
  (async () => {
    let active = false;
    let configured = false;
    try {
      if (typeof self.awhAnalyticsConfigured === "function") configured = self.awhAnalyticsConfigured() === true;
      if (typeof self.awhAnalyticsActive === "function") active = (await self.awhAnalyticsActive()) === true;
    } catch (e) {
      console.warn("[AWH analytics] status lookup failed", e?.name || "Error");
    }
    sendResponse({ active, configured });
  })();
  return true; // async
});

// New update page popup (Settings -> General -> Show update notes after updates)
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason !== "update") return;
  const settings = await getSettings();
  if (settings.awh_show_update_page === true) {
    chrome.tabs.create({ url: "https://aniziolek.notion.site/Awin-Helper-Updates-1ec7c46530f34c3691e307f498284fd4?pvs=74", active: true }, (tab) => {
      chrome.tabs.group({ tabIds: [tab.id] }, (groupId) => {
        chrome.tabGroups.update(groupId, {
          title: "AWH Update",
          color: "orange"
        });
      });
    });
  }
});

// --- One-time storage key migration (pre-awh_ keys -> awh_ prefix) ---
const LEGACY_KEY_MAP = {
  modeSwitch: "awh_modeSwitch",
  dismissedAnnIds: "awh_dismissedAnnIds",
  MIDSave: "awh_MIDSave",
  CRSave: "awh_CRSave",
  NFSave: "awh_NFSave"
};

async function migrateStorageKeys() {
  try {
    const oldKeys = Object.keys(LEGACY_KEY_MAP);
    const newKeys = Object.values(LEGACY_KEY_MAP);
    const stored = await chrome.storage.local.get([...oldKeys, ...newKeys]);

    const toSet = {};
    const toRemove = [];
    for (const oldKey of oldKeys) {
      if (stored[oldKey] === undefined) continue;
      const newKey = LEGACY_KEY_MAP[oldKey];
      if (stored[newKey] === undefined) toSet[newKey] = stored[oldKey];
      toRemove.push(oldKey);
    }

    if (Object.keys(toSet).length) await chrome.storage.local.set(toSet);
    if (toRemove.length) await chrome.storage.local.remove(toRemove);
  } catch {
    // migration is best-effort; old values are simply left in place
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "update") migrateStorageKeys();
});

// Link Version Display in popup to manifest version number.
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.getVersion) {
    const manifestData = chrome.runtime.getManifest();
    sendResponse({ version: manifestData.version });
  }
});

// TSE__c MID links + IR Start now live in scripts/bootstrap.js / scripts/injected.js
// fp: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855

// Grouped Tab Creator (focusFirst: Settings -> Tab groups -> Focus the first tab)
function createTabGroup(urls, mid, toolName, focusFirst = false) {
  const tabIds = [];

  urls.forEach((url, n) => {
    chrome.tabs.create({ url, active: focusFirst && n === 0 }, (tab) => {
      if (!tab || typeof tab.id !== "number") return;
      tabIds.push(tab.id);

      // When all tabs are open, group and label them.
      if (tabIds.length === urls.length) {
        chrome.tabs.group({ tabIds }, (groupId) => {
          if (typeof groupId !== "number") return;
          const title = toolName === "irTool" ? `${mid} IR` : mid;
          chrome.tabGroups.update(groupId, { title, color: "orange" });
        });
      }
    });
  });
}

// Tool URLs from scripts/tabLists.js: market segment applied, disabled links dropped
function buildToolURLs(listName, mid, settings) {
  const list = self.AWH_TAB_LISTS?.[listName];
  if (!Array.isArray(list)) return [];
  const seg = typeof self.awhMarketSegment === "function" ? self.awhMarketSegment(settings.awh_market) : "us";
  const disabled = settings[`awh_tabs_disabled_${listName}`] || [];
  return list.filter(it => !disabled.includes(it.id)).map(it => it.url(mid, seg));
}

async function openToolTabs(listName, toolName, rawMid) {
  const MIDValue = String(rawMid ?? "").replace(/\D/g, ""); // already sanitized by the sender
  if (!MIDValue) return;
  const settings = await getSettings();
  const URLs = buildToolURLs(listName, MIDValue, settings);
  if (!URLs.length) return; // every link disabled in Settings
  createTabGroup(URLs, MIDValue, toolName, settings.awh_tabs_focus_first === true);
}

// New Implementation Tool
chrome.runtime.onMessage.addListener((request) => {
  if (request?.action !== "createNITabs") return;
  openToolTabs("impl", "implTool", request.mid);
});

// Internal Review Tool
chrome.runtime.onMessage.addListener((request) => {
  if (request?.action !== "createIRTabs") return;
  openToolTabs("ir", "irTool", request.mid);
});

// Tech Detection Script Listeners and Badge
const mem = new Map();

async function setDetections(tabId, items) {
  mem.set(tabId, items);
  await chrome.storage.session.set({ ["awh_det_" + tabId]: { items, ts: Date.now() } });
}

async function getDetections(tabId) {
  if (mem.has(tabId)) return mem.get(tabId);
  const obj = await chrome.storage.session.get("awh_det_" + tabId);
  return obj?.["awh_det_" + tabId]?.items || [];
}

// True once the content script has reported for the current page (an empty report counts)
async function hasDetections(tabId) {
  if (mem.has(tabId)) return true;
  const key = "awh_det_" + tabId;
  try {
    return !!(await chrome.storage.session.get(key))?.[key];
  } catch {
    return false; // session storage unavailable; asking again is harmless
  }
}

// Settings -> Features -> Toolbar detection badge (detection itself always runs)
let badgeEnabledPromise = getSettings()
  .then(s => s.awh_feature_badge !== false)
  .catch(() => true);

async function setBadge(tabId, count) {
  const isEnabled = await badgeEnabledPromise;
  chrome.action.setBadgeText({ tabId, text: isEnabled && count ? String(count) : "" });
  chrome.action.setBadgeBackgroundColor({ color: "#FF9550" });
}

// Per-tab badge text overrides the global one, so clear / restore every tab
async function syncAllBadges() {
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (typeof tab.id !== "number") continue;
      const items = await getDetections(tab.id);
      await setBadge(tab.id, items.length);
    }
    if (!(await badgeEnabledPromise)) chrome.action.setBadgeText({ text: "" });
  } catch {
    // tabs unavailable; badges update on the next tab switch
  }
}

if (typeof self.awhOnSettingsChanged === "function") {
  self.awhOnSettingsChanged((changes) => {
    if (!changes.awh_feature_badge) return;
    badgeEnabledPromise = Promise.resolve(changes.awh_feature_badge.newValue !== false);
    syncAllBadges();
  });
}

// --- Clipboard auto-clear on browser start (Settings -> Clipboard) ---
chrome.runtime.onStartup.addListener(async () => {
  try {
    const settings = await getSettings();
    const { awh_clip_saved_at: savedAt } = await chrome.storage.local.get("awh_clip_saved_at");
    if (typeof self.awhClipExpired === "function" && self.awhClipExpired(settings.awh_clip_autoclear, savedAt)) {
      await chrome.storage.local.set({ awh_MIDSave: "", awh_CRSave: "", awh_NFSave: "" });
      await chrome.storage.local.remove("awh_clip_saved_at");
    }
  } catch {
    // storage unavailable; the Dock checks again when the clipboard loads
  }
});

// Content script reports
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Salesforce page MID (bootstrap.js) -> session storage for Dock auto fill
  if (msg?.type === "AWH_SF_MID") {
    const tabId = sender?.tab?.id;
    if (Number.isInteger(tabId)) {
      const key = "awh_sf_mid_" + tabId;
      const mid = /^\d+$/.test(String(msg.mid || "")) ? String(msg.mid) : "";
      (mid
        ? chrome.storage.session.set({ [key]: { mid, ts: Date.now() } })
        : chrome.storage.session.remove(key)
      ).catch(() => {}); // session storage unavailable; Dock just won't offer auto fill
    }
    sendResponse({ success: true });
    return;
  }
  if (msg?.type === "TECH_DETECTIONS") {
    // Prerendered / bfcached docs and subframes report under the visible tab's id: ignore them
    const isInactive = (sender?.documentLifecycle && sender.documentLifecycle !== "active") || (sender?.frameId ?? 0) !== 0;
    if (isInactive) {
      sendResponse({ success: false });
      return;
    }
    const tabId = sender?.tab?.id;
    if (Number.isInteger(tabId)) {
      setDetections(tabId, msg.items || []).then(() => setBadge(tabId, msg.items?.length || 0));
      sendResponse({ success: true });
    }
    return true;
  }
  if (msg?.type === "GET_TECH_DETECTIONS") {
    const tabId = msg.tabId;
    if (!Number.isInteger(tabId)) {
      sendResponse({ items: [] });
      return;
    }
    (async () => {
      const items = await getDetections(tabId);
      // The cache renders instantly; also re-run so changes since then (e.g. edited cookies) show up
      chrome.tabs.sendMessage(tabId, { type: "REDETECT_NOW" }).catch(() => {}); // no content script on this tab
      sendResponse({ items });
    })();
    return true; // async
  }
});

// Keep badge coherent when focus changes
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const items = await getDetections(tabId);
  setBadge(tabId, items.length);
});
chrome.windows.onFocusChanged.addListener(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    const items = await getDetections(tab.id);
    setBadge(tab.id, items.length);
  }
});

// Clear state when tabs truly go away or reload
chrome.tabs.onRemoved.addListener((tabId) => {
  mem.delete(tabId);
  chrome.storage.session.remove(["awh_det_" + tabId, "awh_sf_mid_" + tabId]);
});
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.discarded === true) { // tab got discarded
    // keep storage; badge can reflect last known
    return;
  }
  if (info.status === "loading") {
    mem.delete(tabId);
    chrome.storage.session.remove("awh_det_" + tabId); // don't let Glance render the previous page's cache
    // awh_sf_mid_ is kept: Lightning SPA navigations can report "loading", and bootstrap.js only republishes on change
    setBadge(tabId, 0);
    // content script will re-emit on DOMContentLoaded; if it doesn’t, popup will ping via GET handler
  }
  // Single-page-app navigation clears the report above but never reloads the content script: ask it to re-run
  if (info.status === "complete") {
    hasDetections(tabId).then((isReported) => {
      if (!isReported) chrome.tabs.sendMessage(tabId, { type: "REDETECT_NOW" }).catch(() => {}); // no content script on this tab
    });
  }
});

