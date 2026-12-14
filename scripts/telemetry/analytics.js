// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/analytics.js — GA4 Measurement Protocol sender (service worker only)
// Loaded by background.js via importScripts after scripts/markets.js, scripts/settings.js,
// telemetry/identity.js, telemetry/flags.js, scripts/techConfig.js and scripts/trackingDetect.js.
//
// Privacy rules (PLAN.md hard rules):
// - Only values from the allowlist below are ever sent. No MIDs, URLs, hosts, titles,
//   clipboard contents, free text, error messages or stack traces.
// - Missing config or analytics turned off = silent no-op.
// - Every failure is logged with console.warn("[AWH analytics]", ...) and counted.

// --- CONSTANTS ---
const GA_ENDPOINT       = "https://www.google-analytics.com/mp/collect";
const GA_DEBUG_ENDPOINT = "https://www.google-analytics.com/debug/mp/collect";
const GA_SESSION_IDLE   = 30 * 60 * 1000;

const GA_MAX_EVENT_NAME = 40;
const GA_MAX_PARAM_VAL  = 100;
const GA_MAX_PROP_NAME  = 24;
const GA_MAX_PROP_VAL   = 36;
const GA_MAX_PROPS      = 25;

const DOW_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

// --- ALLOWLIST SOURCES (generated from detection config so new detectors can't drift) ---
const TECH_KEYS = (typeof TECH_CONFIG === "object" && TECH_CONFIG) ? Object.keys(TECH_CONFIG) : [];

// One shared mapping with the review_context builder (scripts/telemetry/reviewContext.js)
const NON_PLATFORM_KEYS = self.AWH_REVIEW_MAPS?.NON_PLATFORM_KEYS || [];
const TAG_MANAGER_MAP   = self.AWH_REVIEW_MAPS?.TAG_MANAGER_MAP || {};

const PLATFORM_VALUES = TECH_KEYS.filter(k => !NON_PLATFORM_KEYS.includes(k)).map(k => k.toLowerCase());
const CMP_VALUES      = (globalThis.AWH_DETECT_CONFIG?.CONSENT_PROVIDERS || []).map(p => p.id).filter(Boolean);

// Detector slug from telemetry/reviewContext.js, so the feedback pick list and this allowlist can't drift
const DETECTOR_VALUES = typeof self.awhDetectorSlug === "function"
  ? TECH_KEYS.map(k => self.awhDetectorSlug(TECH_CONFIG[k]?.name)).filter(Boolean)
  : [];

self.AWH_ANALYTICS_MAPS = Object.freeze({ NON_PLATFORM_KEYS, TAG_MANAGER_MAP });

const SURFACES = ["popup", "sidepanel", "salesforce", "background"];

// R4 as corrected for the 3.0 UI: sidepanel_button / awc_chip removed (no element exists)
const TOOL_VALUES = [
  "new_impl_tabs", "internal_review_tabs", "test_url",
  "clipboard_save", "clipboard_clear", "copy_myshopify",
  "provider_area_open", "dock_open", "sf_fill", "sf_mid_link", "chip_link"
];

const SETTING_NAMES = Object.keys(self.AWH_SETTINGS_DEFAULTS || {}).map(k => k.replace(/^awh_/, ""));

const PAGE_KINDS = ["advertiser_site", "awin_ui", "salesforce", "shop_admin", "other"];

// --- VALIDATORS ---
const oneOf   = (list) => (v) => list.includes(v);
const matches = (rx)   => (v) => typeof v === "string" && rx.test(v);

const ANN_ID_RX      = /^[a-z0-9_-]{1,40}$/i;
const FLAG_NAME_RX   = /^[a-z0-9_]{1,24}$/;
const ERROR_NAME_RX  = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const SETTING_VAL_RX = /^[a-z0-9_]{1,36}$/i;

// event name -> { param: allowed values array | validator fn }
const EVENT_ALLOWLIST = {
  surface_open:         { surface: oneOf(["popup", "sidepanel"]) },
  tool_used:            { tool: oneOf(TOOL_VALUES), surface: oneOf(SURFACES), value: oneOf(TECH_KEYS) },
  theme_change:         { mode: oneOf(["system", "light", "dark"]) },
  setting_changed:      { setting: oneOf(SETTING_NAMES), value: matches(SETTING_VAL_RX) },
  ext_lifecycle:        { result: oneOf(["install", "update"]) },
  extension_error:      { where: oneOf(SURFACES), result: matches(ERROR_NAME_RX) },
  feedback_given:       { tool: oneOf(TOOL_VALUES), rating: oneOf(["up", "down", "dismiss"]) },
  detection_feedback:   { detector: oneOf(DETECTOR_VALUES), verdict: oneOf(["false_positive", "missed"]) },
  announcement_view:    { ann_id: matches(ANN_ID_RX) },
  announcement_dismiss: { ann_id: matches(ANN_ID_RX) },
  flag_exposure:        { flag: matches(FLAG_NAME_RX) },
  review_context: {
    surface:     oneOf(["popup", "sidepanel"]),
    page_kind:   oneOf(PAGE_KINDS),
    platform:    oneOf([...PLATFORM_VALUES, "multiple", "none", "unknown", "other"]),
    tag_manager: oneOf([...Object.values(TAG_MANAGER_MAP), "multiple", "none", "unknown", "other"]),
    cmp:         oneOf([...CMP_VALUES, "other", "none", "unknown"]),
    mastertag:   oneOf(["present", "absent", "unknown"])
  }
};

// --- CONFIG / STATE ---
function isConfigured() {
  const cfg = self.AWH_GA_CONFIG;
  return typeof cfg === "object" && cfg !== null
    && typeof cfg.measurementId === "string" && cfg.measurementId.trim() !== ""
    && typeof cfg.apiSecret === "string" && cfg.apiSecret.trim() !== "";
}

async function isEnabled() {
  if (!isConfigured()) return false;
  const settings = await self.awhGetSettings();
  return settings.awh_analytics_enabled === true;
}

async function isDebug() {
  try {
    const { awh_analytics_debug } = await chrome.storage.local.get("awh_analytics_debug");
    return awh_analytics_debug === true;
  } catch {
    return false; // storage unavailable; send to the normal endpoint
  }
}

async function getSessionId() {
  const now = Date.now();
  const { awh_ga_session: s } = await chrome.storage.session.get("awh_ga_session");
  let id = (s && typeof s.id === "string" && typeof s.last === "number" && now - s.last < GA_SESSION_IDLE)
    ? s.id
    : String(now);
  await chrome.storage.session.set({ awh_ga_session: { id, last: now } });
  return id;
}

async function noteFailure(...why) {
  console.warn("[AWH analytics]", ...why);
  try {
    const { awh_ga_fail_count: n = 0 } = await chrome.storage.session.get("awh_ga_fail_count");
    await chrome.storage.session.set({ awh_ga_fail_count: (Number(n) || 0) + 1 });
  } catch {
    // session storage unavailable; the warning above is still logged
  }
}

// --- LOCATION (coarse, from time zone only) ---
const TZ_COUNTRY = {
  "America/New_York": "US", "America/Chicago": "US", "America/Denver": "US",
  "America/Los_Angeles": "US", "America/Phoenix": "US", "America/Anchorage": "US",
  "Pacific/Honolulu": "US",
  "Europe/London": "GB", "Europe/Berlin": "DE", "Europe/Paris": "FR", "Europe/Madrid": "ES",
  "Europe/Amsterdam": "NL", "Europe/Rome": "IT", "Europe/Warsaw": "PL", "Europe/Stockholm": "SE",
  "Europe/Dublin": "IE", "Europe/Brussels": "BE", "Europe/Vienna": "AT", "Europe/Zurich": "CH",
  "Europe/Copenhagen": "DK", "Europe/Oslo": "NO", "Europe/Helsinki": "FI", "Europe/Lisbon": "PT",
  "America/Sao_Paulo": "BR", "America/Toronto": "CA", "America/Vancouver": "CA"
};

function countryFromTimezone(tz) {
  if (typeof tz !== "string") return null;
  if (tz.startsWith("Australia/")) return "AU";
  return TZ_COUNTRY[tz] || null;
}

function getTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return ""; // Intl unavailable; send no time zone
  }
}

// --- PAYLOAD BUILDERS ---
const clip = (v, max) => String(v ?? "").slice(0, max);

async function buildUserProperties(settings) {
  let flags = [];
  try {
    flags = await self.awhGetActiveFlags();
  } catch (e) {
    console.warn("[AWH analytics] flags unavailable", e?.name || "Error");
  }
  let seenAwin = false;
  try {
    const { awh_seen_awin_workflow } = await chrome.storage.local.get("awh_seen_awin_workflow");
    seenAwin = awh_seen_awin_workflow === true;
  } catch {
    // storage unavailable; report the general audience
  }

  const props = {
    market:      settings.awh_market,
    timezone:    getTimezone(),
    ui_language: navigator.language || "",
    ext_version: chrome.runtime.getManifest().version,
    browser:     self.awhGetBrowser(),
    cohort:      String(await self.awhGetCohort()),
    flags_on:    (Array.isArray(flags) && flags.length) ? flags.join(",") : "none",
    audience:    seenAwin ? "awin_workflow" : "general"
  };

  const out = {};
  for (const [name, value] of Object.entries(props).slice(0, GA_MAX_PROPS)) {
    if (value === "" || value === undefined || value === null) continue;
    out[clip(name, GA_MAX_PROP_NAME)] = { value: clip(value, GA_MAX_PROP_VAL) };
  }
  return out;
}

// Returns only allowlisted params; warns about each dropped one (by name, never by value)
function filterParams(name, params) {
  const spec = EVENT_ALLOWLIST[name];
  const out = {};
  for (const [key, raw] of Object.entries(params || {})) {
    const rule = Object.prototype.hasOwnProperty.call(spec, key) ? spec[key] : null; // no inherited keys
    if (!rule) {
      console.warn("[AWH analytics] dropped param not in allowlist:", name, key);
      continue;
    }
    const value = (typeof raw === "number" || typeof raw === "boolean") ? String(raw) : raw;
    const ok = typeof rule === "function" ? rule(value) : rule.includes(value);
    if (!ok) {
      console.warn("[AWH analytics] dropped invalid value for", `${name}.${key}`);
      continue;
    }
    out[key] = clip(value, GA_MAX_PARAM_VAL);
  }
  return out;
}

// --- AUDIENCE (R5): remember locally once an Awin-only workflow is used ---
const AWIN_WORKFLOW_TOOLS = ["new_impl_tabs", "internal_review_tabs", "sf_fill", "sf_mid_link"];
const AWIN_WORKFLOW_PAGES = ["awin_ui", "salesforce"];
let seenAwinNoted = false; // per SW lifetime; storage holds the real flag

async function noteAudience(name, params) {
  if (seenAwinNoted) return;
  const isAwin = (name === "tool_used" && AWIN_WORKFLOW_TOOLS.includes(params?.tool))
    || (name === "review_context" && AWIN_WORKFLOW_PAGES.includes(params?.page_kind));
  if (!isAwin) return;
  try {
    const { awh_seen_awin_workflow } = await chrome.storage.local.get("awh_seen_awin_workflow");
    if (awh_seen_awin_workflow !== true) await chrome.storage.local.set({ awh_seen_awin_workflow: true });
    seenAwinNoted = true;
  } catch (e) {
    console.warn("[AWH analytics] audience flag not saved", e?.name || "Error");
  }
}

// --- SEND ---
// Named gaTrack, not track: importScripts files share the SW global scope, and background.js has `const track`
async function gaTrack(name, params = {}) {
  try {
    await noteAudience(name, params); // local only; recorded even when analytics is off
    if (!(await isEnabled())) return;

    if (typeof name !== "string" || !/^[a-z_]+$/.test(name) || name.length > GA_MAX_EVENT_NAME
        || !Object.prototype.hasOwnProperty.call(EVENT_ALLOWLIST, name)) {
      console.warn("[AWH analytics] dropped unknown event:", String(name).slice(0, GA_MAX_EVENT_NAME));
      return;
    }

    const settings = await self.awhGetSettings();
    const clientId = await self.awhGetInstallId();
    if (!clientId) {
      await noteFailure("no install ID; event not sent");
      return;
    }

    const now = new Date();
    const eventParams = {
      ...filterParams(name, params),
      session_id:           await getSessionId(),
      engagement_time_msec: 100,
      local_hour:           String(now.getHours()),
      local_dow:            DOW_NAMES[now.getDay()]
    };

    const body = {
      client_id:       clientId,
      user_properties: await buildUserProperties(settings),
      events:          [{ name, params: eventParams }]
    };
    const country = countryFromTimezone(getTimezone());
    if (country) body.user_location = { country_id: country };

    const debug = await isDebug();
    const cfg = self.AWH_GA_CONFIG;
    const endpoint = (debug ? GA_DEBUG_ENDPOINT : GA_ENDPOINT)
      + `?measurement_id=${encodeURIComponent(cfg.measurementId)}&api_secret=${encodeURIComponent(cfg.apiSecret)}`;

    // The service worker may stop mid-request; there is deliberately no queue or retry.
    const res = await fetch(endpoint, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) {
      await noteFailure("HTTP", res.status, "for", name);
      return;
    }
    if (debug) {
      let validationMessages = null;
      try {
        validationMessages = (await res.json())?.validationMessages ?? null;
      } catch {
        validationMessages = "unparseable response";
      }
      console.log("[AWH analytics] debug body:", body);
      console.log("[AWH analytics] debug validationMessages:", validationMessages);
    }
  } catch (e) {
    await noteFailure("send failed:", e?.name || "Error", "for", String(name).slice(0, GA_MAX_EVENT_NAME));
  }
}

self.awhTrackInternal   = gaTrack;
self.awhAnalyticsActive = isEnabled; // config present + user opted in (feedback.js gates prompts on it)
self.awhAnalyticsConfigured = isConfigured; // config present (consentPrompt.js only asks in builds that can send)
