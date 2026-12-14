// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// --- Linking to docs from detection Chips ---
// Chips are rendered dynamically by popup.js / sidepanel.js (id = `${configKey}Chip`),
// so a single delegated listener on the container handles every chip.
// Every detection should map to a published Awin integration guide.
const AWIN_DOCS = "https://help.awin.com/developers/docs/";

const CHIP_DOCS = {
  awcChip:         AWIN_DOCS + "advertiser-mastertag",
  gtmChip:         AWIN_DOCS + "gtm-client-side",
  gtSSChip:        AWIN_DOCS + "gtm-s2s",
  launchChip:      AWIN_DOCS + "adobe",
  tealiumChip:     AWIN_DOCS + "tag-management-systems-2", // no dedicated Tealium article; TMS index lists it
  shopifyChip:     AWIN_DOCS + "shopify",
  wooCommChip:     AWIN_DOCS + "wordpress-woocommerce",
  magentoChip:     AWIN_DOCS + "magento",
  prestaShopChip:  AWIN_DOCS + "prestashop",
  shopwareChip:    AWIN_DOCS + "shopware-6",
  openCartChip:    AWIN_DOCS + "opencart",
  shoplazzaChip:   AWIN_DOCS + "shoplazza",
  bigCommerceChip: AWIN_DOCS + "bigcommerce",
  lightspeedChip:  AWIN_DOCS + "lightspeed",
  squarespaceChip: AWIN_DOCS + "squarespace",
  wixChip:         AWIN_DOCS + "wix"
};

// Variant-specific overrides, keyed by chip id then data-awh-variant
const CHIP_DOCS_VARIANT = {
  shopwareChip: { "Shopware 5": AWIN_DOCS + "shopware" }
};

const techContainer = document.getElementById("techContainer");

techContainer?.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;

  const url = CHIP_DOCS_VARIANT[chip.id]?.[chip.dataset.awhVariant] || CHIP_DOCS[chip.id];
  if (!url) return;
  chrome.tabs.create({ url, active: false });

  // Usage stats: the chip's TECH_CONFIG key only, never the URL
  if (typeof awhTrack === "function") {
    awhTrack("tool_used", {
      tool:    "chip_link",
      surface: document.documentElement.dataset.awhSurface || "popup",
      value:   chip.id.replace(/Chip$/, "")
    });
  }
});
