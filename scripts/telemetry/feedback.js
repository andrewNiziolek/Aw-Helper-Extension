// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/telemetry/feedback.js — in-extension feedback, Dock only (PLAN.md phase 1f; kept out of Glance to avoid clutter)
// 1. Micro-feedback: "Was this helpful?" bar after a tool is used -> feedback_given { tool, rating }
// 2. Detection feedback: flag per detected row -> detection_feedback { detector, verdict: "false_positive" };
//    "Something missing?" pick list -> verdict: "missed"
// Sends category values only (tool names, detector slugs). Never a URL, host, MID or free text.
// Everything stays hidden unless analytics is really active (config + opt-in) and feedback prompts are on.

// --- CONSTANTS ---
const FB_COHORT_LT  = 20;                       // prompt only for cohorts 0-19
const FB_GAP_MS     = 14 * 24 * 60 * 60 * 1000; // 14 days between prompts
const FB_MAX_SHOWN  = 3;                        // prompts per install, ever
const FB_TOAST_MS   = 1500;
const FB_SKIP_KEYS  = ["consent"];              // TECH_CONFIG keys never offered in the pick list

// Dock tools that prompt (clipboard_save fires on typing; dock_open is a Glance tool)
const FB_PROMPT_TOOLS = [
  "new_impl_tabs", "internal_review_tabs", "test_url", "clipboard_clear",
  "copy_myshopify", "provider_area_open", "sf_fill", "chip_link"
];

const FB_FLAG_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false"><path fill="currentColor" d="M5 3h2v18H5zM8 4h11l-2.5 4.5L19 13H8z"/></svg>`;

let fbGateOpen      = false; // sync copy for the renderers
let fbGatePromise   = null;
let fbPromptUsed    = false; // one prompt per page load at most
let fbPromptBusy    = false;
let fbMissingOpen   = false; // pick list stays open across re-renders
let fbDetectedKeys  = [];
const FB_SENT       = new Set(); // "fp_<slug>" / "missed_<slug>" sent this page load

// --- HELPERS ---
function fbEscape(s = ""){ return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function fbSlug(name){ return typeof awhDetectorSlug === "function" ? awhDetectorSlug(name) : ""; }
function fbTechConfig(){ return (typeof TECH_CONFIG === "object" && TECH_CONFIG) ? TECH_CONFIG : {}; }

// Original sender, captured before the wrap below
const fbSend = typeof self.awhTrack === "function" ? self.awhTrack : () => {};

// --- GATE: feedback setting on AND analytics really sending (asks the service worker) ---
function fbResolveGate() {
  if (!fbGatePromise) {
    fbGatePromise = (async () => {
      const hidden = (why) => { console.info("[AWH feedback] hidden:", why); return false; };
      try {
        if (typeof awhGetSettings !== "function") return hidden("settings module missing");
        const settings = await awhGetSettings();
        if (settings.awh_feedback_enabled === false) return hidden("feedback prompts turned off in Settings");

        const status = await new Promise((resolve) => {
          try {
            chrome.runtime.sendMessage({ type: "AWH_ANALYTICS_ACTIVE" }, (r) => {
              if (chrome.runtime.lastError) return resolve("no answer from the service worker (reload the extension?)");
              resolve(r?.active === true ? "active" : "analytics not active (no config, or usage stats off)");
            });
          } catch {
            resolve("extension context invalidated");
          }
        });
        return status === "active" ? true : hidden(status);
      } catch (e) {
        return hidden(`gate check failed: ${e?.name || "Error"}`); // fail closed
      }
    })().then((isOpen) => {
      fbGateOpen = isOpen;
      return isOpen;
    });
  }
  return fbGatePromise;
}

// Surfaces re-render their rows once this resolves true, so the flag slots fill in
self.awhFeedbackGate = fbResolveGate;

// --- TOAST ---
function awhToast(text) {
  let toastEl = document.getElementById("awhToast");
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.id = "awhToast";
    toastEl.className = "awhToast";
    toastEl.setAttribute("role", "status");
    toastEl.setAttribute("aria-live", "polite");
    document.body?.appendChild(toastEl);
  }
  toastEl.textContent = text;
  toastEl.classList.add("is-visible");
  clearTimeout(toastEl.__toastTimer);
  toastEl.__toastTimer = setTimeout(() => toastEl.classList.remove("is-visible"), FB_TOAST_MS);
}

// --- 1. MICRO-FEEDBACK ---
function fbCloseBar() {
  document.getElementById("awhFeedbackBar")?.remove();
  document.documentElement.classList.remove("is-fb-open");
}

function fbShowBar(tool) {
  if (!document.body || document.getElementById("awhFeedbackBar")) return;

  const barEl = document.createElement("div");
  barEl.id = "awhFeedbackBar";
  barEl.className = "awhFbBar";
  barEl.setAttribute("role", "group");
  barEl.setAttribute("aria-label", "Feedback");
  barEl.innerHTML = `
    <span class="awhFbBar__text">Was this helpful?</span>
    <button type="button" class="awhFbBar__btn" data-awh-rating="up" aria-label="Yes, it was helpful">👍</button>
    <button type="button" class="awhFbBar__btn" data-awh-rating="down" aria-label="No, it wasn't helpful">👎</button>
    <button type="button" class="awhFbBar__btn awhFbBar__close" data-awh-rating="dismiss" aria-label="Dismiss">✕</button>`;

  barEl.addEventListener("click", (e) => {
    const btnEl = e.target.closest?.("[data-awh-rating]");
    if (!btnEl) return;
    const rating = btnEl.dataset.awhRating;
    fbSend("feedback_given", { tool, rating });
    fbCloseBar();
    if (rating !== "dismiss") awhToast("Thanks");
  });

  document.body.appendChild(barEl);
  document.documentElement.classList.add("is-fb-open");
}

async function fbAfterTool(tool) {
  if (fbPromptUsed || fbPromptBusy || !FB_PROMPT_TOOLS.includes(tool)) return;
  fbPromptBusy = true;
  try {
    if (!(await fbResolveGate())) return;
    const cohort = typeof awhGetCohort === "function" ? await awhGetCohort() : 99;
    if (cohort >= FB_COHORT_LT) return console.info("[AWH feedback] prompt skipped: cohort", cohort, `(needs < ${FB_COHORT_LT})`);

    const {
      awh_feedback_last_shown: lastShown = 0,
      awh_feedback_count: shownCount = 0
    } = await chrome.storage.local.get(["awh_feedback_last_shown", "awh_feedback_count"]);
    if ((Number(shownCount) || 0) >= FB_MAX_SHOWN) return console.info("[AWH feedback] prompt skipped: shown", FB_MAX_SHOWN, "times already");
    if (Number(lastShown) && Date.now() - Number(lastShown) < FB_GAP_MS) return console.info("[AWH feedback] prompt skipped: shown in the last 14 days");

    // Count it before rendering so Glance and Dock can't both show it
    await chrome.storage.local.set({
      awh_feedback_last_shown: Date.now(),
      awh_feedback_count: (Number(shownCount) || 0) + 1
    });
    fbPromptUsed = true;
    fbShowBar(tool);
  } catch {
    // storage unavailable; skip the prompt (fail closed)
  } finally {
    fbPromptBusy = false;
  }
}

// Watch tool_used without new click listeners: every caller (glTool, dkTool, toolHelpers.js,
// clipSaver.js, chipLinks.js, awhTrackOnce) looks up the global awhTrack at call time.
if (typeof self.awhTrack === "function" && !self.awhTrack.__fbWrapped) {
  const fbWrapped = function awhTrack(name, params = {}) {
    fbSend(name, params);
    if (name === "tool_used") fbAfterTool(params?.tool);
  };
  fbWrapped.__fbWrapped = true;
  self.awhTrack = fbWrapped;
}

// --- 2. DETECTION FEEDBACK ---
// Row slot: always the same width so row alignment never changes; empty when the gate is closed
self.awhFeedbackFlagSlot = function awhFeedbackFlagSlot(configKey) {
  const tech = fbTechConfig()[configKey];
  const slug = tech ? fbSlug(tech.name) : "";
  if (!fbGateOpen || !slug) return `<span class="awhFlagSlot" aria-hidden="true"></span>`;

  const isSent = FB_SENT.has("fp_" + slug);
  return `<span class="awhFlagSlot"><button type="button" class="awhFlagBtn${isSent ? " is-sent" : ""}" data-awh-detector="${fbEscape(slug)}"`
    + ` aria-label="Report wrong detection: ${fbEscape(tech.name)}" title="${isSent ? "Thanks" : "Wrong?"}"${isSent ? " disabled" : ""}>${FB_FLAG_SVG}</button></span>`;
};

function fbMissingMarkup() {
  const config = fbTechConfig();
  const options = Object.keys(config)
    .filter(k => !FB_SKIP_KEYS.includes(k) && !fbDetectedKeys.includes(k))
    .map(k => ({ name: config[k]?.name || "", slug: fbSlug(config[k]?.name) }))
    .filter(o => o.slug && !FB_SENT.has("missed_" + o.slug))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!options.length) return "";

  if (!fbMissingOpen) {
    return `
      <div class="awhFbMissing">
        <button type="button" class="awhFbMissing__open">Something missing?</button>
      </div>`;
  }
  return `
      <div class="awhFbMissing is-open">
        <select class="awhFbMissing__select" aria-label="Which detection is missing?">
          ${options.map(o => `<option value="${fbEscape(o.slug)}">${fbEscape(o.name)}</option>`).join("")}
        </select>
        <button type="button" class="awhFbMissing__btn" data-awh-fb="send">Send</button>
        <button type="button" class="awhFbMissing__btn" data-awh-fb="cancel">Cancel</button>
      </div>`;
}

function fbRenderMissing(container) {
  container.querySelector(".awhFbMissing")?.remove();
  const html = fbMissingMarkup();
  if (html) container.insertAdjacentHTML("beforeend", html);
}

// Call after each render of the detection list; detectedKeys = TECH_CONFIG keys shown on this page
self.awhBindDetectionFeedback = function awhBindDetectionFeedback(container, detectedKeys = []) {
  if (!container || !fbGateOpen) return;
  fbDetectedKeys = Array.isArray(detectedKeys) ? detectedKeys : [];
  fbRenderMissing(container);

  if (container.dataset.fbBound) return;
  container.dataset.fbBound = "true";

  container.addEventListener("click", (e) => {
    // 1. False positive flag on a row
    const flagEl = e.target.closest?.(".awhFlagBtn");
    if (flagEl) {
      const slug = flagEl.dataset.awhDetector || "";
      if (!slug || FB_SENT.has("fp_" + slug)) return;
      FB_SENT.add("fp_" + slug);
      fbSend("detection_feedback", { detector: slug, verdict: "false_positive" });
      flagEl.classList.add("is-sent");
      flagEl.disabled = true;
      flagEl.title = "Thanks";
      awhToast("Thanks");
      return;
    }

    // 2. "Something missing?" pick list
    if (e.target.closest?.(".awhFbMissing__open")) {
      fbMissingOpen = true;
      fbRenderMissing(container);
      container.querySelector(".awhFbMissing__select")?.focus();
      return;
    }
    const actionEl = e.target.closest?.("[data-awh-fb]");
    if (!actionEl) return;

    if (actionEl.dataset.awhFb === "send") {
      const slug = container.querySelector(".awhFbMissing__select")?.value || "";
      if (slug && !FB_SENT.has("missed_" + slug)) {
        FB_SENT.add("missed_" + slug);
        fbSend("detection_feedback", { detector: slug, verdict: "missed" });
        awhToast("Thanks");
      }
    }
    fbMissingOpen = false;
    fbRenderMissing(container);
  });
};

// ==========================================
// INITIALIZATION
// ==========================================
fbResolveGate();
