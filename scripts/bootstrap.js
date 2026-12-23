// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// --- bootstrap.js ---
(() => {
  // --- Configuration ---
  const OBSERVER_TARGET_SELECTOR = '.oneCenterStage'; // Monitor the main content area where case details load
  const OBSERVER_START_DELAY_MS = 1000; // Slightly longer delay to allow initial Salesforce load
  const MID_RETRY_MS = [2000, 4000, 8000, 15000, 30000]; // waits between extra MID lookups, then give up until the tab is shown again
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
  let rerunWanted = false; // page changed while a run was in progress; run once more afterwards
  let panelMid = null; // MID shown in the injected panel (null = "No MID" panel)
  let missingMidCaseId = null; // case whose MID wasn't found yet
  let midRetryCount = 0;
  let midRetryTimer = null;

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
        if (!injectionModule.findMidOnPage || !injectionModule.injectCasePanelOnce || !injectionModule.removeCasePanel || !injectionModule.hasCasePanel || !injectionModule.decorateTseMids) {
             console.error('[Awin Helper] Critical Error: Required functions (findMidOnPage, injectCasePanelOnce, removeCasePanel, hasCasePanel, decorateTseMids) not found in injected.js module.');
             injectionModule = null; // Invalidate module
             return null;
        }
      } catch (error) {
        if (isAlive()) console.error('[Awin Helper] Failed to load injected script module:', error);
        injectionModule = null; // Reset on failure
      }
    }
    return injectionModule;
  }

  // --- Extension reloaded / updated: this copy of the script outlives it, so stop quietly.
  // Anything logged with console.warn / console.error lands on chrome://extensions. ---
  const lifeCtl = new AbortController();
  const isAlive = () => !!globalThis.chrome?.runtime?.id;
  function shutDown() {
    lifeCtl.abort();
    observer?.disconnect();
    clearTimeout(handleTimeout);
    clearTimeout(midRetryTimer);
  }

  function queueHandle() {
    if (!isAlive()) return shutDown();
    clearTimeout(handleTimeout);
    handleTimeout = setTimeout(handleStateChange, HANDLE_DELAY_MS);
  }

  function finishRun() {
    isHandling = false;
    if (!rerunWanted) return;
    rerunWanted = false;
    queueHandle();
  }

  // --- MID retry: cases opened together render slowly, so the first lookup can come up empty ---
  function clearMidRetry() {
    clearTimeout(midRetryTimer);
    missingMidCaseId = null;
    midRetryCount = 0;
  }

  function scheduleMidRetry() {
    clearTimeout(midRetryTimer);
    if (!missingMidCaseId || midRetryCount >= MID_RETRY_MS.length) return;
    midRetryTimer = setTimeout(retryMid, MID_RETRY_MS[midRetryCount]);
  }

  // Call after every full lookup: starts the retries for an empty result, stops them for a found MID
  function noteMidResult(caseId, mid) {
    if (mid) return clearMidRetry();
    if (missingMidCaseId !== caseId) midRetryCount = 0;
    missingMidCaseId = caseId;
    scheduleMidRetry();
  }

  async function retryMid() {
    if (!isAlive()) return shutDown();
    const caseId = missingMidCaseId;
    if (!caseId || getCaseIdFromPath() !== caseId) return clearMidRetry();
    if (isHandling) return scheduleMidRetry(); // busy; same attempt later

    isHandling = true;
    midRetryCount++;
    try {
      const mod = await loadInjectionModule();
      const mid = mod ? await mod.findMidOnPage(2) : null;
      if (missingMidCaseId !== caseId) return;
      if (getCaseIdFromPath() !== caseId) { clearMidRetry(); rerunWanted = true; return; }
      if (!mid) return scheduleMidRetry();

      clearMidRetry();
      publishMid(mid);
      if (!sfPanelEnabled) return;

      // Swap the "No MID" panel for the real one
      mod.removeCasePanel();
      const isInjected = mod.injectCasePanelOnce(mid);
      currentInjectedCaseId = isInjected ? caseId : null;
      panelMid = isInjected ? mid : null;
      if (!isInjected) rerunWanted = true;
    } catch (error) {
      if (isAlive()) console.error("[Awin Helper] MID retry failed:", error);
    } finally {
      finishRun();
    }
  }

  // Background tabs render late: look again as soon as the tab is shown
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (missingMidCaseId) {
      midRetryCount = 0;
      clearTimeout(midRetryTimer);
      midRetryTimer = setTimeout(retryMid, HANDLE_DELAY_MS);
    } else if (observer) {
      queueHandle();
    }
  }, { signal: lifeCtl.signal });

  //Core Logic (Handler for Observer/Initial Check)
  async function handleStateChange() {
    if (!isAlive()) return shutDown();
    // Prevent multiple simultaneous runs caused by rapid mutations
    if (isHandling) {
        rerunWanted = true; // don't lose this change; finishRun() picks it up
        return;
    }
    isHandling = true;

    const mod = await loadInjectionModule();
    if (!mod) {
      if (isAlive()) console.warn('[Awin Helper] Injection module not available. Aborting state check.');
      rerunWanted = false; // nothing to run without the module
      finishRun();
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
            if (getCaseIdFromPath() === caseIdOnPage) {
              publishMid(mid);
              noteMidResult(caseIdOnPage, mid);
            } else {
              lastMidCaseId = null; // navigated away mid-search; look up again
              rerunWanted = true;
            }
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
             console.log(`[Awin Helper] User navigated away from Case ${caseIdOnPage} during MID search. Aborting injection.`);
             rerunWanted = true; // the new page still needs its own run
             return; // Avoid injecting if the context changed *during* the async MID search
          }

          publishMid(mid);
          noteMidResult(caseIdOnPage, mid);
          lastMidCaseId = caseIdOnPage;
          if (!sfPanelEnabled) return; // turned off in Settings during the MID search (finally resets isHandling)

          console.log(`[Awin Helper] Attempting injection for case: ${caseIdOnPage} with MID: ${mid}`);
          const success = mod.injectCasePanelOnce(mid); // Pass the found MID (or null)

          if (success) {
            console.log(`[Awin Helper] Injection successful for case: ${caseIdOnPage}`);
            currentInjectedCaseId = caseIdOnPage; // Update state *only on successful injection*
            panelMid = mid;
          } else {
            console.log(`[Awin Helper] Injection attempt failed for case: ${caseIdOnPage}. Panel anchor might not be ready yet. Will retry on next relevant mutation.`);
            currentInjectedCaseId = null; // Ensure we retry injection next time if it failed
          }
        }
        // 1c. Right case, but Lightning re-rendered the view without our panel: put it back
        else if (!mod.hasCasePanel()) {
          mod.removeCasePanel(); // a stale copy may sit in a hidden view
          if (!mod.injectCasePanelOnce(panelMid)) currentInjectedCaseId = null; // retried on the next mutation
        }
      }
      //Scenario 2: We are NOT on a Case Page
      else {
        lastMidCaseId = null;
        clearMidRetry();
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
       if (!isAlive()) return shutDown(); // reloaded mid-run; leave the panel as it is
       console.error('[Awin Helper] Error during handleStateChange:', error);
       // Cautious reset? Maybe try removing panel just in case.
       try { await mod?.removeCasePanel(); } catch (_) {}
       currentInjectedCaseId = null;
    } finally {
        finishRun(); // Allow next handling run
    }
  }

  // --- Observer Setup ---
  function startObserver() {
    if (!isAlive()) return; // reloaded before the first run
    if (observer) {
        console.log('[Awin Helper] Disconnecting previous MutationObserver.');
        observer.disconnect();
    }

    const targetNode = document.querySelector(OBSERVER_TARGET_SELECTOR);
    if (!targetNode) {
        console.log(`[Awin Helper] Observer target ('${OBSERVER_TARGET_SELECTOR}') not found. Using document.body. This might be inefficient.`);
        // Fallback to body, but ideally the target selector should work
        // Consider retrying finding the target node after a delay if needed.
    }
    const nodeToObserve = targetNode || document.body;

    observer = new MutationObserver((mutationsList, obs) => {
      // Debounce the handler: Wait for mutations to "settle" before acting.
      queueHandle();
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