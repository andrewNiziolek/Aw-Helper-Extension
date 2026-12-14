// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/settingsPanel.js — Settings panel in Dock (sidepanel.html); Glance has no Settings entry
// Renders from the registry (scripts/settings.js), markets (scripts/markets.js) and tab lists
// (scripts/tabLists.js). Every control writes through awhSetSetting(), which validates and tracks.

const ST_PRIVACY_URL  = "https://github.com/andrewNiziolek/Aw-Helper-Extension/wiki/Extension-Privacy-Policy";
const ST_BODY_SEL     = [".panel-body", "#dockSiteURL"]; // hidden while Settings is open
const ST_MARKET_TIP   = "Sets the region segment (for example /us/) in the New Implementation and Internal Review tab links. Not set uses United States links. Also used to target announcements and in anonymous usage stats.";
const ST_PRIVACY_TEXT = "Sends which features you use, the type of site you're reviewing (for example, Shopify or OneTrust), your time zone, browser and version. Never sends MIDs, URLs, site names or page data.";

const ST_TOOL_LISTS = [
  { list: "impl", label: "New Implementation" },
  { list: "ir",   label: "Internal Review" }
];

const ST_AUTOCLEAR = [
  { value: "off", label: "Never" },
  { value: "1h",  label: "1 hour" },
  { value: "8h",  label: "8 hours" },
  { value: "24h", label: "24 hours" }
];

function stEscape(s = ""){ return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }

// --- MARKUP ---
function stToggleRow(key, label) {
  return `
    <label class="settingsRow">
      <span class="settingsRow__label">${stEscape(label)}</span>
      <span class="awhToggle">
        <input type="checkbox" data-awh-setting="${key}">
        <span class="awhToggle__track" aria-hidden="true"></span>
      </span>
    </label>`;
}

function stSelectRow(key, label, options, tip = "") {
  const opts = options.map(o => `<option value="${stEscape(o.value)}">${stEscape(o.label)}</option>`).join("");
  const tipHTML = tip
    ? ` <span class="settingsTip tooltip" data-tooltip="${stEscape(tip)}" tabindex="0" aria-label="${stEscape(tip)}">?</span>`
    : "";
  return `
    <label class="settingsRow">
      <span class="settingsRow__label">${stEscape(label)}${tipHTML}</span>
      <select class="settingsSelect" data-awh-setting="${key}">${opts}</select>
    </label>`;
}

function stLinksBlock({ list, label }) {
  const links = self.AWH_TAB_LISTS?.[list] || [];
  const checks = links.map(it => `
        <label class="settingsCheck">
          <input type="checkbox" data-awh-tab-list="${list}" value="${stEscape(it.id)}">
          <span>${stEscape(it.label)}</span>
        </label>`).join("");
  return `
    <details class="settingsLinks">
      <summary class="settingsLinks__summary">
        <span>${stEscape(label)}</span>
        <span class="settingsLinks__count" data-awh-tab-count="${list}"></span>
      </summary>
      <div class="settingsLinks__body">${checks}</div>
    </details>`;
}

function stBuildMarkup() {
  const markets = Array.isArray(self.AWH_MARKETS) ? self.AWH_MARKETS : [];
  const marketOptions = [
    { value: "unset", label: `Not set (${markets[0]?.label || "default"} links)` },
    ...markets.map(m => ({ value: m.code, label: m.label }))
  ];

  return `
    <div class="settingsHead">
      <button type="button" class="settingsBack" id="settingsBackBtn" aria-label="Back">
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>
        <span>Back</span>
      </button>
      <h2 class="settingsHead__title">Settings</h2>
    </div>

    <div class="settingsGroup">
      <p class="settingsGroup__title">General</p>
      ${stSelectRow("awh_market", "Market", marketOptions, ST_MARKET_TIP)}
      ${stToggleRow("awh_show_update_page", "Show update notes after updates")}
    </div>

    <div class="settingsGroup">
      <p class="settingsGroup__title">Features</p>
      ${stToggleRow("awh_feature_sf_panel", "Salesforce case panel")}
      ${stToggleRow("awh_feature_badge", "Toolbar detection badge")}
    </div>

    <div class="settingsGroup">
      <p class="settingsGroup__title">Tab groups</p>
      ${stToggleRow("awh_tabs_focus_first", "Focus the first tab when opening a group")}
      ${ST_TOOL_LISTS.map(stLinksBlock).join("")}
    </div>

    <div class="settingsGroup">
      <p class="settingsGroup__title">Clipboard</p>
      ${stSelectRow("awh_clip_autoclear", "Auto-clear saved MID/CR/notes", ST_AUTOCLEAR)}
    </div>

    <div class="settingsGroup">
      <p class="settingsGroup__title">Privacy</p>
      ${stToggleRow("awh_analytics_enabled", "Share anonymous usage stats")}
      <p class="settingsHelp">${stEscape(ST_PRIVACY_TEXT)}</p>
      <a href="#" class="settingsLink" id="settingsPrivacyLink">What's sent?</a>
      ${stToggleRow("awh_feedback_enabled", "Show feedback prompts")}
      <p class="settingsHelp">Also hidden when usage stats are off.</p>
    </div>`;
}

// --- STATE SYNC ---
function stSyncControls(panelEl, settings) {
  if (!panelEl || !settings) return;

  panelEl.querySelectorAll("[data-awh-setting]").forEach(el => {
    const value = settings[el.dataset.awhSetting];
    if (el.type === "checkbox") el.checked = value === true;
    else if (value !== undefined) el.value = String(value);
  });

  ST_TOOL_LISTS.forEach(({ list }) => {
    const disabled = settings[`awh_tabs_disabled_${list}`] || [];
    const boxes = panelEl.querySelectorAll(`input[data-awh-tab-list="${list}"]`);
    boxes.forEach(box => { box.checked = !disabled.includes(box.value); });
    const countEl = panelEl.querySelector(`[data-awh-tab-count="${list}"]`);
    if (countEl) countEl.textContent = `${boxes.length - disabled.length} of ${boxes.length} on`;
  });
}

async function stResync(panelEl) {
  if (typeof awhGetSettings !== "function") return;
  stSyncControls(panelEl, await awhGetSettings());
}

async function stHandleChange(panelEl, e) {
  const el = e.target;
  if (!el || typeof awhSetSetting !== "function") return;

  let ok = true;
  // 1. Registry controls (toggles and selects)
  if (el.dataset.awhSetting) {
    const value = el.type === "checkbox" ? el.checked : el.value;
    ok = await awhSetSetting(el.dataset.awhSetting, value);
  }
  // 2. Tab group links: unchecked boxes become the disabled list
  else if (el.dataset.awhTabList) {
    const list = el.dataset.awhTabList;
    const disabled = [...panelEl.querySelectorAll(`input[data-awh-tab-list="${list}"]`)]
      .filter(box => !box.checked)
      .map(box => box.value);
    ok = await awhSetSetting(`awh_tabs_disabled_${list}`, disabled);
  }
  else return;

  if (!ok) await stResync(panelEl); // rejected: show the stored value again
}

// --- OPEN / CLOSE ---
function stSetOpen(panelEl, btnEl, open) {
  panelEl.classList.toggle("is-hidden", !open);
  ST_BODY_SEL.forEach(sel => document.querySelector(sel)?.classList.toggle("is-hidden", open));
  if (btnEl) {
    btnEl.classList.toggle("is-active", open);
    btnEl.setAttribute("aria-expanded", String(open));
  }
  if (open) panelEl.scrollTop = 0;
}

async function initSettingsPanel() {
  const panelEl = document.getElementById("settingsPanel");
  const btnEl = document.getElementById("settingsBtn");
  if (!panelEl || !btnEl || btnEl.dataset.stBound) return;
  btnEl.dataset.stBound = "true";

  panelEl.innerHTML = stBuildMarkup();
  await stResync(panelEl);

  btnEl.addEventListener("click", async () => {
    const open = panelEl.classList.contains("is-hidden");
    if (open) await stResync(panelEl);
    stSetOpen(panelEl, btnEl, open);
  });

  panelEl.addEventListener("change", e => stHandleChange(panelEl, e));

  panelEl.addEventListener("click", (e) => {
    if (e.target.closest?.("#settingsBackBtn")) {
      stSetOpen(panelEl, btnEl, false);
      btnEl.focus();
      return;
    }
    if (e.target.closest?.("#settingsPrivacyLink")) {
      e.preventDefault();
      chrome.tabs.create({ url: ST_PRIVACY_URL });
    }
  });

  // Live sync with writes from elsewhere (consent prompt, another Dock window) and with rejected writes
  if (typeof awhOnSettingsChanged === "function") {
    awhOnSettingsChanged(() => { stResync(panelEl); });
  }
}

initSettingsPanel();
