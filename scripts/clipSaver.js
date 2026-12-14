// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// Capturing text boxes
const MIDBox = document.getElementById("clipMID");
const CRBox = document.getElementById("clipCR");
const NFBox = document.getElementById("clipNF");

// Clear button
const clearBtn = document.getElementById("clearClipBtn");

const CLIP_KEYS = ["awh_MIDSave", "awh_CRSave", "awh_NFSave"];

function clTool(tool){ if (typeof awhTrack === "function") awhTrack("tool_used", { tool, surface: "sidepanel" }); }

// recallAndSet Function for use with Chrome Storage API
function recallAndSet(box, key) {
  chrome.storage.local.get(key, function(data) {
    if (data[key]) {
      box.value = data[key];
    }
  });

  box.addEventListener("input", function () {
    clearBtn.textContent = "Saving...";
    // awh_clip_saved_at drives Settings -> Clipboard -> Auto-clear
    chrome.storage.local.set({ [key]: box.value, awh_clip_saved_at: Date.now() }, function() {
      setTimeout(function() {
        clearBtn.textContent = "Clear";
      }, 500); // 1/2 second delay for better visibility
    });
    // fires per keystroke: count it once per Dock open
    if (typeof awhTrackOnce === "function") awhTrackOnce("clip", "tool_used", { tool: "clipboard_save", surface: "sidepanel" });
  });
}

// Auto-clear: wipe saved values older than the chosen duration before recalling them
async function clearExpiredClip() {
  try {
    if (typeof awhGetSettings !== "function" || typeof awhClipExpired !== "function") return;
    const settings = await awhGetSettings();
    const { awh_clip_saved_at: savedAt } = await chrome.storage.local.get("awh_clip_saved_at");
    if (!awhClipExpired(settings.awh_clip_autoclear, savedAt)) return;
    await chrome.storage.local.set({ awh_MIDSave: "", awh_CRSave: "", awh_NFSave: "" });
    await chrome.storage.local.remove("awh_clip_saved_at");
  } catch {
    // storage unavailable; keep the saved values
  }
}

async function initClipSaver() {
  if (!MIDBox || !CRBox || !NFBox || !clearBtn) return;

  await clearExpiredClip();

  // Calling rAS function with desired values
  recallAndSet(MIDBox, CLIP_KEYS[0]);
  recallAndSet(CRBox, CLIP_KEYS[1]);
  recallAndSet(NFBox, CLIP_KEYS[2]);

  clearBtn.addEventListener("click", function () {
    MIDBox.value = "";
    CRBox.value = "";
    NFBox.value = "";

    chrome.storage.local.set({
      awh_MIDSave: "",
      awh_CRSave: "",
      awh_NFSave: ""
    });
    chrome.storage.local.remove("awh_clip_saved_at");
    clTool("clipboard_clear");
  });
}

initClipSaver();
