// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/tabLists.js — New Implementation / Internal Review tab lists (window + service worker)
// Same links, same order as 3.0. `seg` is the market URL segment (awhMarketSegment); it only
// replaces the segment where the 3.0 URL had /us/. IDs are stored in awh_tabs_disabled_impl / _ir.

self.AWH_TAB_LISTS = Object.freeze({
  impl: [
    { id: "main_settings",     label: "Tracking settings",            url: (mid, seg) => `https://ui.awin.com/tracking-settings/${seg}/awin/advertiser/${mid}/main-settings` },
    { id: "invite_user",       label: "Invite user",                  url: (mid)      => `https://ui.awin.com/awin/merchant/${mid}/settings/invite-user` },
    { id: "commission_groups", label: "Commission groups",            url: (mid, seg) => `https://ui.awin.com/commission-manager/${seg}/awin/merchant/${mid}/commission-groups` },
    { id: "mt_plugins",        label: "MasterTag plugins",            url: (mid, seg) => `https://ui.awin.com/advertiser-mastertag/${seg}/awin/${mid}/plugins` },
    { id: "mt_tag_settings",   label: "MasterTag tag settings",       url: (mid, seg) => `https://ui.awin.com/advertiser-mastertag/${seg}/awin/${mid}/trackingtagsettings` },
    { id: "account_details",   label: "Account details",              url: (mid)      => `https://ui.awin.com/provider/merchant-settings/${mid}/account-details/network/awin` },
    { id: "fee_manager",       label: "Fee manager",                  url: (mid)      => `https://ui.awin.com/provider/finance/fee-manager/en/${mid}` },
    { id: "mobile_tracking",   label: "Mobile tracking",              url: (mid)      => `https://ui.awin.com/provider/merchant-settings/${mid}/mobile-tracking/network/awin` },
    { id: "migrated_settings", label: "Migrated advertiser settings", url: (mid)      => `https://ui.awin.com/provider/migrated-advertiser-settings/${mid}` },
    { id: "pre_join",          label: "Pre-join publishers",          url: (mid)      => `https://ui.awin.com/provider/pre-join-publishers?advertiserId=${mid}` }
  ],
  ir: [
    { id: "main_settings",     label: "Tracking settings",            url: (mid, seg) => `https://ui.awin.com/tracking-settings/${seg}/awin/advertiser/${mid}/main-settings` },
    { id: "commission_groups", label: "Commission groups",            url: (mid, seg) => `https://ui.awin.com/commission-manager/${seg}/awin/merchant/${mid}/commission-groups` },
    { id: "mt_plugins",        label: "MasterTag plugins",            url: (mid, seg) => `https://ui.awin.com/advertiser-mastertag/${seg}/awin/${mid}/plugins` },
    { id: "validate_pending",  label: "Validate pending",             url: (mid)      => `https://ui.awin.com/awin/merchant/${mid}/validate-pending/network/awin` },
    { id: "tracking_wizard",   label: "Tracking wizard",              url: (mid, seg) => `https://ui.awin.com/advertiser-integration-tool/trackingwizard/${seg}/awin/merchant/${mid}` },
    { id: "test_transactions", label: "Test transactions",            url: ()         => "https://ui.awin.com/provider/test-transactions" },
    { id: "account_details",   label: "Account details",              url: (mid)      => `https://ui.awin.com/provider/merchant-settings/${mid}/account-details/network/awin` },
    { id: "mobile_tracking",   label: "Mobile tracking",              url: (mid)      => `https://ui.awin.com/provider/merchant-settings/${mid}/mobile-tracking/network/awin` },
    { id: "fee_manager",       label: "Fee manager",                  url: (mid)      => `https://ui.awin.com/provider/finance/fee-manager/en/${mid}` },
    { id: "pre_join",          label: "Pre-join publishers",          url: (mid)      => `https://ui.awin.com/provider/pre-join-publishers?advertiserId=${mid}` },
    { id: "migrated_settings", label: "Migrated advertiser settings", url: (mid)      => `https://ui.awin.com/provider/migrated-advertiser-settings/${mid}` }
  ]
});
