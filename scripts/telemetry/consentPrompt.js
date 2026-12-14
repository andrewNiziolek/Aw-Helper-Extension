// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/consentPrompt.js — one-time usage analytics consent prompt (PLAN.md phase 1g)
// Glance: a full overlay over all Glance UI until answered. Dock: the first card in .panel-body (#awhConsentMount).
// Shows only when unanswered (awh_analytics_prompted), analytics is still off, and this build can send
// (analyticsConfig.js present). No close button: the user must pick one.
// Allow -> awh_analytics_enabled: true; No thanks -> stays false.
// awhSetSetting() writes awh_analytics_prompted with either answer, so Settings counts as an answer too.

const CP_PRIVACY_URL = "https://github.com/andrewNiziolek/Aw-Helper-Extension/wiki/Extension-Privacy-Policy";
const CP_TEXT        = "Help improve Awin Helper by sharing which features you use? Never sends MIDs, URLs, site names or page data.";
const CP_ROOT_ID     = "awhConsentPrompt";

// --- GATE ---
async function cpShouldShow() {
  try {
    const {
      awh_analytics_prompted: prompted,
      awh_analytics_enabled: enabled
    } = await chrome.storage.local.get(["awh_analytics_prompted", "awh_analytics_enabled"]);
    if (prompted === true || enabled === true) return false;
  } catch {
    return false; // storage unavailable; don't ask
  }

  // Builds without analyticsConfig.js can't send, so there's nothing to ask about
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "AWH_ANALYTICS_ACTIVE" }, (r) => {
        if (chrome.runtime.lastError) return resolve(false);
        resolve(r?.configured === true);
      });
    } catch {
      resolve(false); // extension context invalidated
    }
  });
}

// --- MARKUP ---
function cpMarkup(isOverlay) {
  const card = `
    <div class="awhConsent__card${isOverlay ? "" : " inner-card dockCard"}">
      <p class="awhConsent__text" id="awhConsentText">${CP_TEXT}</p>
      <div class="awhConsent__actions">
        <button type="button" class="awhConsent__btn awhConsent__btn--allow" data-awh-consent="allow">Allow</button>
        <button type="button" class="awhConsent__btn" data-awh-consent="decline">No thanks</button>
        <a class="awhConsent__link" href="${CP_PRIVACY_URL}" data-awh-consent="info">What's sent?</a>
      </div>
    </div>`;
  return isOverlay ? `<div class="awhConsent__scrim">${card}</div>` : card;
}

function cpRemove() {
  document.getElementById(CP_ROOT_ID)?.remove();
  document.documentElement.classList.remove("is-consent-open");
  document.querySelectorAll("[data-awh-consent-inert]").forEach((el) => {
    el.inert = false;
    el.removeAttribute("data-awh-consent-inert");
  });
}

// Glance overlay: keep keyboard focus out of the UI underneath until answered
function cpSetBackgroundInert(rootEl) {
  for (const el of document.body?.children || []) {
    if (el === rootEl || el.tagName === "SCRIPT" || el.inert) continue;
    el.inert = true;
    el.setAttribute("data-awh-consent-inert", "");
  }
}

// --- RENDER ---
function cpRender() {
  if (!document.body || document.getElementById(CP_ROOT_ID)) return;
  const isOverlay = document.documentElement.dataset.awhSurface !== "sidepanel";

  let rootEl;
  if (isOverlay) {
    rootEl = document.createElement("div");
    rootEl.className = "awhConsent awhConsent--overlay";
    rootEl.setAttribute("role", "dialog");
    rootEl.setAttribute("aria-modal", "true");
    rootEl.setAttribute("aria-labelledby", "awhConsentText");
    document.body.appendChild(rootEl);
    document.documentElement.classList.add("is-consent-open");
  } else {
    const mount = document.getElementById("awhConsentMount");
    if (!mount) return;
    rootEl = document.createElement("div");
    rootEl.className = "awhConsent awhConsent--card";
    rootEl.setAttribute("role", "region");
    rootEl.setAttribute("aria-labelledby", "awhConsentText");
    mount.appendChild(rootEl);
  }
  rootEl.id = CP_ROOT_ID;
  rootEl.innerHTML = cpMarkup(isOverlay);

  rootEl.addEventListener("click", async (e) => {
    const actionEl = e.target.closest?.("[data-awh-consent]");
    if (!actionEl) return;
    const action = actionEl.dataset.awhConsent;

    if (action === "info") {
      e.preventDefault();
      chrome.tabs.create({ url: CP_PRIVACY_URL }); // prompt stays unanswered until Allow / No thanks
      return;
    }
    if (actionEl.dataset.cpBusy) return;
    actionEl.dataset.cpBusy = "true";

    // 1. Allow: the setting_changed event from awhSetSetting is the first event this install sends
    // 2. No thanks: analytics stays off; only awh_analytics_prompted is recorded
    const isAllow = action === "allow";
    let ok = false;
    if (typeof awhSetSetting === "function") ok = await awhSetSetting("awh_analytics_enabled", isAllow);
    if (!ok) {
      try {
        await chrome.storage.local.set({ awh_analytics_enabled: isAllow, awh_analytics_prompted: true });
      } catch {
        // storage unavailable; the prompt shows again next open
      }
    }
    cpRemove();
  });

  if (isOverlay) {
    cpSetBackgroundInert(rootEl);
    rootEl.querySelector(".awhConsent__btn--allow")?.focus();
  }
}

// --- INIT ---
async function initConsentPrompt() {
  if (!(await cpShouldShow())) return;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", cpRender, { once: true });
  } else {
    cpRender();
  }
}

// Answered elsewhere (Glance, Settings, another window): close this one too
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.awh_analytics_prompted?.newValue === true || changes.awh_analytics_enabled?.newValue === true) cpRemove();
});

initConsentPrompt();
