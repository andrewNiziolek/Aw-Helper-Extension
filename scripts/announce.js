// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

const ANN_ENDPOINT = "https://www.andrewniziolek.com/aw-announce.json";
const EXT_VERSION  = chrome.runtime.getManifest().version;

const ICON_MAP  = { info:"#ann-info", warning:"#ann-warn", critical:"#ann-crit" };
const CHIP_TEXT = { info:"Info",      warning:"Attention",  critical:"Important" };

initAnnouncement();

async function initAnnouncement(testItems = null) {
  const mount = document.getElementById("announceMount");
  const more  = document.getElementById("announceMore");
  if (!mount || !more) return;

  const { awh_dismissedAnnIds: dismissedAnnIds = [] } = await chrome.storage.local.get("awh_dismissedAnnIds");

  let items = [];
  
  // 2. BYPASS fetch if we are passing in test items
  if (testItems) {
    items = testItems;
  } else {
    try {
      const res = await fetch(ANN_ENDPOINT, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        items = Array.isArray(data?.items) ? data.items : [];
      }
    } catch {
      // offline? keep hidden
    }
  }

  const now = Date.now();
  const ctx = await annTargetContext();
  const valid = items.filter(it => {
    if (!it?.active) return false;
    if (!it?.id) return false;
    if (dismissedAnnIds.includes(it.id)) return false;
    if (it.min_version && semverLt(EXT_VERSION, it.min_version)) return false;
    if (it.expires_at && Date.parse(it.expires_at) < now) return false;
    if (!annTargetMatch(it, ctx)) return false;
    return true;
  });
  if (!valid.length) {
    if (testItems) console.log("Test announcement filtered out. Targeting context:", ctx);
    return;
  }

  // Highest severity, then newest
  const rank = { critical:3, warning:2, info:1 };
  valid.sort((a,b)=> (rank[b.class]||0)-(rank[a.class]||0) || Date.parse(b.ts||0)-Date.parse(a.ts||0));
  const it = valid[0];

  // Usage stats: id only; testAnnouncement() items (debug-*) are skipped
  const isTrackable = typeof it.id === "string" && !it.id.startsWith("debug-");
  if (isTrackable && typeof awhTrackOnce === "function") {
    awhTrackOnce("ann_" + it.id, "announcement_view", { ann_id: it.id });
  }

  const type = (it.class === "critical" || it.class === "warning") ? it.class : "info";
  const chipText = CHIP_TEXT[type] || CHIP_TEXT.info;
  const iconHref = ICON_MAP[type] || ICON_MAP.info;

  // Map severity to chip color classes
  const chipColorClass =
    type === "critical" ? "chipDifficult" :
    type === "warning"  ? "chipModerate"  :
                          "chipEasy";     // info

  // Toggle type classes on the container
  mount.classList.remove("is-info","is-warning","is-critical");
  mount.classList.add("is-visible", `is-${type}`);

  // Update the announcement title text
  const textEl = mount.querySelector("#announceText") || mount.querySelector(".announceReadout");
  if (textEl) {
    textEl.textContent = it.title || "Announcement";
  }

  let chipEl = document.getElementById("announceChip");
  if (!chipEl) {
    chipEl = document.createElement("span");
    chipEl.id = "announceChip";
    chipEl.className = "chip announceChip";
    mount.appendChild(chipEl);
  }

  chipEl.classList.remove("chipEasy","chipModerate","chipDifficult");
  chipEl.classList.add(chipColorClass);
  chipEl.setAttribute("aria-label", chipText);

  chipEl.innerHTML = `
    <svg class="chipIcon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <use href="${iconHref}"></use>
    </svg>
  `;

  // Expandable "More" panel
  more.innerHTML = `
    <div class="announceMore__inner">
      <div class="announceMore__body">${escapeHtml(it.body || "")}</div>
      <div class="announceMore__actions">
        ${it.url ? `<a class="annLink" href="${escapeAttr(it.url)}" target="_blank" rel="noopener">Learn more</a>` : ""}
        <button class="annDismiss" type="button">Dismiss</button>
      </div>
    </div>
  `;

  // Prevent duplicate event listeners during consecutive tests
  if (mount.dataset.abortId) {
    window[`abort_ann_${mount.dataset.abortId}`]?.abort();
  }
  const abortId = Date.now();
  mount.dataset.abortId = abortId;
  const controller = new AbortController();
  window[`abort_ann_${abortId}`] = controller;
  const { signal } = controller;

  // Toggle behavior
  let open = false;
  const toggle = () => {
    open = !open;
    more.classList.toggle("is-open", open);
    mount.setAttribute("aria-expanded", String(open));
  };

  mount.addEventListener("click", toggle, { signal });
  mount.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); }
  }, { signal });
  
  mount.setAttribute("role","button");
  mount.setAttribute("tabindex","0");
  mount.setAttribute("aria-expanded","false");

  // Dismiss handling
  more.querySelector(".annDismiss")?.addEventListener("click", async (e) => {
    e.stopPropagation();
    const { awh_dismissedAnnIds: dismissedAnnIds = [] } = await chrome.storage.local.get("awh_dismissedAnnIds");
    const next = Array.from(new Set([...(dismissedAnnIds||[]), it.id]));
    await chrome.storage.local.set({ awh_dismissedAnnIds: next });
    if (isTrackable && typeof awhTrack === "function") awhTrack("announcement_dismiss", { ann_id: it.id });

    more.classList.remove("is-open");
    mount.classList.remove("is-visible", "is-info", "is-warning", "is-critical");
    mount.removeAttribute("aria-expanded");
    if (textEl) textEl.textContent = "";
    if (chipEl)  chipEl.innerHTML = "";
  }, { signal });
}

// --- Targeting (PLAN.md R7): markets, browsers, max_version, cohort_lt ---
// Read once per open; a missing module leaves its value null, which hides items that target it
async function annTargetContext() {
  const ctx = { market: null, browser: null, cohort: null };
  try {
    if (typeof awhGetSettings === "function") ctx.market = (await awhGetSettings()).awh_market ?? null;
  } catch {
    // settings unavailable; market-targeted items stay hidden
  }
  try {
    if (typeof awhGetBrowser === "function") ctx.browser = awhGetBrowser();
  } catch {
    // browser unknown; browser-targeted items stay hidden
  }
  try {
    if (typeof awhGetCohort === "function") ctx.cohort = await awhGetCohort();
  } catch {
    // cohort unknown; cohort-targeted items stay hidden
  }
  return ctx;
}

// Every field the item sets must match; a malformed field hides the item. Items without them pass.
function annTargetMatch(it, ctx) {
  if (it.markets !== undefined) {
    if (!Array.isArray(it.markets) || ctx.market === null || !it.markets.includes(ctx.market)) return false;
  }
  if (it.browsers !== undefined) {
    if (!Array.isArray(it.browsers) || ctx.browser === null || !it.browsers.includes(ctx.browser)) return false;
  }
  if (it.max_version !== undefined) {
    if (typeof it.max_version !== "string" || !it.max_version || semverLt(it.max_version, EXT_VERSION)) return false;
  }
  if (it.cohort_lt !== undefined) {
    if (!Number.isFinite(it.cohort_lt) || !Number.isInteger(ctx.cohort) || ctx.cohort >= it.cohort_lt) return false;
  }
  return true;
}

function escapeHtml(s=""){ return String(s).replace(/[&<>"']/g, c=>({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }
function escapeAttr(s=""){ return String(s).replace(/"/g,"&quot;"); }
function semverLt(a,b){
  const pa=(a||"").split(".").map(n=>parseInt(n||"0",10));
  const pb=(b||"").split(".").map(n=>parseInt(n||"0",10));
  for (let i=0;i<3;i++){ if((pa[i]||0)!==(pb[i]||0)) return (pa[i]||0)<(pb[i]||0); }
  return false;
}

// --- DEVELOPMENT TESTING TOOL
window.testAnnouncement = function(customData = {}) {
  const mockItem = {
    id: "debug-" + Date.now(),
    active: true,
    class: customData.class || "critical", // Try "info", "warning", or "critical"
    title: customData.title || "Offline Test Announcement",
    body: customData.body || "This is a forced announcement for local testing without modifying the JSON.",
    url: customData.url || "https://example.com",
    ...customData
  };
  
  console.log("Triggering test announcement:", mockItem);
  initAnnouncement([mockItem]);
};

/* Use of test announcement:
Console > testAnnouncement(), testAnnouncement({ class: "warning", title: "Testing warning styles!" }), testAnnouncement({ url: null, body: "Look ma, no button." })
Targeting (goes through the same filter): testAnnouncement({ markets: ["unset"] }), testAnnouncement({ browsers: ["edge"] }),
testAnnouncement({ max_version: "3.0" }) (hidden on 3.1), testAnnouncement({ cohort_lt: 50 }) */