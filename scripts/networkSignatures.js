// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/networkSignatures.js — other affiliate networks' advertiser-side tag hosts
// Loaded before techDetectCS.js in the same manifest entry (content-script world).
// Matched against the hostname of scripts and requests on the page, never the path or query string.
//   hosts -> exact hostname, or any subdomain of it
//   info  -> Awin-owned: listed for information, not as a competing network
// Only hosts used by advertiser tags belong here. Leave out publisher link and banner hosts
// (e.g. imp*.tradedoubler.com), or every site carrying affiliate links would match.
// Sources: impact.com UTT, Webgains and Tradedoubler docs; host ownership from DuckDuckGo Tracker Radar.

(() => {
  if (globalThis.AWH_NETWORK_SIGNATURES) return; // already loaded in this frame

  globalThis.AWH_NETWORK_SIGNATURES = Object.freeze([
    { id: "cj",           name: "CJ",           hosts: ["mczbf.com", "emjcd.com"] },
    { id: "rakuten",      name: "Rakuten",      hosts: ["tag.rmp.rakuten.com", "rmtag.com", "tags.rd.linksynergy.com", "ut.rd.linksynergy.com"] },
    { id: "impact",       name: "impact.com",   hosts: ["utt.impactcdn.com", "impactradius-event.com"] },
    { id: "partnerize",   name: "Partnerize",   hosts: ["prf.hn", "container.pepperjam.com"] },
    { id: "tradedoubler", name: "Tradedoubler", hosts: ["swrap.tradedoubler.com", "wrap.tradedoubler.com", "tbs.tradedoubler.com", "tbl.tradedoubler.com"] },
    { id: "tradetracker", name: "TradeTracker", hosts: ["tm.tradetracker.net"] },
    { id: "webgains",     name: "Webgains",     hosts: ["analytics.webgains.io"] },
    { id: "shareasale",   name: "ShareASale",   hosts: ["shareasale.com", "shareasale-analytics.com"], info: true }
  ]);
})();
