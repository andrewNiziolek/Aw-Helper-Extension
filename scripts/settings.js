// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/settings.js — settings registry (table R1 in PLAN.md)
// Loaded by popup, Dock, the Salesforce content script and the service worker (attach to self).
// Every default reproduces 3.0 behavior, except awh_tabs_focus_first (on by default from 3.1).

self.AWH_SETTINGS_DEFAULTS = Object.freeze({
  awh_market:             "unset",
  awh_show_update_page:   true,
  awh_feature_sf_panel:   true,
  awh_feature_badge:      true,
  awh_tabs_focus_first:   true,
  awh_tabs_disabled_impl: [],
  awh_tabs_disabled_ir:   [],
  awh_clip_autoclear:     "off",
  awh_analytics_enabled:  false, // opt-in: nothing is sent until the user picks Allow
  awh_feedback_enabled:   true
});

const AWH_CLIP_AUTOCLEAR_VALUES = ["off", "1h", "8h", "24h"];

// IDs are checked against AWH_TAB_LISTS wherever scripts/tabLists.js is loaded
function awhIsTabIdList(value, listName) {
  if (!Array.isArray(value) || !value.every(v => typeof v === "string")) return false;
  const list = self.AWH_TAB_LISTS?.[listName];
  if (!Array.isArray(list)) return true;
  return value.every(v => list.some(it => it.id === v));
}

const AWH_SETTINGS_VALIDATORS = {
  awh_market: v => v === "unset" || (typeof v === "string" && (
    Array.isArray(self.AWH_MARKETS) ? self.AWH_MARKETS.some(m => m.code === v) : /^[a-z]{2,5}$/.test(v)
  )),
  awh_show_update_page:   v => typeof v === "boolean",
  awh_feature_sf_panel:   v => typeof v === "boolean",
  awh_feature_badge:      v => typeof v === "boolean",
  awh_tabs_focus_first:   v => typeof v === "boolean",
  awh_tabs_disabled_impl: v => awhIsTabIdList(v, "impl"),
  awh_tabs_disabled_ir:   v => awhIsTabIdList(v, "ir"),
  awh_clip_autoclear:     v => AWH_CLIP_AUTOCLEAR_VALUES.includes(v),
  awh_analytics_enabled:  v => typeof v === "boolean",
  awh_feedback_enabled:   v => typeof v === "boolean"
};

// Stored values that fail validation fall back to the default
self.awhGetSettings = async function awhGetSettings() {
  const keys = Object.keys(self.AWH_SETTINGS_DEFAULTS);
  let stored = {};
  try {
    stored = await chrome.storage.local.get(keys);
  } catch (e) {
    if (chrome.runtime?.id) console.warn("[AWH settings] read failed", e?.name || "Error"); // quiet after an extension reload
  }
  const out = {};
  for (const key of keys) {
    const def = self.AWH_SETTINGS_DEFAULTS[key];
    const val = stored?.[key];
    out[key] = (val !== undefined && AWH_SETTINGS_VALIDATORS[key](val))
      ? val
      : (Array.isArray(def) ? [...def] : def);
  }
  return out;
};

self.awhSetSetting = async function awhSetSetting(key, value) {
  if (!Object.prototype.hasOwnProperty.call(AWH_SETTINGS_VALIDATORS, key)) {
    console.warn("[AWH settings] unknown setting", key);
    return false;
  }
  if (!AWH_SETTINGS_VALIDATORS[key](value)) {
    console.warn("[AWH settings] invalid value for", key);
    return false;
  }
  // Choosing either way in Settings also answers the one-time consent prompt (consentPrompt.js)
  const toWrite = { [key]: value };
  if (key === "awh_analytics_enabled") toWrite.awh_analytics_prompted = true;
  try {
    await chrome.storage.local.set(toWrite);
  } catch (e) {
    console.warn("[AWH settings] write failed", e?.name || "Error");
    return false;
  }
  // Pages and content scripts have awhTrack (telemetry/track.js); the service worker has awhTrackInternal
  const trackFn = self.awhTrack || self.awhTrackInternal;
  if (typeof trackFn === "function") {
    trackFn("setting_changed", {
      setting: key.replace(/^awh_/, ""),
      value:   Array.isArray(value) ? `${value.length}_disabled` : String(value)
    });
  }
  return true;
};

// Clipboard auto-clear: true when the saved clipboard is older than the chosen duration
const AWH_CLIP_AUTOCLEAR_MS = { "1h": 3.6e6, "8h": 2.88e7, "24h": 8.64e7 };

self.awhClipExpired = function awhClipExpired(mode, savedAt) {
  const maxAge = AWH_CLIP_AUTOCLEAR_MS[mode];
  if (!maxAge || typeof savedAt !== "number" || !savedAt) return false;
  return Date.now() - savedAt > maxAge;
};

// cb(changes) gets only registry keys: { key: { oldValue, newValue } }
self.awhOnSettingsChanged = function awhOnSettingsChanged(cb) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const picked = {};
    for (const key of Object.keys(changes)) {
      if (key in self.AWH_SETTINGS_DEFAULTS) picked[key] = changes[key];
    }
    if (Object.keys(picked).length) cb(picked);
  });
};
