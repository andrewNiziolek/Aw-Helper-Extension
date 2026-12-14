// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// popup.js — "Glance" view: fast summary rendered from cached detection state

window.__awin_helper_meta = {
  by: 'Andrew Niziolek',
  license: 'AGPL-3.0-or-later',
  fingerprint: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
};

// --- CONSTANTS ---
const BLOCKLIST = ["chrome://", "edge://", "awin.com", "google.com", "microsoftedge", "force.com"];

// Map background item IDs to TECH_CONFIG keys (techConfig.js)
const ID_TO_CONFIG = {
  'dwin1': 'awc',
  'gtm': 'gtm',
  'gtss': 'gtSS',
  'shopify': 'shopify',
  'adobe_launch': 'launch',
  'woocommerce': 'wooComm',
  'tealium': 'tealium',
  'cmp': 'consent',
  'magento': 'magento',
  'prestashop': 'prestaShop',
  'shopware': 'shopware',
  'opencart': 'openCart',
  'shoplazza': 'shoplazza',
  'bigcommerce': 'bigCommerce',
  'lightspeed': 'lightspeed',
  'squarespace': 'squarespace',
  'wix': 'wix'
};

const EASE_RANK  = { chipEasy: 0, chipModerate: 1, chipDifficult: 2 };
const EASE_LABEL = { chipEasy: "Easy", chipModerate: "Moderate", chipDifficult: "Difficult" };

const REVIEW_CONTEXT_WAIT_MS = 5000; // send "unknown" if detections haven't arrived by then

let glanceWindowId = null;

// --- HELPERS ---
function glTrack(name, params){ if (typeof awhTrack === "function") awhTrack(name, params); }
function glTool(tool){ glTrack("tool_used", { tool, surface: "popup" }); }

// --- review_context: once per popup open, categories only (scripts/telemetry/reviewContext.js) ---
function sendReviewContext(tab, items) {
  if (typeof awhTrackOnce !== "function" || typeof awhBuildReviewContext !== "function") return;
  const pageKind = awhPageKind(tab?.url || "");
  awhTrackOnce(`rc_popup_${tab?.id}`, "review_context",
    awhBuildReviewContext("popup", pageKind, items, ID_TO_CONFIG));
}
function escapeHTML(str) {
  return String(str ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

async function glCopyText(value) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } finally { document.body.removeChild(ta); }
  }
}

// --- Awin cookie indicator (mirrors scripts/sidepanel.js) ---
const AW_COOKIE_STALE_SEC = 86400; // flag click cookies older than 24h
const AW_COOKIE_SVG       =`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 0 10 10 4 4 0 0 1-5-5 4 4 0 0 1-5-5zM9.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM10 16a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM16.5 15a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM13 11.5a1 1 0 1 1-2 0 1 1 0 0 1 2 0z"/></svg>`;

function isAwStale(c){ return !!c.ts && Date.now() / 1000 - c.ts > AW_COOKIE_STALE_SEC; }

// Icon color carries freshness; full details live in the Dock dropdown
function awCookieBadge(cookies = []) {
  const timed = cookies.filter(c => c.kind === "click" && c.ts);
  const state = timed.length && timed.every(isAwStale) ? "is-stale" : "is-fresh";
  return `<span class="awCookie tooltip ${state}" data-tooltip="Awin cookies found!" tabindex="0" aria-label="Awin cookies found">${AW_COOKIE_SVG}</span>`;
}

// --- GLANCE RENDERING ---
function renderCompat(items) {
  const compatChip = document.getElementById("compatChip");
  const compatText = document.getElementById("compatData");
  if (!compatText) return;

  // Easiest detected platform wins (MasterTag and CMP aren't platforms)
  let best = null;
  items.forEach(it => {
    if (it.id === "dwin1" || it.id === "cmp") return;
    const tech = TECH_CONFIG[ID_TO_CONFIG[it.id]];
    if (!tech || !(tech.chipClass in EASE_RANK)) return;
    if (!best || EASE_RANK[tech.chipClass] < EASE_RANK[best.chipClass]) best = tech;
  });

  compatText.style.fontStyle = "";
  if (!best) {
    compatText.textContent = "Please submit integration for manual review.";
    if (compatChip) compatChip.classList.add("is-hidden");
    return;
  }

  compatText.textContent = best.chipClass === "chipDifficult"
    ? `${best.name} detected.`
    : `Site is compatible! ${best.name} detected.`;
  if (compatChip) {
    compatChip.className = `chip ${best.chipClass}`;
    compatChip.textContent = EASE_LABEL[best.chipClass];
  }
}

function renderTechSummary(items) {
  const container = document.getElementById("techContainer");
  if (!container) return;

  const rows = items.map(it => {
    if (it.id === "cmp") return ""; // shown in the Consent & Apps card instead
    const configKey = ID_TO_CONFIG[it.id];
    const tech = TECH_CONFIG[configKey];
    if (!configKey || !tech) return "";

    let chipText = tech.chipText;
    let chipClass = tech.chipClass;
    let tooltip = "";
    let cookieBadge = "";

    // 1. Awin MasterTag: show MID, +N for additional tags; cookie icon beside the chip
    if (it.id === "dwin1") {
      const all = it.meta?.all || [];
      if (it.meta?.noScript) {
        chipText = "No script";
        chipClass = "chipDifficult";
      } else {
        chipText = all.length > 1 ? `${it.label} +${all.length - 1}` : it.label;
        if (all.length > 1) tooltip = all.slice(1).join(", ");
      }
      if (it.meta?.cookies?.length) cookieBadge = awCookieBadge(it.meta.cookies);
    }
    // 2. GTM: container ID
    else if (it.id === "gtm" && it.label && it.label !== "GTM Found") {
      tooltip = it.label;
    }
    // 3. Platforms: variant / ID (e.g. Shopware 6)
    else if (it.meta?.variant || it.meta?.detail) {
      tooltip = [it.meta.variant, it.meta.detail].filter(Boolean).join(" · ");
    }

    const tipAttr  = tooltip ? `data-tooltip="${escapeHTML(tooltip)}"` : "";
    const tipClass = tooltip ? "tooltip" : "";

    // 4. Shopify: copyable myshopify.com URL directly under the Shopify row
    const shopifyDomain = it.id === "shopify" ? (it.meta?.shopifyDomain || "") : "";
    const subRow = shopifyDomain
      ? `
      <div class="glanceSubRow" id="myShopifyInfo">
        <p id="myShopifyText" title="Click to copy">${escapeHTML(shopifyDomain)}</p>
      </div>`
      : "";

    const varAttr = it.meta?.variant ? `data-awh-variant="${escapeHTML(it.meta.variant)}"` : ""; // picks variant doc link (chipLinks.js)
    const chip = `<span class="chip ${chipClass} ${tipClass}" id="${configKey}Chip" ${tipAttr} ${varAttr}>${escapeHTML(chipText)}</span>`;

    return `
      <div class="glanceRow${subRow ? " has-sub" : ""}" id="${configKey}Display">
        <div class="glanceRow__icon">${tech.svg}</div>
        <p class="glanceRow__name" id="${configKey}Text">${escapeHTML(tech.name)}</p>
        ${cookieBadge ? `<span class="glanceRow__end">${cookieBadge}${chip}</span>` : chip}
      </div>${subRow}
    `;
  }).join("");

  container.innerHTML = rows || `<p class="glanceEmpty">No tags detected.</p>`;
  glInitShopifyCopy(); // no-op when no Shopify URL was rendered
}

function renderConsentApp(items) {
  const consentEl = document.getElementById("glanceConsentText");
  const appEl = document.getElementById("glanceAppText");

  // 1. Consent: provider names + framework chips
  if (consentEl) {
    const meta = items.find(it => it.id === "cmp")?.meta;
    const summary = meta?.summary || {};
    const providers = summary.providers || meta?.providers || [];
    const chips = [
      summary.tcf ? "TCF" : "",
      summary.gpp ? "GPP" : "",
      summary.gcm ? "GCM" : ""
    ].filter(Boolean).map(t => `<span class="chip chipEasy">${t}</span>`).join(" ");

    if (!providers.length && !chips) consentEl.textContent = "None detected";
    else consentEl.innerHTML = `${escapeHTML(providers.join(", "))}${providers.length && chips ? " " : ""}${chips}`;
  }

  // 2. Advertiser app: platform chips
  if (appEl) {
    const summary = items.find(it => it.id === "app")?.meta?.summary || {};
    const chips = [
      summary.ios ? "iOS" : "",
      summary.android ? "Android" : ""
    ].filter(Boolean).map(t => `<span class="chip chipEasy">${t}</span>`).join(" ");

    if (chips) appEl.innerHTML = chips;
    else appEl.textContent = "None detected";
  }
}

function renderGlance(items) {
  const list = Array.isArray(items) ? items : [];
  renderCompat(list);
  renderTechSummary(list);
  renderConsentApp(list);
}

function renderScanning() {
  const compatText = document.getElementById("compatData");
  const container = document.getElementById("techContainer");
  const appEl = document.getElementById("glanceAppText");
  if (compatText) compatText.textContent = "Scanning…";
  if (container) container.innerHTML = `<p class="glanceEmpty">Scanning…</p>`;
  if (appEl) appEl.textContent = "Scanning…";
}

function renderRestricted() {
  const compatText = document.getElementById("compatData");
  const compatChip = document.getElementById("compatChip");
  const siteURLText = document.getElementById("siteURLText");
  const container = document.getElementById("techContainer");
  const consentEl = document.getElementById("glanceConsentText");
  const appEl = document.getElementById("glanceAppText");

  if (compatText) { compatText.textContent = "Restricted URL"; compatText.style.fontStyle = "italic"; }
  if (compatChip) compatChip.classList.add("is-hidden");
  if (siteURLText) siteURLText.textContent = "Restricted URL";
  if (container) container.innerHTML = "";
  if (consentEl) consentEl.textContent = "—";
  if (appEl) appEl.textContent = "—";
}

// --- Awin UI: Provider Area jump ---
function renderAwinUI(tab) {
  const cardEl = document.getElementById("glanceAwin");
  const midEl = document.getElementById("glanceAwinMID");
  const btnEl = document.getElementById("providerAreaBtn");
  const siteURLText = document.getElementById("siteURLText");
  if (!cardEl) return;

  const mid = awGetAdvertiserMID(tab?.url || "");

  cardEl.classList.remove("is-hidden");
  if (siteURLText) { siteURLText.textContent = awHostOf(tab?.url || ""); siteURLText.style.fontStyle = "normal"; }
  if (midEl) midEl.textContent = mid || "No advertiser in view";
  if (!btnEl) return;

  btnEl.disabled = !mid;
  if (btnEl.dataset.awBound) return;
  btnEl.dataset.awBound = "true";
  btnEl.addEventListener("click", () => {
    glTool("provider_area_open");
    awOpenProviderArea(tab, mid);
  });
}

// --- Shopify "click-to-copy" helper ---
function glInitShopifyCopy() {
  const textEl = document.getElementById("myShopifyText");
  const infoEl = document.getElementById("myShopifyInfo");
  if (!textEl || !infoEl) return;

  const COPY_SVG = `
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M16 1H6a2 2 0 0 0-2 2v12h2V3h10V1zm3 4H10a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H10V7h9v14z"/>
    </svg>`;
  const CHECK_SVG = `
    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/>
    </svg>`;

  if (!document.getElementById("copyMyShopifyIcon")) {
    const span = document.createElement("span");
    span.id = "copyMyShopifyIcon";
    span.innerHTML = COPY_SVG;
    textEl.appendChild(span);
  }

  // Prevent stacking event listeners on re-renders
  if (textEl.dataset.shBound) return;
  textEl.dataset.shBound = "true";

  textEl.addEventListener("click", async () => {
    // Text node only, not the icon markup
    const value = textEl.childNodes[0]?.nodeValue?.trim() || "";
    if (!value) return;

    await glCopyText(value);
    glTool("copy_myshopify");

    const icon = document.getElementById("copyMyShopifyIcon");
    if (icon) icon.innerHTML = CHECK_SVG;

    infoEl.classList.add("copyFlash");
    clearTimeout(infoEl.__flashTimer);
    infoEl.__flashTimer = setTimeout(() => {
      if (icon) icon.innerHTML = COPY_SVG;
      infoEl.classList.remove("copyFlash");
    }, 900);
  });
}

// --- GLANCE INIT ---
async function initGlance() {
  try {
    const win = await chrome.windows.getCurrent();
    glanceWindowId = win?.id ?? null;
  } catch {
    // resolved again on Open Dock click
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  const url = tab.url || "";

  if (BLOCKLIST.some(d => url.includes(d))) {
    renderRestricted();
    if (awIsAwinUI(url)) renderAwinUI(tab); // detections don't apply, but the Provider Area jump does
    sendReviewContext(tab, null); // page kind only; detections aren't shown here
    return;
  }

  // review_context waits for the content script's report, then gives up with "unknown"
  setTimeout(() => sendReviewContext(tab, null), REVIEW_CONTEXT_WAIT_MS);

  // hostname display
  const siteURLText = document.getElementById("siteURLText");
  try {
    if (siteURLText) siteURLText.textContent = new URL(url).hostname;
  } catch {
    if (siteURLText) siteURLText.textContent = url;
  }

  // 1. Instant render from cached session state
  const DET_KEY = "awh_det_" + tab.id;
  let cached = [];
  try {
    const obj = await chrome.storage.session.get(DET_KEY);
    cached = obj?.[DET_KEY]?.items || [];
    if (obj?.[DET_KEY]) sendReviewContext(tab, cached); // reported (possibly empty) for this page
  } catch {
    // session storage unavailable; fall through to background
  }
  if (cached.length) renderGlance(cached);
  else renderScanning();

  // 2. Live updates whenever the content script reports for this tab
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "session" || !changes[DET_KEY]) return;
    const items = changes[DET_KEY].newValue?.items;
    if (items) {
      renderGlance(items);
      sendReviewContext(tab, items);
    }
  });

  // 3. Non-blocking background refresh (triggers a re-detect if cache is empty)
  const { items } = await new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "GET_TECH_DETECTIONS", tabId: tab.id },
      (r) => {
        if (chrome.runtime.lastError) return resolve({ items: [] });
        resolve(r || { items: [] });
      }
    );
  });
  if (items?.length) {
    renderGlance(items);
    sendReviewContext(tab, items);
  }
  else if (!cached.length) setTimeout(() => {
    // Nothing reported after a grace period: show the empty state
    const container = document.getElementById("techContainer");
    if (container?.querySelector(".glanceEmpty")?.textContent === "Scanning…") renderGlance([]);
  }, 2500);
}

// --- Open Dock ---
async function openDock() {
  glTool("dock_open"); // synchronous send: keeps the user gesture for sidePanel.open()
  try {
    // windowId is cached at init so open() normally runs with no prior await (keeps the user gesture)
    if (glanceWindowId === null) {
      const win = await chrome.windows.getCurrent();
      glanceWindowId = win?.id ?? null;
    }
    await chrome.sidePanel.open({ windowId: glanceWindowId });
    window.close();
  } catch {
    // side panel unavailable; keep popup open
  }
}

// --- Attribution Link Buttons ---
const openGitURL = () => {
  chrome.tabs.create({ url: "https://github.com/ajaxburger/Aw-Helper-Extension/wiki/Extension-Attributions" });
};

const openPersonalAttribURL = () => {
  chrome.tabs.create({
    url: "https://www.andrewniziolek.com/?utm_source=awhelper&utm_medium=extension&utm_campaign=personal_attribution"
  });
};

// ==========================================
// EVENT LISTENERS & INITIALIZATION
// ==========================================

// Update version in the popup
chrome.runtime.sendMessage({ getVersion: true }, (response) => {
  if (chrome.runtime.lastError) return;
  const versionElement = document.querySelector(".headVer");
  if (versionElement && response?.version) versionElement.textContent = response.version;
});

document.getElementById("attribText")?.addEventListener("click", openGitURL);
document.getElementById("personalAttrib")?.addEventListener("click", openPersonalAttribURL);
document.getElementById("openDockBtn")?.addEventListener("click", openDock);

glTrack("surface_open", { surface: "popup" });
initGlance();

/**
 * Awin Helper
 * Copyright (c) 2023-2026 Andrew Niziolek
 * Licensed under AGPL-3.0-or-later
 * https://www.gnu.org/licenses/agpl-3.0.html
 * https://github.com/andrewNiziolek/Aw-Helper-Extension
 * Fingerprint: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
 */
