// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/reviewContext.js — review_context builder (table R4a in PLAN.md)
// Loaded by Glance, Dock and the service worker (analytics.js reads AWH_REVIEW_MAPS for its allowlist).
// Category labels only: the tab URL is classified here and never returned or sent.

// TECH_CONFIG keys that are not e-commerce platforms
const AWH_NON_PLATFORM_KEYS = ["awc", "consent", "launch", "gtm", "gtSS", "tealium", "otherNetworks"];

// TECH_CONFIG key -> tag_manager value
const AWH_TAG_MANAGER_MAP = { gtm: "gtm", gtSS: "gtm_ss", tealium: "tealium", launch: "adobe_launch" };

self.AWH_REVIEW_MAPS = Object.freeze({
  NON_PLATFORM_KEYS: AWH_NON_PLATFORM_KEYS,
  TAG_MANAGER_MAP:   AWH_TAG_MANAGER_MAP
});

// Detector slug: techConfig name lowercased, non-alphanumerics -> "_".
// Shared by the detection_feedback allowlist (analytics.js) and the pick list (feedback.js).
self.awhDetectorSlug = function awhDetectorSlug(name = "") {
  return String(name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
};

// Magento admin lives at /admin/ or /index.php/admin/ (custom admin_xyz paths included)
const AWH_MAGENTO_ADMIN_RX = /^\/(index\.php\/)?admin(_[a-z0-9]+)?(\/|$)/i;

self.awhPageKind = function awhPageKind(url) {
  let parsed = null;
  try { parsed = new URL(url); } catch { return "other"; }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "other";

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname || "/";

  // 1. Awin's own UI (ui.awin.com, app.awin.com, ...)
  if (host === "awin.com" || host.endsWith(".awin.com")) return "awin_ui";
  // 2. Salesforce Lightning
  if (host.endsWith(".lightning.force.com")) return "salesforce";
  // 3. Shop back-offices
  if (host === "admin.shopify.com" || path.includes("/wp-admin/") || AWH_MAGENTO_ADMIN_RX.test(path)) return "shop_admin";
  return "advertiser_site";
};

// Collapse a set of matched values: none / the single value / multiple
function awhPickOne(values) {
  const uniq = [...new Set(values)];
  if (!uniq.length) return "none";
  return uniq.length === 1 ? uniq[0] : "multiple";
}

// items === null -> detections never arrived (or don't apply on this page): unknown
self.awhBuildReviewContext = function awhBuildReviewContext(surface, pageKind, items, idToConfig = {}) {
  const ctx = { surface, page_kind: pageKind };
  if (!Array.isArray(items)) {
    return { ...ctx, platform: "unknown", tag_manager: "unknown", cmp: "unknown", mastertag: "unknown" };
  }

  const techKeys   = (typeof TECH_CONFIG === "object" && TECH_CONFIG) ? Object.keys(TECH_CONFIG) : [];
  const configKeys = items.map(it => idToConfig[it?.id]).filter(Boolean);

  // 1. Platform: config key lowercased (allowlist in analytics.js uses the same rule)
  const platforms = items
    .filter(it => !["dwin1", "cmp", "app"].includes(it?.id))
    .map(it => idToConfig[it?.id])
    .filter(k => !k || !AWH_NON_PLATFORM_KEYS.includes(k))
    .map(k => (k && techKeys.includes(k)) ? k.toLowerCase() : "other");

  // 2. Tag manager
  const tagManagers = configKeys.filter(k => k in AWH_TAG_MANAGER_MAP).map(k => AWH_TAG_MANAGER_MAP[k]);

  // 3. CMP: highest-priority provider id; "other" when consent signals exist without a known provider
  const cmpItem = items.find(it => it?.id === "cmp");
  const cmpId   = cmpItem?.meta?.details?.providers?.[0]?.id;
  const cmp     = cmpItem ? (typeof cmpId === "string" && cmpId ? cmpId : "other") : "none";

  // 4. MasterTag: script present (cookies alone with noScript don't count)
  const tagItem   = items.find(it => it?.id === "dwin1");
  const mastertag = tagItem && !tagItem.meta?.noScript ? "present" : "absent";

  return { ...ctx, platform: awhPickOne(platforms), tag_manager: awhPickOne(tagManagers), cmp, mastertag };
};
