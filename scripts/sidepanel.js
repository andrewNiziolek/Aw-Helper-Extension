// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/sidepanel.js — "Dock" view: deep-dive readout that follows the active tab live

// --- CONSTANTS (mirror popup.js / Glance) ---
const BLOCKLIST = ["chrome://", "edge://", "awin.com", "google.com", "microsoftedge", "force.com"];

const EMPTY_GRACE_MS         = 2500;
const REVIEW_CONTEXT_WAIT_MS = 5000; // send "unknown" if detections haven't arrived by then

let dockWindowId = null;
let dockTabId    = null;
let dockTab      = null; // latest active tab (review_context classifies its URL, then drops it)
let dockAwinTab  = null; // Awin UI tab + MID the Provider Area button acts on
let dockAwinMID  = "";
let dockSFMID    = ""; // MID published by the Salesforce tab (bootstrap.js -> background.js)
let refreshSeq   = 0; // bumps on every refresh so stale async results get dropped
let dockCookiesOpen = false; // Awin cookies dropdown stays open across re-renders
let dkLastItems  = null; // last rendered detections; re-rendered once feedback flags are allowed

// --- HELPERS ---
function dkTrack(name, params){ if (typeof awhTrack === "function") awhTrack(name, params); }
function dkTool(tool){ dkTrack("tool_used", { tool, surface: "sidepanel" }); }

// review_context: once per tab per Dock open, categories only (scripts/telemetry/reviewContext.js)
function dkSendReviewContext(tab, items) {
  if (!tab || tab.id !== dockTabId) return; // user moved on before detections arrived
  if (typeof awhTrackOnce !== "function" || typeof awhBuildReviewContext !== "function") return;
  awhTrackOnce(`rc_sidepanel_${tab.id}`, "review_context",
    awhBuildReviewContext("sidepanel", awhPageKind(tab.url || ""), items, ID_TO_CONFIG));
}

function escapeHTML(str) {
  return String(str ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

async function dkCopyText(value) {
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

function setSiteURL(text, isPlaceholder) {
  const siteEl = document.getElementById("dockSiteURL");
  if (!siteEl) return;
  siteEl.textContent = text;
  siteEl.style.fontStyle = isPlaceholder ? "italic" : "normal";
}

// --- Awin cookie list (icon and status helpers: awinUI.js) ---
const AW_KIND_ORDER = { click: 0, journey: 1, channel: 2 };

function fmtAge(ts) {
  if (!ts) return "";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - ts));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// Expiry from the Cookie Store API: ms timestamp, "session", or null when it can't be read
function fmtExpiry(c) {
  if (c.expires === "session") return "Session (when the browser closes)";
  if (typeof c.expires !== "number") return "Unknown";
  const date = new Date(c.expires).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });
  const days = c.ts ? Math.round((c.expires / 1000 - c.ts) / 86400) : 0;
  return days > 0 ? `${date} (${days}-day lifetime)` : date;
}

function sortAwCookies(cookies = []) {
  return [...cookies].sort((a, b) => (AW_KIND_ORDER[a.kind] ?? 9) - (AW_KIND_ORDER[b.kind] ?? 9));
}

// Dock deep-dive: collapsible list, one block per cookie
function awCookieDropdown(cookies, tagMids) {
  const state = awCookieState(cookies);

  const blocks = sortAwCookies(cookies).map(c => {
    const kv = [
      dkKV("Type", escapeHTML(c.label)),
      dkKV("Value", `<span class="awCookies__val" title="Click to copy">${escapeHTML(c.awc || c.raw || "(empty)")}</span>`)
    ];
    if (c.kind !== "channel") {
      const status = isAwStale(c)
        ? `<span class="dockState is-warn">Stale &gt;24h</span>`
        : c.ts ? `<span class="dockState is-granted">Fresh</span>` : "Unknown";
      kv.push(dkKV("Set", escapeHTML(fmtAge(c.ts) || "Unknown")));
      kv.push(dkKV("Status", `${status}${c.sn ? " · Strictly necessary" : ""}`));
    }
    kv.push(dkKV("Expires", escapeHTML(fmtExpiry(c))));
    const wrong = awMidMismatch(c, tagMids);
    if (wrong) kv.push(dkKV("MID", `<span class="dockState is-denied">⚠ ${escapeHTML(wrong.mid)} ≠ ${escapeHTML(wrong.expected)}</span>`));

    return `
        <div class="awCookies__item">
          <p class="awCookies__name">${escapeHTML(c.name)}<span class="awCookies__src">${escapeHTML(c.setBy)}</span></p>
          ${kv.join("")}
        </div>`;
  }).join("");

  return `
      <details class="awCookies"${dockCookiesOpen ? " open" : ""}>
        <summary class="awCookies__summary">
          <span class="awCookies__title">Cookies</span>
          <span class="awCookies__count">${cookies.length}</span>
          <span class="awCookies__state ${state}">${state === "is-stale" ? "Stale" : "Fresh"}</span>
          <span class="awCookies__icon" aria-hidden="true"></span>
        </summary>
        <div class="awCookies__body">${blocks}
          <p class="dockNote">Server-set HttpOnly cookies (S2S) aren't visible here.</p>
        </div>
      </details>`;
}

// Delegated once on the container: open state + click-to-copy values
function dkInitCookieDropdown() {
  const container = document.getElementById("techContainer");
  if (!container || container.dataset.awcBound) return;
  container.dataset.awcBound = "true";

  // toggle doesn't bubble, so listen in the capture phase
  container.addEventListener("toggle", (e) => {
    if (e.target?.classList?.contains("awCookies")) dockCookiesOpen = e.target.open;
  }, true);

  container.addEventListener("click", async (e) => {
    const valEl = e.target.closest?.(".awCookies__val");
    if (!valEl) return;
    await dkCopyText(valEl.textContent || "");
    valEl.classList.add("is-copied");
    clearTimeout(valEl.__copyTimer);
    valEl.__copyTimer = setTimeout(() => valEl.classList.remove("is-copied"), 1200);
  });
}

// --- DOCK RENDERING ---
function renderTechReadout(items) {
  const container = document.getElementById("techContainer");
  if (!container) return;

  const rows = items.map(it => {
    if (it.id === "cmp") return ""; // shown in the Consent card instead
    const configKey = ID_TO_CONFIG[it.id];
    const tech = TECH_CONFIG[configKey];
    if (!configKey || !tech) return "";

    let chipText = tech.chipText;
    let chipClass = tech.chipClass;
    let details = [];
    let endBadge = ""; // small icon left of the chip
    let cookieDrop = "";
    let irChip = { cls: "", attrs: "" };

    // 1. Awin MasterTag: first MID on the chip, every MID listed below, then Awin cookies
    if (it.id === "dwin1") {
      const all = it.meta?.all || [];
      const cookies = it.meta?.cookies || [];
      if (it.meta?.noScript) {
        const app = it.meta.app;
        chipText = app ? "App only" : "No script";
        chipClass = app ? "chipModerate" : "chipDifficult";
        details.push(app ? `Shopify Awin app found${app.mid ? ` (MID ${app.mid})` : ""}, MasterTag not loaded` : "MasterTag script not found on page");
        irChip = awIrChip(app?.mid);
      } else {
        chipText = it.label || chipText;
        irChip = awIrChip(it.label, all.slice(1));
        if (all.length > 1) details = all.map((mid, n) => `MasterTag ${n + 1}: ${mid}`);
      }
      if (cookies.length) {
        endBadge = awCookieBadge(cookies, awTagMids(it.meta));
        cookieDrop = awCookieDropdown(cookies, awTagMids(it.meta));
      }
    }
    // 2. GTM: container ID
    else if (it.id === "gtm" && it.label && it.label !== "GTM Found") {
      details = [`Container: ${it.label}`];
    }
    // 3. Tealium: product label
    else if (it.id === "tealium" && it.label) {
      details = [it.label];
    }
    // 4. Platforms: variant / ID + which signal matched
    else if (it.meta?.signal) {
      details = [
        it.meta.variant,
        it.meta.detail,
        `Signal: ${it.meta.signal}`
      ].filter(Boolean);
    }
    // 5. Shopify: how the Awin app is loaded
    else if (it.id === "shopify") {
      endBadge = awAppMark(it.meta?.awinApp);
    }
    // 6. Other affiliate networks: name + matched host
    else if (it.id === "networks") {
      const networks = it.meta?.networks || [];
      chipText = String(networks.length);
      details = networks.map(n => `${n.name}${n.info ? " (Awin-owned)" : ""}: ${n.host}`);
    }

    // 7. Shopify: copyable myshopify.com URL
    const shopifyDomain = it.id === "shopify" ? (it.meta?.shopifyDomain || "") : "";
    const subRow = shopifyDomain
      ? `
      <div class="dockSubRow" id="myShopifyInfo">
        <p id="myShopifyText" title="Click to copy">${escapeHTML(shopifyDomain)}</p>
      </div>`
      : "";

    const detailRow = details.length
      ? `
      <div class="dockRow__details">
        ${details.map(d => `<p class="dockRow__detail">${escapeHTML(d)}</p>`).join("")}
      </div>`
      : "";

    const hasSub = subRow || detailRow || cookieDrop;
    const varAttr = it.meta?.variant ? ` data-awh-variant="${escapeHTML(it.meta.variant)}"` : ""; // picks variant doc link (chipLinks.js)
    const chip = `<span class="chip ${chipClass} ${irChip.cls}" id="${configKey}Chip"${varAttr} ${irChip.attrs}>${escapeHTML(chipText)}</span>`;
    const fbSlot = typeof awhFeedbackFlagSlot === "function" ? awhFeedbackFlagSlot(configKey) : ""; // "Wrong?" flag (feedback.js)
    return `
      <div class="dockRow${hasSub ? " has-sub" : ""}${fbSlot ? " has-fb" : ""}" id="${configKey}Display">
        <div class="dockRow__icon">${tech.svg}</div>
        <p class="dockRow__name" id="${configKey}Text">${escapeHTML(tech.name)}</p>
        ${endBadge ? `<span class="dockRow__end">${endBadge}${chip}</span>` : chip}
        ${fbSlot}
      </div>${detailRow}${cookieDrop}${subRow}
    `;
  }).join("");

  container.innerHTML = rows || `<p class="dockEmpty">No tags detected.</p>`;
  dkInitShopifyCopy(); // no-op when no Shopify URL was rendered
  dkInitCookieDropdown(); // binds once; later renders reuse the delegated listeners
  if (typeof awhBindDetectionFeedback === "function") {
    awhBindDetectionFeedback(container, items.map(it => ID_TO_CONFIG[it.id]).filter(Boolean));
  }
}

// --- CONSENT & APP DETAIL HELPERS ---
const SOURCE_LABEL = { script: "Script", cookie: "Cookie", dom: "Page element" };
const GCM_STATE    = { granted: ["is-granted", "Granted"], denied: ["is-denied", "Denied"] };

function dkKV(key, valHTML) {
  return `
    <div class="dockKV">
      <span class="dockKV__key">${escapeHTML(key)}</span>
      <span class="dockKV__val">${valHTML}</span>
    </div>`;
}

function dkStateText(flag) {
  if (flag === true)  return `<span class="dockState is-granted">Granted</span>`;
  if (flag === false) return `<span class="dockState is-denied">Denied</span>`;
  return "Unset";
}

function dkGcmText(state) {
  const entry = GCM_STATE[state];
  return entry ? `<span class="dockState ${entry[0]}">${entry[1]}</span>` : "Unset";
}

function renderConsent(items) {
  const consentEl = document.getElementById("dockConsent");
  if (!consentEl) return;

  const meta = items.find(it => it.id === "cmp")?.meta;
  if (!meta) {
    consentEl.innerHTML = `<p class="dockEmpty">None detected</p>`;
    return;
  }

  // Legacy payload (names only): cached from before the Step 5 content script
  const details = meta.details;
  if (!details) {
    consentEl.innerHTML = (meta.providers || []).map((name, n) => dkKV(n === 0 ? "Providers" : "", escapeHTML(name))).join("");
    return;
  }

  const parts = [];

  // 1. Providers: detection sources + parsed category choices
  (details.providers || []).forEach(p => {
    const via = (p.sources || []).map(s => SOURCE_LABEL[s] || s).join(" · ");
    parts.push(dkKV("Provider", `${escapeHTML(p.name)}${via ? `<p class="dockRow__detail">via ${escapeHTML(via)}</p>` : ""}`));

    const categories = Object.entries(p.state?.categories || {});
    if (categories.length) {
      categories.forEach(([label, flag]) => parts.push(dkKV(label, dkStateText(flag))));
      if (!p.state.interacted) parts.push(`<p class="dockNote">Defaults: the visitor hasn't answered the ${escapeHTML(p.name)} banner yet.</p>`);
    } else if (p.state?.note) {
      parts.push(dkKV("Choices", escapeHTML(p.state.note)));
    } else if (p.stateHidden && !p.state) {
      parts.push(dkKV("Choices", `Can't be read for ${escapeHTML(p.name)}`));
    } else {
      parts.push(dkKV("Choices", p.state?.interacted ? "Answered (categories unreadable)" : "Not set yet"));
    }
  });

  // 2. Frameworks
  const fw = details.frameworks || {};
  if (fw.tcf?.present) parts.push(dkKV("IAB TCF v2", fw.tcf.tcString ? "TC string stored" : "Detected · no TC string yet"));
  if (fw.gpp?.present) parts.push(dkKV("IAB GPP", "Detected"));
  if (fw.gcm?.present) {
    if (fw.gcm.v2) parts.push(dkKV("GCM v2", "Detected"));
    if (fw.gcm.raw) { // gcs= seen; v2-only pages carry no readable state
      parts.push(dkKV("GCM ads", dkGcmText(fw.gcm.ad_storage)));
      parts.push(dkKV("GCM analytics", dkGcmText(fw.gcm.analytics_storage)));
    }
  }

  // 3. Banner
  const isBannerHidden = (details.providers || []).some(p => p.bannerHidden);
  parts.push(dkKV("Banner", details.banner ? "Visible" : isBannerHidden ? "Can't be read" : "Not shown"));

  // 4. Global Privacy Control: the visitor's own browser setting
  if (details.gpc) parts.push(dkKV("GPC", "On in this browser"));

  consentEl.innerHTML = parts.join("");
}

function renderApp(items) {
  const appEl = document.getElementById("dockApp");
  if (!appEl) return;

  const details = items.find(it => it.id === "app")?.meta?.details;
  const banners = details?.banners || [];
  if (!details || (!details.ios && !details.android && !banners.length)) {
    appEl.innerHTML = `
      <p class="dockEmpty">None detected</p>
      <p class="dockNote">Only signals carrying a valid App Store / Google Play ID are counted.</p>`;
    return;
  }

  const PLATFORMS = [["ios", "iOS"], ["android", "Android"]];
  const rows = PLATFORMS.map(([key, name]) => {
    const app = details[key];
    if (!app?.id) return "";
    const lines = [
      `via ${(app.sources || []).join(" · ")}`,
      ...(app.otherIds?.length ? [`Also seen: ${app.otherIds.join(", ")}`] : [])
    ];
    return dkKV(name, `
      <a href="${escapeHTML(app.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(app.id)}</a>
      ${lines.map(l => `<p class="dockRow__detail">${escapeHTML(l)}</p>`).join("")}`);
  }).join("");

  const note = details.preferRelated ? `<p class="dockNote">Web manifest prefers the native app.</p>` : "";
  const bannerRow = banners.length
    ? dkKV("App banner", `${escapeHTML(banners.join(", "))}<p class="dockRow__detail">Banner visible · it doesn't expose a store ID</p>`)
    : "";
  appEl.innerHTML = rows + bannerRow + note;
}

function renderDock(items) {
  const list = Array.isArray(items) ? items : [];
  dkLastItems = list;
  renderTechReadout(list);
  renderConsent(list);
  renderApp(list);
}

function renderScanning() {
  dkLastItems = null; // nothing for the feedback re-render to restore
  const container = document.getElementById("techContainer");
  const consentEl = document.getElementById("dockConsent");
  const appEl = document.getElementById("dockApp");

  if (container) container.innerHTML = `<p class="dockEmpty">Scanning…</p>`;
  if (consentEl) consentEl.innerHTML = `<p class="dockEmpty">Scanning…</p>`;
  if (appEl) appEl.innerHTML = `<p class="dockEmpty">Scanning…</p>`;
}

function renderRestricted() {
  dkLastItems = null;
  const container = document.getElementById("techContainer");
  const consentEl = document.getElementById("dockConsent");
  const appEl = document.getElementById("dockApp");

  setSiteURL("Restricted URL", true);
  if (container) container.innerHTML = `<p class="dockEmpty">—</p>`;
  if (consentEl) consentEl.innerHTML = `<p class="dockEmpty">—</p>`;
  if (appEl) appEl.innerHTML = `<p class="dockEmpty">—</p>`;
}

// --- Awin UI: Provider Area jump ---
function renderAwinUI(tab) {
  const cardEl = document.getElementById("dockAwin");
  const midEl = document.getElementById("dockAwinMID");
  const btnEl = document.getElementById("dockProviderAreaBtn");
  if (!cardEl) return;

  dockAwinTab = tab;
  dockAwinMID = awGetAdvertiserMID(tab?.url || "");

  cardEl.classList.remove("is-hidden");
  setSiteURL(awHostOf(tab?.url || ""), false);
  if (midEl) midEl.textContent = dockAwinMID || "No advertiser in view";
  if (btnEl) btnEl.disabled = !dockAwinMID;
}

function hideAwinUI() {
  dockAwinTab = null;
  dockAwinMID = "";
  document.getElementById("dockAwin")?.classList.add("is-hidden");
}

// --- Salesforce MID: auto fill New Implementation / Internal Review ---
function isSalesforceURL(url) { return String(url || "").includes("lightning.force.com"); }

function setSFMID(mid) {
  const rowEl = document.getElementById("dockSFMIDRow");
  const midEl = document.getElementById("dockSFMID");
  dockSFMID = /^\d+$/.test(String(mid || "")) ? String(mid) : "";
  if (midEl) midEl.textContent = dockSFMID || "—";
  rowEl?.classList.toggle("is-hidden", !dockSFMID);
}

async function renderSFMID(tab) {
  if (!tab || !isSalesforceURL(tab.url)) return setSFMID("");
  const SF_KEY = "awh_sf_mid_" + tab.id;
  try {
    const obj = await chrome.storage.session.get(SF_KEY);
    if (tab.id !== dockTabId) return; // tab switched while reading
    setSFMID(obj?.[SF_KEY]?.mid || "");
  } catch {
    setSFMID(""); // session storage unavailable; keep the row hidden
  }
}

// --- Shopify "click-to-copy" helper ---
function dkInitShopifyCopy() {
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

    await dkCopyText(value);
    dkTool("copy_myshopify");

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

// --- LIVE REFRESH ---
async function refreshDock() {
  const seq = ++refreshSeq;

  let tab = null;
  try {
    const query = dockWindowId !== null
      ? { active: true, windowId: dockWindowId }
      : { active: true, currentWindow: true };
    [tab] = await chrome.tabs.query(query);
  } catch {
    // tab query failed; leave the last render in place
  }
  if (seq !== refreshSeq) return;
  if (!tab) return;

  dockTabId = tab.id;
  dockTab   = tab;
  const url = tab.url || "";

  if (!url || BLOCKLIST.some(d => url.includes(d))) {
    renderRestricted();
    if (awIsAwinUI(url)) renderAwinUI(tab); // detections don't apply, but the Provider Area jump does
    else hideAwinUI();
    renderSFMID(tab); // Salesforce: offer the page MID to the Tools inputs
    dkSendReviewContext(tab, null); // page kind only; detections aren't shown here
    return;
  }

  // review_context waits for the content script's report, then gives up with "unknown"
  setTimeout(() => dkSendReviewContext(tab, null), REVIEW_CONTEXT_WAIT_MS);
  hideAwinUI();
  setSFMID("");

  try {
    setSiteURL(new URL(url).hostname, false);
  } catch {
    setSiteURL(url, false);
  }

  // 1. Instant render from cached session state
  const DET_KEY = "awh_det_" + tab.id;
  let cached = [];
  try {
    const obj = await chrome.storage.session.get(DET_KEY);
    cached = obj?.[DET_KEY]?.items || [];
    if (obj?.[DET_KEY]) dkSendReviewContext(tab, cached); // reported (possibly empty) for this page
  } catch {
    // session storage unavailable; fall through to background
  }
  if (seq !== refreshSeq) return;
  if (cached.length) renderDock(cached);
  else renderScanning();

  // 2. Non-blocking background refresh (triggers a re-detect if cache is empty)
  const { items } = await new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: "GET_TECH_DETECTIONS", tabId: tab.id },
      (r) => {
        if (chrome.runtime.lastError) return resolve({ items: [] });
        resolve(r || { items: [] });
      }
    );
  });
  if (seq !== refreshSeq) return;

  if (items?.length) {
    renderDock(items);
    dkSendReviewContext(tab, items);
  }
  else if (!cached.length) setTimeout(() => {
    // Nothing reported after a grace period: show the empty state
    if (seq !== refreshSeq) return;
    const container = document.getElementById("techContainer");
    if (container?.querySelector(".dockEmpty")?.textContent === "Scanning…") renderDock([]);
  }, EMPTY_GRACE_MS);
}

// ==========================================
// EVENT LISTENERS & INITIALIZATION
// ==========================================

// Tab switches inside this Dock's window
chrome.tabs.onActivated.addListener(({ windowId }) => {
  if (dockWindowId === null || windowId === dockWindowId) refreshDock();
});

// Navigation / reload of the tab the Dock is showing
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId !== dockTabId) return;
  if (changeInfo.url || changeInfo.status === "complete") refreshDock();
});

// Provider Area jump (bound once; reads the tab/MID from the latest refresh)
document.getElementById("dockProviderAreaBtn")?.addEventListener("click", () => {
  dkTool("provider_area_open");
  awOpenProviderArea(dockAwinTab, dockAwinMID);
});

// Salesforce MID auto fill (bound once; reads the MID from the latest render)
document.getElementById("dockSFFillBtn")?.addEventListener("click", (e) => {
  if (!dockSFMID) return;
  const btnEl = e.currentTarget;
  ["implMIDBox", "inRevMIDBox"].forEach(id => {
    const inputEl = document.getElementById(id);
    if (inputEl) inputEl.value = dockSFMID;
  });
  dkTool("sf_fill");
  btnEl.textContent = "Filled ✓";
  clearTimeout(btnEl.__fillTimer);
  btnEl.__fillTimer = setTimeout(() => { btnEl.textContent = "Auto fill"; }, 1200);
});

// Live detection results written by background.js
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "session" || dockTabId === null) return;

  const sfChange = changes["awh_sf_mid_" + dockTabId];
  if (sfChange) {
    chrome.tabs.get(dockTabId)
      .then(tab => { if (tab.id === dockTabId && isSalesforceURL(tab.url)) setSFMID(sfChange.newValue?.mid || ""); })
      .catch(() => setSFMID("")); // tab closed
  }

  const change = changes["awh_det_" + dockTabId];
  if (!change) return;

  const items = change.newValue?.items;
  if (items) {
    renderDock(items);
    dkSendReviewContext(dockTab, items);
  }
  else renderScanning(); // cleared on page load; content script will report again
});

async function initDock() {
  try {
    const win = await chrome.windows.getCurrent();
    dockWindowId = win?.id ?? null;
  } catch {
    // falls back to currentWindow queries
  }

  dkTrack("surface_open", { surface: "sidepanel" });

  chrome.runtime.sendMessage({ getVersion: true }, (response) => {
    if (chrome.runtime.lastError) return;
    const versionEl = document.querySelector(".headVer");
    if (versionEl && response?.version) versionEl.textContent = response.version;
  });

  refreshDock();

  // Feedback flags (feedback.js): fill the row slots once the gate opens
  if (typeof awhFeedbackGate === "function") {
    awhFeedbackGate().then((isOpen) => { if (isOpen && dkLastItems) renderTechReadout(dkLastItems); });
  }
}

initDock();
