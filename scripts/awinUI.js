// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/awinUI.js — Awin UI context helpers and detection badges shared by Glance (popup.js) and Dock (sidepanel.js)

const AWIN_UI_HOSTS     = ["ui.awin.com", "app.awin.com"]; // app.awin.com hosts the newer advertiser dashboard

// Ordered: most specific first. Derived from the tool URLs in background.js / injected.js.
// Publisher paths (/affiliate/, /publisher/) are left out on purpose so a publisher ID is never taken as an MID.
const MID_PATTERNS = [
  /\/merchant-settings\/(\d+)(?:\/|$)/,
  /\/migrated-advertiser-settings\/(\d+)(?:\/|$)/,
  /\/advertiser-mastertag\/[a-z]{2}\/awin\/(\d+)(?:\/|$)/,
  /\/fee-manager\/[a-z]{2}\/(\d+)(?:\/|$)/,
  /\/advertiser\/(\d+)(?:\/|$)/, // dashboard (ui + app), tracking-settings
  /\/merchant\/(\d+)(?:\/|$)/    // awin/merchant, commission-manager, trackingwizard
];
const MID_PARAMS = ["advertiserId", "merchantId", "mid"];

function awParseURL(url) {
  try { return new URL(url); } catch { return null; }
}

function awHostOf(url){ return awParseURL(url)?.hostname || ""; }

function awIsAwinUI(url) {
  return AWIN_UI_HOSTS.includes(awHostOf(url));
}

// Active advertiser MID from an Awin UI URL, or "" when none is in view
function awGetAdvertiserMID(url) {
  if (!awIsAwinUI(url)) return "";
  const parsed = awParseURL(url);

  // 1. Query params (?advertiserId=123)
  for (const key of MID_PARAMS) {
    const value = parsed.searchParams.get(key) || "";
    if (/^\d+$/.test(value)) return value;
  }

  // 2. Path segments
  for (const pattern of MID_PATTERNS) {
    const match = parsed.pathname.match(pattern);
    if (match) return match[1];
  }

  return "";
}

// Open the Provider Area page in a new tab right beside the Awin UI tab
async function awOpenProviderArea(tab, mid) {
  if (!tab || !/^\d+$/.test(String(mid || ""))) return;
  try {
    const current = await chrome.tabs.get(tab.id).catch(() => tab); // tab may have moved since render
    await chrome.tabs.create({
      url: self.AWH_LINKS.providerArea(mid),
      index: current.index + 1,
      openerTabId: current.id,
      active: true
    });
  } catch {
    // tab closed or window gone; nothing to open beside
  }
}

// --- Awin cookie indicator ---
const AW_COOKIE_STALE_SEC = 86400; // flag click cookies older than 24h
const AW_COOKIE_SVG       = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5zM9.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM10 16a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM16.5 15a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM13 11.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"/></svg>`;

function isAwStale(c){ return !!c.ts && Date.now() / 1000 - c.ts > AW_COOKIE_STALE_SEC; }

// Wrong MID inside a cookie: { mid, expected } or null.
// A cookie named after an MID (_aw_m_123) is held to its own name, even when the value's MID belongs to
// another MasterTag on the page. Generic names (awc) can match any MasterTag loaded.
function awMidMismatch(c, tagMids = []) {
  if (!c.valueMid) return null;
  if (c.nameMid) return c.valueMid === c.nameMid ? null : { mid: c.valueMid, expected: `cookie name (${c.nameMid})` };
  return tagMids.length && !tagMids.includes(c.valueMid) ? { mid: c.valueMid, expected: "site MasterTag" } : null;
}

// Stale only when every timestamped click cookie is older than 24h
function awCookieState(cookies = []) {
  const timed = cookies.filter(c => c.kind === "click" && c.ts);
  return timed.length && timed.every(isAwStale) ? "is-stale" : "is-fresh";
}

// Icon color carries the status; full details live in the Dock dropdown. MIDs are digits only.
function awCookieBadge(cookies = [], tagMids = []) {
  const wrong = cookies.map(c => awMidMismatch(c, tagMids)).filter(Boolean);
  const mids  = [...new Set(wrong.map(w => w.mid))];
  const state = wrong.length ? "is-mismatch" : awCookieState(cookies);
  const tip   = !wrong.length    ? "Awin cookies found!"
              : mids.length > 1  ? `Cookie MIDs don't match: ${mids.join(", ")}`
              : `Cookie MID ${mids[0]} doesn't match the ${wrong[0].expected}`;
  return `<span class="awCookie tooltip ${state}" data-tooltip="${tip}" tabindex="0" role="img" aria-label="${tip}">${AW_COOKIE_SVG}</span>`;
}

// MIDs a cookie is compared with: MasterTags on the page, else the Shopify app's own MID
function awTagMids(meta) {
  if (meta?.all?.length) return meta.all;
  return meta?.app?.mid ? [meta.app.mid] : [];
}

// --- Shopify row: how the Awin app is loaded (meta.awinApp from techDetectCS.js) ---
const AW_APP_MARKS = {
  embed:      { isOn: true,  tip: "Loaded via App Embed" },
  script_tag: { isOn: false, tip: "Not loaded via App Embed" },
  pixel_only: { isOn: false, tip: "Not loaded via App Embed" }
};

function awAppMark(method) {
  const mark = AW_APP_MARKS[method];
  if (!mark) return "";
  const path = mark.isOn ? "M7 12.5l3.2 3.2L17 9" : "M8 8l8 8M16 8l-8 8";
  return `<span class="awAppMark tooltip ${mark.isOn ? "is-on" : "is-off"}" data-tooltip="${mark.tip}" tabindex="0" role="img" aria-label="${mark.tip}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="${path}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;
}

// --- MasterTag chip -> Internal Review (click handled in chipLinks.js) ---
// The MID travels in data-awh-mid, never in the chip text ("12345 +1" would read as 123451)
function awIrChip(mid, otherMids = []) {
  if (!/^\d+$/.test(String(mid || ""))) return { cls: "", attrs: "" };
  const others = otherMids.filter(m => /^\d+$/.test(m));
  const tip = `Click for IR.${others.length ? ` Other MasterTags: ${others.join(", ")}` : ""}`;
  return { cls: "tooltip", attrs: `data-awh-mid="${mid}" data-tooltip="${tip}"` };
}
