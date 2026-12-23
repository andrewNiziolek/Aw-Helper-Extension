// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/tabLists.js — New Implementation / Internal Review tab lists (window + service worker)
// Same links, same order as 3.0. URLs come from scripts/awinLinks.js, which must load first; each is
// called as url(mid, seg). IDs are stored in awh_tabs_disabled_impl / _ir.

self.AWH_TAB_LISTS = Object.freeze({
  impl: [
    { id: "main_settings",     label: "Tracking settings",            url: self.AWH_LINKS.trackingSettings },
    { id: "invite_user",       label: "Invite user",                  url: self.AWH_LINKS.inviteUser },
    { id: "commission_groups", label: "Commission groups",            url: self.AWH_LINKS.commissionGroups },
    { id: "mt_plugins",        label: "MasterTag plugins",            url: self.AWH_LINKS.mtPlugins },
    { id: "mt_tag_settings",   label: "MasterTag tag settings",       url: self.AWH_LINKS.mtTagSettings },
    { id: "account_details",   label: "Account details",              url: self.AWH_LINKS.accountDetails },
    { id: "fee_manager",       label: "Fee manager",                  url: self.AWH_LINKS.feeManager },
    { id: "mobile_tracking",   label: "Mobile tracking",              url: self.AWH_LINKS.mobileTracking },
    { id: "migrated_settings", label: "Migrated advertiser settings", url: self.AWH_LINKS.migratedSettings },
    { id: "pre_join",          label: "Pre-join publishers",          url: self.AWH_LINKS.preJoin }
  ],
  ir: [
    { id: "main_settings",     label: "Tracking settings",            url: self.AWH_LINKS.trackingSettings },
    { id: "commission_groups", label: "Commission groups",            url: self.AWH_LINKS.commissionGroups },
    { id: "mt_plugins",        label: "MasterTag plugins",            url: self.AWH_LINKS.mtPlugins },
    { id: "validate_pending",  label: "Validate pending",             url: self.AWH_LINKS.validatePending },
    { id: "tracking_wizard",   label: "Tracking wizard",              url: self.AWH_LINKS.testDiagnosis },
    { id: "test_transactions", label: "Test transactions",            url: self.AWH_LINKS.testTransactions },
    { id: "account_details",   label: "Account details",              url: self.AWH_LINKS.accountDetails },
    { id: "mobile_tracking",   label: "Mobile tracking",              url: self.AWH_LINKS.mobileTracking },
    { id: "fee_manager",       label: "Fee manager",                  url: self.AWH_LINKS.feeManager },
    { id: "pre_join",          label: "Pre-join publishers",          url: self.AWH_LINKS.preJoin },
    { id: "migrated_settings", label: "Migrated advertiser settings", url: self.AWH_LINKS.migratedSettings }
  ]
});
