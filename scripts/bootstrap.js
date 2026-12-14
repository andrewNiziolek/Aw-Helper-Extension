// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// --- bootstrap.js ---
(() => {
  // --- Configuration ---
  const OBSERVER_TARGET_SELECTOR = '.oneCenterStage'; // Monitor the main content area where case details load
  const OBSERVER_START_DELAY_MS = 1000; // Slightly longer delay to allow initial Salesforce load
  const HANDLE_DELAY_MS = 400; // Debounce/delay for handling mutations (adjust based on how quickly SF updates)

  // --- State ---
  let currentInjectedCaseId = null; // Track the case ID for which the panel is currently injected
  let injectionModule = null;
  let observer = null;
  let handleTimeout = null;
  let isHandling = false; // Flag to prevent concurrent executions of handleStateChange
  let lastPublishedMid; // undefined until the first publish so a null is still sent once
  let sfPanelEnabled = true; // Settings -> Features -> Salesforce case panel (only the panel is gated)
  let lastMidCaseId = null; // case whose MID was already looked up and published

  console.log('[Awin Helper] Bootstrapper v5.2 (Case panel + TSE links) initializing...');

  // --- Utilities ---
  function getCaseIdFromPath() {
    const match = window.location.pathname.match(/\/lightning\/r\/Case\/([a-zA-Z0-9]{15,18})\/view/); // More specific ID match
    return match ? match[1] : null;
  }

  function getTseIdFromPath() {
    const match = window.location.pathname.match(/\/lightning\/r\/TSE__c\/([a-zA-Z0-9]{15,18})\/view/);
    return match ? match[1] : null;
  }

  // Share the page MID with background.js so Dock can auto fill its tools
  function publishMid(mid) {
    const value = mid || null;
    if (value === lastPublishedMid) return;
    lastPublishedMid = value;
    try {
      chrome.runtime.sendMessage({ type: "AWH_SF_MID", mid: value }, () => {
        void chrome.runtime.lastError; // background asleep; next change republishes
      });
    } catch {
      // extension context invalidated (extension reloaded)
    }
  }

  async function loadInjectionModule() {
    if (!injectionModule) {
      try {
        // Use dynamic import to load the module
        injectionModule = await import(chrome.runtime.getURL('scripts/injected.js'));
        // Check if necessary functions exist
        if (!injectionModule.findMidOnPage || !injectionModule.injectCasePanelOnce || !injectionModule.removeCasePanel || !injectionModule.decorateTseMids) {
             console.error('[Awin Helper] Critical Error: Required functions (findMidOnPage, injectCasePanelOnce, removeCasePanel, decorateTseMids) not found in injected.js module.');
             injectionModule = null; // Invalidate module
             return null;
        }
      } catch (error) {
        console.error('[Awin Helper] Failed to load injected script module:', error);
        injectionModule = null; // Reset on failure
      }
    }
    return injectionModule;
  }

  //Core Logic (Handler for Observer/Initial Check)
  async function handleStateChange() {
    // Prevent multiple simultaneous runs caused by rapid mutations
    if (isHandling) {
        console.log('[Awin Helper] State change handling already in progress. Skipping.');
        return;
    }
    isHandling = true;

    const mod = await loadInjectionModule();
    if (!mod) {
      console.warn('[Awin Helper] Injection module not available. Aborting state check.');
      isHandling = false;
      return;
    }

    const caseIdOnPage = getCaseIdFromPath();

    try {
      //Scenario 1: We are on a Case Page
      if (caseIdOnPage) {
        // 1a. Panel turned off in Settings: no panel, but Dock auto fill still gets the MID
        if (!sfPanelEnabled) {
          if (lastMidCaseId !== caseIdOnPage) {
            lastMidCaseId = caseIdOnPage;
            const mid = await mod.findMidOnPage();
            if (getCaseIdFromPath() === caseIdOnPage) publishMid(mid);
            else lastMidCaseId = null; // navigated away mid-search; look up again next time
          }
        }
        // 1b. If the panel isn't injected OR it's injected for the wrong case
        else if (currentInjectedCaseId !== caseIdOnPage) {
          console.log(`[Awin Helper] State change detected: Need panel for Case ${caseIdOnPage}.`);

          // Remove any existing panel first (important when switching cases)
          if (currentInjectedCaseId !== null) {
            console.log(`[Awin Helper] Removing panel for previous case: ${currentInjectedCaseId}`);
            await mod.removeCasePanel(); // Use await if removeCasePanel is async (it's not here, but good practice)
          }
          currentInjectedCaseId = null; // Panel is conceptually gone, even if removal fails momentarily

          //Find MID
          const mid = await mod.findMidOnPage(); // This now handles the waiting

          //Inject panel with found MID
          if (getCaseIdFromPath() !== caseIdOnPage) {
             console.warn(`[Awin Helper] User navigated away from Case ${caseIdOnPage} during MID search. Aborting injection.`);
             isHandling = false;
             return; // Avoid injecting if the context changed *during* the async MID search
          }

          publishMid(mid);
          lastMidCaseId = caseIdOnPage;
          if (!sfPanelEnabled) return; // turned off in Settings during the MID search (finally resets isHandling)

          console.log(`[Awin Helper] Attempting injection for case: ${caseIdOnPage} with MID: ${mid}`);
          const success = mod.injectCasePanelOnce(mid); // Pass the found MID (or null)

          if (success) {
            console.log(`[Awin Helper] Injection successful for case: ${caseIdOnPage}`);
            currentInjectedCaseId = caseIdOnPage; // Update state *only on successful injection*
          } else {
            console.warn(`[Awin Helper] Injection attempt failed for case: ${caseIdOnPage}. Panel anchor might not be ready yet. Will retry on next relevant mutation.`);
            currentInjectedCaseId = null; // Ensure we retry injection next time if it failed
          }
        } else {
        }
      }
      //Scenario 2: We are NOT on a Case Page
      else {
        lastMidCaseId = null;
        // If a panel *is* currently injected, remove it
        if (currentInjectedCaseId !== null) {
          console.log(`[Awin Helper] State change: Navigated away from case ${currentInjectedCaseId}. Removing panel.`);
          await mod.removeCasePanel();
          currentInjectedCaseId = null; // Update state
        }

        //Scenario 3: TSE__c (Implementation) record: MID links + IR Start (idempotent, debounced by the observer)
        if (getTseIdFromPath()) publishMid(mod.decorateTseMids());
        else publishMid(null);
      }
    } catch (error) {
       console.error('[Awin Helper] Error during handleStateChange:', error);
       // Cautious reset? Maybe try removing panel just in case.
       try { await mod?.removeCasePanel(); } catch (_) {}
       currentInjectedCaseId = null;
    } finally {
        isHandling = false; // Allow next handling run
    }
  }

  // --- Observer Setup ---
  function startObserver() {
    if (observer) {
        console.log('[Awin Helper] Disconnecting previous MutationObserver.');
        observer.disconnect();
    }

    const targetNode = document.querySelector(OBSERVER_TARGET_SELECTOR);
    if (!targetNode) {
        console.warn(`[Awin Helper] Observer target ('${OBSERVER_TARGET_SELECTOR}') not found. Using document.body. This might be inefficient.`);
        // Fallback to body, but ideally the target selector should work
        // Consider retrying finding the target node after a delay if needed.
    }
    const nodeToObserve = targetNode || document.body;

    observer = new MutationObserver((mutationsList, obs) => {
      // Debounce the handler: Wait for mutations to "settle" before acting.
      clearTimeout(handleTimeout);
      handleTimeout = setTimeout(handleStateChange, HANDLE_DELAY_MS);
    });

    observer.observe(nodeToObserve, {
      childList: true, // Detect additions/removals of nodes
      subtree: true    // Observe descendants as well (crucial for SPAs)
    });

    // Perform an initial check shortly after the observer starts.
    setTimeout(handleStateChange, HANDLE_DELAY_MS + 200);
  }

  // --- Settings (scripts/settings.js runs before this content script) ---
  async function onPanelSettingChanged(changes) {
    const change = changes.awh_feature_sf_panel;
    if (!change) return;
    sfPanelEnabled = change.newValue !== false;
    if (!sfPanelEnabled) {
      const mod = await loadInjectionModule();
      try { mod?.removeCasePanel(); } catch { /* panel already gone */ }
      currentInjectedCaseId = null;
    } else {
      handleStateChange(); // inject now rather than waiting for the next mutation
    }
  }

  async function initSettings() {
    try {
      if (typeof awhGetSettings === "function") {
        sfPanelEnabled = (await awhGetSettings()).awh_feature_sf_panel !== false;
      }
      if (typeof awhOnSettingsChanged === "function") awhOnSettingsChanged(onPanelSettingChanged);
    } catch {
      // settings unavailable; keep the 3.0 default (panel on)
    }
  }

  // Initialization
  // Delay observer setup slightly to allow initial page elements to settle
  initSettings().finally(() => setTimeout(startObserver, OBSERVER_START_DELAY_MS));

})();