// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/markets.js — shared by extension pages and the service worker (attach to self)
self.AWH_MARKETS = [
  { code: "us", label: "United States", urlSegment: "us" }
  // Andrew adds more. Do not guess segments.
];

self.awhMarketSegment = (code) =>
  (self.AWH_MARKETS.find(m => m.code === code) || self.AWH_MARKETS[0]).urlSegment;
