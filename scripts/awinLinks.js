// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/awinLinks.js — one set of Awin URL builders for every surface (attach to self)
// Loaded by Glance, Dock, the service worker and the Salesforce content script (injected.js reads it).
// `seg` is the market URL segment (awhMarketSegment); links without one ignore the setting.

self.AWH_LINKS = Object.freeze({
  // Advertiser UI
  advertiserUI:     (mid)             => `https://ui.awin.com/dashboard/awin/advertiser/${mid}`,
  trackingSettings: (mid, seg = "us") => `https://ui.awin.com/tracking-settings/${seg}/awin/advertiser/${mid}/main-settings`,
  testDiagnosis:    (mid, seg = "us") => `https://ui.awin.com/advertiser-integration-tool/trackingwizard/${seg}/awin/merchant/${mid}`,
  inviteUser:       (mid)             => `https://ui.awin.com/awin/merchant/${mid}/settings/invite-user`,
  commissionGroups: (mid, seg = "us") => `https://ui.awin.com/commission-manager/${seg}/awin/merchant/${mid}/commission-groups`,
  mtPlugins:        (mid, seg = "us") => `https://ui.awin.com/advertiser-mastertag/${seg}/awin/${mid}/plugins`,
  mtTagSettings:    (mid, seg = "us") => `https://ui.awin.com/advertiser-mastertag/${seg}/awin/${mid}/trackingtagsettings`,
  validatePending:  (mid)             => `https://ui.awin.com/awin/merchant/${mid}/validate-pending/network/awin`,

  // Provider pages
  providerArea:     (mid)             => `https://ui.awin.com/provider/merchant-settings/${mid}/index/network/awin`,
  accountDetails:   (mid)             => `https://ui.awin.com/provider/merchant-settings/${mid}/account-details/network/awin`,
  mobileTracking:   (mid)             => `https://ui.awin.com/provider/merchant-settings/${mid}/mobile-tracking/network/awin`,
  feeManager:       (mid)             => `https://ui.awin.com/provider/finance/fee-manager/en/${mid}`,
  migratedSettings: (mid)             => `https://ui.awin.com/provider/migrated-advertiser-settings/${mid}`,
  preJoin:          (mid)             => `https://ui.awin.com/provider/pre-join-publishers?advertiserId=${mid}`,
  testTransactions: ()                => "https://ui.awin.com/provider/test-transactions",

  // Test click (clickref tells the tools apart in reporting)
  testClick:        (mid, clickref)   => `https://www.awin1.com/awclick.php?mid=${mid}&id=45628&clickref=${clickref}`,
  testURLTool:      (mid)             => `http://awin1.com/awclick.php?mid=${mid}&id=45628&clickref=TESTURLGen`
});
