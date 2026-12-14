// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// === Generic Controllers & Helpers ===

//Open Side Panel
const spButton = document.getElementById("spButton");

spButton?.addEventListener("click", async () => {
  // 1. Get the current window
  const currentWindow = await chrome.windows.getCurrent();
  
  // 2. Pass the windowId to the open command
  await chrome.sidePanel.open({ windowId: currentWindow.id });
  
  // Optional: Close the popup so the user can focus on the side panel
  window.close(); 
});

// Collapsible Sections
var coll = document.getElementsByClassName("collapsible");
var i;

for (i = 0; i < coll.length; i++) {
  coll[i].addEventListener("click", function () {
    // Close others
    for (var j = 0; j < coll.length; j++) {
      if (coll[j] !== this && coll[j].classList.contains("active")) {
        coll[j].classList.remove("active");
        coll[j].nextElementSibling.style.maxHeight = null;
        const otherIcon = coll[j].querySelector(".collapsible-icon");
        if (otherIcon) otherIcon.textContent = "+";
      }
    }
  
    // Toggle this
    this.classList.toggle("active");
    const content = this.nextElementSibling;
    if (content.style.maxHeight) {
      content.style.maxHeight = null;
    } else {
      content.style.maxHeight = content.scrollHeight + "px";
    }
  
    // Update this icon
    const icon = this.querySelector(".collapsible-icon");
    if (icon) icon.textContent = this.classList.contains("active") ? "−" : "+";
  });
  
}

// Action on Enter Press
function enterControl(openCol, btnPoint, kbKey) {
    if (kbKey.key == "Enter") {
        const isOpen =
        openCol.classList.contains("active") ||
        openCol.classList.contains("open");

        if (isOpen) {
            kbKey.preventDefault();
            btnPoint.click();
        }
    }
};

// === Core Actions ===
function thTool(tool){ if (typeof awhTrack === "function") awhTrack("tool_used", { tool, surface: "sidepanel" }); }

function sendImplMID(MIDValue) {
    chrome.runtime.sendMessage({action: "createNITabs", mid: MIDValue });
    thTool("new_impl_tabs");
    console.log("NewImpl Message Sent");
}

function sendIRMID(MIDValue) {
    chrome.runtime.sendMessage({ action: "createIRTabs", mid: MIDValue });
    thTool("internal_review_tabs");
}

// === Pop-up Triggers===

//New Implementation Tool
const implMIDBox = document.getElementById("implMIDBox");
const implBtn = document.getElementById("newImplBtn");
const implCollapse = document.getElementById("newImplView");

implBtn?.addEventListener("click", () => {
    const saniImplMID = implMIDBox.value.replace(/\D/g, "");
    if (saniImplMID) sendImplMID(saniImplMID);
});

implMIDBox?.addEventListener("keydown", (e) => {
    enterControl(implCollapse, implBtn, e);
});

// Internal Review Tool
const irMIDBox = document.getElementById("inRevMIDBox");
const irBtn = document.getElementById("intRevBtn");
const irCollapse = document.getElementById("intReviewView");

irBtn?.addEventListener("click", () => {
    const saniIRMID = irMIDBox.value.replace(/\D/g, "");
    if (saniIRMID) sendIRMID(saniIRMID);
});

irMIDBox?.addEventListener("keydown", (e) => {
    enterControl(irCollapse, irBtn, e);
});

// Test URL Tool
const testURLMIDBox = document.getElementById("testURLMID");
const testURLBtn = document.getElementById("testURLBtn");
const testURLCollapse = document.getElementById("testURLView");

function createtestTabs(MID) {
    const test_URL = `http://awin1.com/awclick.php?mid=${MID}&id=45628&clickref=TESTURLGen`;

    chrome.tabs.create({ url: test_URL});
    thTool("test_url");
}

testURLBtn?.addEventListener("click", () => {
    const saniTestMID = testURLMIDBox.value.replace(/\D/g, "");
    if (saniTestMID) createtestTabs(saniTestMID);
})

testURLMIDBox?.addEventListener("keydown", (e) => {
    enterControl(testURLCollapse, testURLBtn, e);
});

// === Dynamic Page Triggers or Injections ===

//AWC Chip Injecting and Binding
const tryBindAwcChip = (chipEl) => {
    if (!chipEl || chipEl.__irBound) return;
    
    chipEl.__irBound = true;
    chipEl.classList.add("tooltip");
    chipEl.setAttribute("data-tooltip", "Click for IR.");
    
    chipEl.addEventListener("click", () => {
        const saniChipMID = chipEl.textContent.replace(/\D/g, "");
        // Calls the Core Action from Section 2
        if (saniChipMID) sendIRMID(saniChipMID);
    });
};

const immediateChip = document.getElementById("awcChip");
if (immediateChip) tryBindAwcChip(immediateChip);

const chipObserver = new MutationObserver(() => {
    const el = document.getElementById("awcChip");
    if (el && el.textContent && el.textContent.trim() !== "Detected") {
        tryBindAwcChip(el);
    }
});
chipObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });