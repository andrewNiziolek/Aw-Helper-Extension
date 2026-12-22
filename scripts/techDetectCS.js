// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

(() => {
  console.log("🛠️ [Awin Helper] Tech Detection Script Injected");

  // CONFIG (scripts/trackingDetect.js, loaded first in the same isolated world)
  const CFG = globalThis.AWH_DETECT_CONFIG || {};

  // UTILITIES
  const safeURL = (src) => {
    try { return src ? new URL(src, location.href) : null; } catch { return null; }
  };

  function safeDecode(s=""){ try { return decodeURIComponent(s); } catch { return s; } }

  // document.cookie -> Map(name -> raw value); first-party, non-HttpOnly cookies only
  function readCookies() {
    const jar = new Map();
    try {
      for (const part of document.cookie.split(";")) {
        const i = part.indexOf("=");
        if (i < 1) continue;
        const name = part.slice(0, i).trim();
        if (name && !jar.has(name)) jar.set(name, part.slice(i + 1).trim());
      }
    } catch {
      // cookies blocked (sandboxed frame)
    }
    return jar;
  }

  function findCookie(jar, spec) {
    if (spec?.name) return jar.has(spec.name) ? { name: spec.name, value: jar.get(spec.name) } : null;
    if (spec?.prefix) {
      for (const [name, value] of jar) if (name.startsWith(spec.prefix)) return { name, value };
    }
    return null;
  }

  function queryFirst(selectors) {
    for (const sel of selectors || []) {
      try {
        const el = document.querySelector(sel);
        if (el) return el;
      } catch {
        // bad selector: skip
      }
    }
    return null;
  }

  // position:fixed banners have no offsetParent, so check rendered boxes + visibility instead
  function isShown(el) {
    if (!el) return false;
    try {
      if (typeof el.checkVisibility === "function") return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    } catch { return false; }
  }

  // --- Shopify .myshopify.com domain extraction ---
  const MYSHOPIFY_RX   = /([a-z0-9][a-z0-9-]*\.myshopify\.com)/i;
  const SHOP_INLINE_RX = /(?:Shopify\.shop\s*=\s*|["']?(?:shop|myshopify_domain|permanent_domain)["']?\s*:\s*)["']([a-z0-9][a-z0-9-]*\.myshopify\.com)["']/i;
  const SHOPIFY_SIG_RX = /myshopify\.com|cdn\.shopify\.com|\/cdn\/shop\//i;

  function extractMyShopify(s=""){ const m = String(s).match(MYSHOPIFY_RX); return m ? m[1].toLowerCase() : ""; }

  let metaJsonDomain = null; // null = not tried yet; "" = tried, nothing found

  // Synchronous DOM/perf sweep, cheapest sources first
  function sweepShopifyDomain() {
    // 1. Host is itself the myshopify domain
    const host = extractMyShopify(location.hostname);
    if (host) return host;

    // 2. Inline script text (Shopify.shop = "...", "shop":"...", myshopify_domain)
    for (const s of document.scripts) {
      if (s.src) continue;
      const m = (s.textContent || "").match(SHOP_INLINE_RX);
      if (m) return m[1].toLowerCase();
    }

    // 3. Script src attributes
    for (const s of document.scripts) {
      const d = extractMyShopify(s.src);
      if (d) return d;
    }

    // 4. Link / meta tags
    try {
      for (const el of document.querySelectorAll('link[href*="myshopify.com"], meta[content*="myshopify.com"]')) {
        const d = extractMyShopify(el.getAttribute("href") || el.getAttribute("content") || "");
        if (d) return d;
      }
    } catch {
      // selector unsupported? skip
    }

    // 5. Resource timing entries (headless Storefront API calls, late assets)
    try {
      for (const e of performance.getEntriesByType("resource")) {
        const d = extractMyShopify(e?.name);
        if (d) return d;
      }
    } catch {
      // perf API unavailable
    }

    return "";
  }

  // 6. Same-origin /meta.json fallback (Liquid storefronts), at most once per page
  async function fetchMetaJsonDomain() {
    if (metaJsonDomain !== null) return metaJsonDomain;
    metaJsonDomain = "";
    try {
      const res = await fetch("/meta.json", { cache: "force-cache", credentials: "omit" });
      if (res.ok) {
        const data = await res.json();
        metaJsonDomain = extractMyShopify(data?.myshopify_domain || "");
      }
    } catch {
      // not a liquid storefront
    }
    return metaJsonDomain;
  }

  async function findShopifyDomain(env, tries = 3, delay = 250) {
    for (let i = 0; i < tries; i++) {
      const d = sweepShopifyDomain();
      if (d) return d;
      if (!env?.shopifySrc) break; // no Shopify signal: don't wait around
      if (i < tries - 1) await new Promise((r) => setTimeout(r, delay));
    }
    return env?.shopifySrc ? await fetchMetaJsonDomain() : "";
  }

  // SINGLE-PASS SCANNER
  function scanPageEnvironment() {
    const data = {
      scriptUrls: [], gtmId: "", sgtmHost: false, dwinUrls: [],
      tealium: "", shopifySrc: /(?:^|\.)myshopify\.com$/i.test(location.hostname),
      shopifyDomain: extractMyShopify(location.hostname),
      woo: false, adobe: false
    };

    try {
      if (typeof window.utag === "object") data.tealium = "Tealium IQ";
    } catch (e) {}

    const dwinRegex = /([^/]+)\.js(?:\?.*)?$/;

    for (const s of document.scripts) {
      const src = s.src;
      if (!src) continue;

      data.scriptUrls.push(src);

      if (SHOPIFY_SIG_RX.test(src)) {
        data.shopifySrc = true;
        if (!data.shopifyDomain) data.shopifyDomain = extractMyShopify(src);
      }
      if (!data.woo && src.includes("woocommerce")) data.woo = true;
      if (!data.adobe && src.includes("adobedtm")) data.adobe = true;
      if (!data.tealium && (src.includes("tiqcdn.com") || src.includes("tealiumiq.com"))) data.tealium = "Tealium IQ";
      
      if (src.includes("dwin1.com")) {
        const m = src.match(dwinRegex);
        if (m && m[1]) data.dwinUrls.push(m[1]);
      }

      const u = safeURL(src);
      if (!u) continue;

      const id = u.searchParams.get("id");

      if (!data.gtmId && (u.pathname.includes("gtm.js") || u.pathname.includes("gtag/js"))) {
        data.gtmId = id || "GTM Found";
      }

      if (!data.sgtmHost && (id?.startsWith("GTM-") || id?.startsWith("G-") || u.pathname.includes("gtm.js") || u.pathname.includes("gtag/js"))) {
        const isStandardGoogle = u.hostname.includes("googletagmanager.com") || u.hostname.includes("google-analytics.com");
        if (!isStandardGoogle) data.sgtmHost = u.hostname;
      }
    }

    try {
      for (const e of performance.getEntriesByType("resource")) {
        if (typeof e?.name === "string") data.scriptUrls.push(e.name);
      }
      // MasterTag loaded by script and removed again, or added between scans
      for (const u of data.scriptUrls) {
        const mid = safeURL(u)?.hostname.endsWith("dwin1.com") ? u.match(/\/(\d+)\.js(?:[?#]|$)/)?.[1] : "";
        if (mid) data.dwinUrls.push(mid);
      }
    } catch {}
    data.dwinUrls = [...new Set(data.dwinUrls)];

    return data;
  }

  // --- SHOPIFY AWIN APP ---
  // { method: "embed" | "script_tag" | "pixel_only", mid } or null
  function detectAwinApp(env) {
    const cfg = CFG.AWIN_SHOPIFY_APP;
    if (!cfg) return null;
    const midOf = (url) => (safeURL(url)?.searchParams.get("aid") || "").match(/^\d+$/)?.[0] || "";

    // 1. App Embed script (wins even when the old script tag is still there)
    const embedUrl = env.scriptUrls.find(u => cfg.embedRx.test(u));
    if (embedUrl) return { method: "embed", mid: midOf(embedUrl) };
    const scriptUrl = env.scriptUrls.find(u => cfg.scriptRx.test(u));
    if (!env.shopifySrc && !scriptUrl) return null; // the checks below only make sense on Shopify

    // 2. App Embed block comment
    try {
      const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_COMMENT);
      while (walker.nextNode()) {
        if (cfg.commentRx.test(walker.currentNode.data)) return { method: "embed", mid: scriptUrl ? midOf(scriptUrl) : "" };
      }
    } catch {
      // DOM unavailable: no comment signal
    }

    // 3. Old script tag, counted only when it really loaded
    if (scriptUrl) return { method: "script_tag", mid: midOf(scriptUrl) };

    // 4. App installed: only its web pixel config is on the page
    for (const s of document.scripts) {
      if (s.src) continue;
      const txt = s.textContent || "";
      if (!txt.includes(cfg.pixelHint)) continue;
      const mid = txt.match(cfg.pixelRx)?.[1];
      if (mid) return { method: "pixel_only", mid };
    }
    return null;
  }

  // --- OTHER AFFILIATE NETWORKS (scripts/networkSignatures.js) ---
  function detectNetworks(env) {
    const signatures = globalThis.AWH_NETWORK_SIGNATURES || [];
    const pageHosts = [...new Set(env.scriptUrls.map(u => safeURL(u)?.hostname).filter(Boolean))];
    const found = [];
    for (const net of signatures) {
      const host = pageHosts.find(h => net.hosts.some(n => h === n || h.endsWith("." + n)));
      if (host && host !== location.hostname) found.push({ name: net.name, host, ...(net.info && { info: true }) });
    }
    return found;
  }

  // --- PLATFORM DETECTOR ---
  // Isolated world can't read page globals, so inline <script> text stands in for them
  const INLINE_SLICE = 50000; // per-script cap keeps the sweep cheap on huge inline blobs
  const JS_TYPE_RX   = /^(?:|module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i;

  function readInlineScripts() {
    const parts = [];
    try {
      for (const s of document.scripts) {
        if (s.src) continue;
        if (!JS_TYPE_RX.test((s.getAttribute("type") || "").trim())) continue; // JSON / templates hold data, not code
        const txt = s.textContent || "";
        if (txt) parts.push(txt.slice(0, INLINE_SLICE));
      }
    } catch {
      // DOM unavailable: no inline signal
    }
    return parts.join("\n");
  }

  // origin + path only, so query strings (e.g. Google's ?q=) can't trigger a match
  function stripQuery(u) {
    const p = safeURL(u);
    return p ? p.origin + p.pathname : String(u).split(/[?#]/)[0];
  }

  // Selector hit; links/forms only count when they point at this site (not search-result links)
  function queryOwn(sel) {
    try {
      for (const el of document.querySelectorAll(sel)) {
        const target = el.tagName === "A" ? el.getAttribute("href")
                     : el.tagName === "FORM" ? el.getAttribute("action")
                     : null;
        if (target === null) return true;
        if (safeURL(target)?.hostname === location.hostname) return true;
      }
    } catch {
      // bad selector: skip
    }
    return false;
  }

  // Count matching rules in a signal block; stops early once `need` is reached
  function countHits(block, ctx, need = 1) {
    if (!block) return { hits: 0, signal: "" };
    let hits = 0;
    let signal = "";
    const hit = (label) => { hits++; if (!signal) signal = label; return hits >= need; };

    for (const rx of block.urls || []) {
      if (ctx.urls.some(u => rx.test(u)) && hit("Script URL")) return { hits, signal };
    }
    for (const rx of block.query || []) {
      if (ctx.rawUrls.some(u => rx.test(u)) && hit("Script URL")) return { hits, signal };
    }
    if (block.generator && ctx.generator && block.generator.test(ctx.generator) && hit("Generator meta")) return { hits, signal };
    for (const sel of block.dom || []) {
      if (queryOwn(sel) && hit("Page element")) return { hits, signal };
    }
    if (block.inline && block.inline.test(ctx.inline()) && hit("Inline script")) return { hits, signal };
    return { hits, signal };
  }

  function detectPlatforms(env) {
    const out = [];
    let inlineText = null; // built lazily, only if a platform needs it
    const generator = (document.querySelector('meta[name="generator"]')?.getAttribute("content") || "").trim();

    for (const p of CFG.PLATFORM_SIGNALS || []) {
      const rawUrls = (p.exclude || []).length
        ? env.scriptUrls.filter(u => !p.exclude.some(rx => rx.test(u)))
        : env.scriptUrls;
      const urls = rawUrls.map(stripQuery);
      const ctx = { urls, rawUrls, generator, inline: () => (inlineText ??= readInlineScripts()) };

      // 1. Any strong signal, else 2+ weak signals
      let { hits, signal } = countHits(p.strong, ctx, 1);
      if (!hits) {
        const weak = countHits(p.weak, ctx, 2);
        if (weak.hits < 2) continue;
        signal = weak.signal;
      }

      // 2. Variant label (e.g. Shopware 6)
      const variant = (p.variants || []).find(v => countHits(v, ctx, 1).hits)?.label || "";

      // 3. Detail ID pulled from a matching URL (first non-empty capture)
      let detail = "";
      if (p.detail?.rx) {
        for (const u of rawUrls) {
          const m = u.match(p.detail.rx);
          const val = m?.slice(1).find(Boolean);
          if (val) { detail = (p.detail.prefix || "") + val; break; }
        }
      }

      out.push({
        id: p.id,
        label: variant || p.label,
        meta: { signal, ...(variant && { variant }), ...(detail && { detail }) }
      });
    }
    return out;
  }

  // --- AWIN COOKIE DETECTOR ---
  // document.cookie only: HttpOnly (server-set S2S) cookies can't be seen from here
  const AWC_MIN_TS  = 1262304000; // 2010-01-01
  const RAW_CAP     = 200;

  // Newest valid AWC in a value: { awc, mid, ts }
  function parseAwc(value, awcRx) {
    if (!awcRx) return null;
    let best = null;
    for (const m of value.matchAll(awcRx)) {
      const ts = Number(m[2]);
      const valid = ts >= AWC_MIN_TS && ts <= Date.now() / 1000 + 86400;
      if (!best || (valid && (best.ts === null || ts > best.ts))) {
        best = { awc: m[0], mid: m[1], ts: valid ? ts : null };
      }
    }
    return best;
  }

  // Cookie Store API, HTTPS only. `expires` is non-standard (Chromium), so a missing field stays unknown.
  // Map(name -> ms timestamp | "session")
  async function readCookieExpiries() {
    const out = new Map();
    try {
      if (!window.isSecureContext || typeof window.cookieStore?.getAll !== "function") return out;
      for (const c of await window.cookieStore.getAll()) {
        if (!("expires" in c) || c.expires === undefined) continue;
        if (c.expires === null) { out.set(c.name, "session"); continue; }
        const ms = Number(new Date(c.expires));
        if (Number.isFinite(ms) && ms > 0) out.set(c.name, ms);
      }
    } catch {
      // blocked by the page's permissions policy: expiry stays unknown
    }
    return out;
  }

  async function readAwinCookies() {
    const cfg = CFG.AWIN_COOKIES;
    if (!cfg?.specs) return [];
    const jar = readCookies();
    const found = [];

    for (const [name, raw] of jar) {
      const spec = cfg.specs.find(s => s.name ? s.name === name : name.startsWith(s.prefix));
      if (!spec) continue;

      const value = safeDecode(raw);
      const parsed = parseAwc(value, cfg.awcRx);
      if (spec.requireAwc && !parsed) continue; // generic name, not an AWC
      if (spec.valueRx && !spec.valueRx.test(value)) continue;

      const nameMid = spec.prefix ? (name.slice(spec.prefix.length).match(/^\d+/)?.[0] || "") : "";
      found.push({
        name,
        label: spec.label,
        kind: spec.kind,
        setBy: spec.setBy,
        ...(spec.sn && { sn: true }),
        ...(spec.needsClick && { needsClick: true }),
        nameMid,
        valueMid: parsed?.mid || "",
        ts: parsed?.ts ?? null,
        awc: parsed?.awc || "",
        raw: parsed ? "" : value.slice(0, RAW_CAP)
      });
    }

    // Generic "source" only counts next to a real Awin click cookie
    const hasClick = found.some(c => c.kind === "click");
    const kept = found.filter(c => !c.needsClick || hasClick);
    if (!kept.length) return [];
    const expiries = await readCookieExpiries();
    return kept.map(({ needsClick, ...c }) => ({ ...c, expires: expiries.get(c.name) ?? null }));
  }

  // --- CONSENT DETECTOR ---
  // Cookie parsers: return { categories: { label: true|false|null }, interacted? } or null. Never guess.
  const CONSENT_PARSERS = {
    // OptanonConsent: ...&groups=C0001:1,C0002:0&interactionCount=1...
    onetrust: (raw) => {
      const v = safeDecode(raw);
      const groups = v.match(/(?:^|&)groups=([^&]*)/)?.[1];
      if (!groups) return null;
      const labels = CFG.CONSENT_CATEGORY_LABELS?.onetrust || {};
      const categories = {};
      for (const pair of safeDecode(groups).split(",")) {
        const [id, flag] = pair.split(":");
        if (!id || (flag !== "0" && flag !== "1")) continue;
        categories[labels[id] || id] = flag === "1";
      }
      const count = Number(v.match(/(?:^|&)interactionCount=(\d+)/)?.[1] || 0);
      return Object.keys(categories).length ? { categories, interacted: count > 0 } : null;
    },

    // CookieConsent: {stamp:'..',necessary:true,preferences:false,statistics:false,marketing:false,method:'explicit',...}
    cookiebot: (raw) => {
      const v = safeDecode(raw);
      if (v === "-1") return { categories: {}, interacted: false, note: "Consent not required in this region" };
      const categories = {};
      for (const m of v.matchAll(/(necessary|preferences|statistics|marketing):(true|false)/g)) {
        categories[m[1][0].toUpperCase() + m[1].slice(1)] = m[2] === "true";
      }
      if (!Object.keys(categories).length) return null;
      return { categories, interacted: /method:'?(explicit|implied)/.test(v) };
    },

    // _tracking_consent: JSON, newer format has con.CMP = { a, m, p, s } with "1" | "0" | ""
    shopify: (raw) => {
      let data = null;
      try { data = JSON.parse(safeDecode(raw)); } catch { return null; }
      const cmp = data?.con?.CMP;
      if (!cmp || typeof cmp !== "object") return null;
      const labels = CFG.CONSENT_CATEGORY_LABELS?.shopify || {};
      const categories = {};
      let interacted = false;
      for (const [key, flag] of Object.entries(cmp)) {
        if (!(key in labels)) continue;
        categories[labels[key]] = flag === "1" ? true : flag === "0" ? false : null;
        if (flag === "1" || flag === "0") interacted = true;
      }
      return Object.keys(categories).length ? { categories, interacted } : null;
    }
  };

  // cmplz_<category> = allow | deny (multisite main sites use the cmplz_rt_ prefix)
  CONSENT_PARSERS.complianz = (raw, jar) => {
    const categories = {};
    for (const [key, label] of Object.entries(CFG.CONSENT_CATEGORY_LABELS?.complianz || {})) {
      const flag = jar.get("cmplz_" + key) ?? jar.get("cmplz_rt_" + key);
      if (flag === "allow" || flag === "deny") categories[label] = flag === "allow";
    }
    return Object.keys(categories).length ? { categories } : null; // answered or not comes from banner-status
  };

  // GCM: last gcs= value seen on a Google tag/collect request
  function readGCM(scriptUrls) {
    const gcm = CFG.CONSENT_FRAMEWORKS?.gcm;
    if (!gcm) return { present: false };
    let last = "";
    let isV2 = false;
    for (const u of scriptUrls) {
      if (!u.includes(gcm.param + "=") && !u.includes(gcm.v2Param + "=")) continue;
      const url = safeURL(u);
      const val = url?.searchParams.get(gcm.param) || "";
      if (!url || !gcm.pathRx.test(url.pathname)) continue;
      if (gcm.valueRx.test(val)) last = val;
      if (gcm.v2Rx.test(url.searchParams.get(gcm.v2Param) || "")) isV2 = true;
    }
    if (!last) return isV2 ? { present: true, v2: true } : { present: false };
    const [, ad, analytics] = last.match(gcm.valueRx);
    const STATE = { "1": "granted", "0": "denied", "-": "unset" };
    return { present: true, v2: isV2, raw: last, ad_storage: STATE[ad], analytics_storage: STATE[analytics] };
  }

  function detectConsent(scriptUrls) {
    const jar = readCookies();
    const providers = [];
    let banner = false;

    for (const p of CFG.CONSENT_PROVIDERS || []) {
      const sources = [];
      let state = null;
      let interacted = false;

      if ((p.scripts || []).length && scriptUrls.some(u => p.scripts.some(rx => rx.test(u)))) sources.push("script");

      const domEl = queryFirst(p.dom);
      if (domEl) sources.push("dom");

      for (const spec of p.cookies || []) {
        const c = findCookie(jar, spec);
        if (!c) continue;
        if (spec.match && !spec.match.test(safeDecode(c.value))) continue; // generic name, wrong format
        if (!sources.includes("cookie")) sources.push("cookie");
        if (spec.interacted) interacted = true;
        if (spec.parse && !state) {
          try { state = CONSENT_PARSERS[spec.parse]?.(c.value, jar) || null; } catch { state = null; }
        }
      }

      if (!sources.length) continue;

      const bannerShown = isShown(queryFirst(p.banner));
      if (bannerShown) banner = true;

      providers.push({
        id: p.id,
        name: p.name,
        priority: p.priority ?? 999,
        sources,
        bannerShown,
        ...(p.stateHidden && { stateHidden: true }),
        ...(p.bannerHidden && { bannerHidden: true }),
        state: state
          ? { categories: state.categories || {}, interacted: !!(state.interacted || interacted), note: state.note || "" }
          : (interacted ? { categories: {}, interacted: true, note: "" } : null)
      });
    }

    providers.sort((a, b) => a.priority - b.priority);

    // Shopify Native is only worth showing when no third-party CMP is present
    const hasThirdParty = providers.some(p => p.id !== "shopify_native");
    if (hasThirdParty) {
      const idx = providers.findIndex(p => p.id === "shopify_native");
      if (idx !== -1) providers.splice(idx, 1);
    }

    const fw = CFG.CONSENT_FRAMEWORKS || {};
    const tcfCookie = (fw.tcf?.cookies || []).some(n => jar.has(n));
    const frameworks = {
      tcf: { present: tcfCookie || !!queryFirst(fw.tcf?.dom), tcString: tcfCookie },
      gpp: { present: !!queryFirst(fw.gpp?.dom) },
      gcm: readGCM(scriptUrls)
    };

    // The visitor's browser setting, not the site's: shown beside consent, never a consent signal by itself
    const gpc = navigator.globalPrivacyControl === true;
    return { providers, frameworks, banner, gpc };
  }

  // --- ADVERTISER APP DETECTOR ---
  const manifestCache = new Map(); // manifest href -> Promise<{ hits, preferRelated }>

  function fetchManifestApps(href) {
    if (manifestCache.has(href)) return manifestCache.get(href);
    const spec = CFG.APP_SIGNALS?.manifest || {};
    const job = (async () => {
      const out = { hits: [], preferRelated: false };
      try {
        const res = await fetch(href, { credentials: "same-origin", cache: "force-cache" });
        if (!res.ok) return out;
        const data = await res.json();
        out.preferRelated = data?.prefer_related_applications === true;
        for (const app of Array.isArray(data?.related_applications) ? data.related_applications : []) {
          const platform = spec.platforms?.[app?.platform];
          if (!platform) continue;
          let id = String(app?.id || "").trim();
          if (!id && app?.url) id = String(app.url).match(spec.urlRx?.[platform])?.[1] || "";
          if (platform === "ios") id = id.replace(/^id/i, "");
          out.hits.push({ platform, id, source: spec.label || "Web manifest" });
        }
      } catch {
        // cross-origin / invalid JSON: no manifest signal
      }
      return out;
    })();
    manifestCache.set(href, job);
    return job;
  }

  async function detectApps() {
    const cfg = CFG.APP_SIGNALS || {};
    const valid = cfg.validators || {};
    const hits = [];

    for (const sig of cfg.dom || []) {
      try {
        for (const el of document.querySelectorAll(sig.selector)) {
          const id = String(el.getAttribute(sig.attr) || "").match(sig.rx)?.[1] || "";
          hits.push({ platform: sig.platform, id, source: sig.label, weak: !!sig.weak });
        }
      } catch {
        // bad selector: skip
      }
    }

    let preferRelated = false;
    const manifestEl = cfg.manifest ? queryFirst([cfg.manifest.selector]) : null;
    const manifestHref = manifestEl ? safeURL(manifestEl.getAttribute("href"))?.href : "";
    if (manifestHref) {
      const m = await fetchManifestApps(manifestHref);
      hits.push(...m.hits);
      preferRelated = m.preferRelated;
    }

    // Keep only IDs that pass the strict store-ID validators
    const result = { ios: null, android: null, preferRelated, banners: [] };
    hits.sort((a, b) => Number(!!a.weak) - Number(!!b.weak)); // weak signals never beat a solid ID
    for (const h of hits) {
      if (!valid[h.platform]?.test(h.id)) continue;
      const slot = result[h.platform] || (result[h.platform] = { id: h.id, url: (cfg.storeURL?.[h.platform] || "") + h.id, sources: [], otherIds: [] });
      if (h.id !== slot.id && !slot.otherIds.includes(h.id)) slot.otherIds.push(h.id);
      if (!slot.sources.includes(h.source)) slot.sources.push(h.source);
    }
    result.banners = (cfg.banners || []).filter(b => isShown(queryFirst(b.dom))).map(b => b.name);
    return result;
  }

  // MAIN EXECUTION
  let awinRecheckFor = ""; // URL that already had its one-shot Awin cookie recheck

  async function detectAll() {

    console.group("[Awin Helper] Detection Run");
    const env = scanPageEnvironment();
    console.log("Raw Scanned Data:", env);
    
    const items = [];
    if (env.gtmId) items.push({ id: "gtm", label: env.gtmId });
    if (env.sgtmHost) items.push({ id: "gtss", label: "GTM Server-Side" });

    const awinApp = detectAwinApp(env);
    const shopDomain = env.shopifyDomain || await findShopifyDomain(env);
    if (env.shopifySrc || shopDomain) items.push({ id: "shopify", label: "Shopify", meta: { shopifyDomain: shopDomain || "", ...(awinApp && { awinApp: awinApp.method }) } });

    if (env.woo) items.push({ id: "woocommerce", label: "WooCommerce" });
    if (env.adobe) items.push({ id: "adobe_launch", label: "Adobe Launch" });
    if (env.tealium) items.push({ id: "tealium", label: env.tealium });
    items.push(...detectPlatforms(env)); // eComm plugins, custom platforms, TMS / providers

    // Awin MasterTag + first-party Awin cookies (icon next to the MID chip)
    const awCookies = await readAwinCookies();
    if (env.dwinUrls.length) {
      items.push({ id: "dwin1", label: env.dwinUrls[0], meta: { all: env.dwinUrls, ...(awCookies.length && { cookies: awCookies }) } });
      // MasterTag writes its cookie after it loads: look once more per URL
      if (!awCookies.length && awinRecheckFor !== location.href) {
        awinRecheckFor = location.href;
        setTimeout(run, 3000);
      }
    } else if (awinApp || awCookies.some(c => c.kind !== "channel")) {
      items.push({ id: "dwin1", label: "", meta: { all: [], ...(awCookies.length && { cookies: awCookies }), noScript: true, ...(awinApp && { app: awinApp }) } });
    }

    // Other affiliate networks: one row, names and hosts only
    const networks = detectNetworks(env);
    if (networks.length) items.push({ id: "networks", label: "Other networks", meta: { networks } });

    // Consent: Glance reads meta.summary, Dock reads meta.details
    const consent = detectConsent(env.scriptUrls);
    const fw = consent.frameworks;
    if (consent.providers.length || fw.tcf.present || fw.gpp.present || fw.gcm.present) {
      const names = consent.providers.map(p => p.name);
      items.push({
        id: "cmp",
        label: "Cookie Consent",
        meta: {
          summary: { providers: names, tcf: fw.tcf.present, gpp: fw.gpp.present, gcm: fw.gcm.present, banner: consent.banner },
          providers: names,        // legacy readers
          tooltip: names.join(", "),
          details: { providers: consent.providers, frameworks: fw, banner: consent.banner, gpc: consent.gpc }
        }
      });
    }

    // Advertiser apps: emitted when a store ID validated or an app banner is on screen
    const apps = await detectApps();
    if (apps.ios || apps.android || apps.banners.length) {
      const label = apps.ios && apps.android ? "iOS + Android" : apps.ios ? "iOS app" : apps.android ? "Android app" : "App banner";
      items.push({
        id: "app",
        label,
        meta: {
          summary: { ios: !!apps.ios, android: !!apps.android },
          details: { ios: apps.ios, android: apps.android, preferRelated: apps.preferRelated, banners: apps.banners }
        }
      });
    }

    console.log("Final Items Payload:", items);
    console.groupEnd();

    chrome.runtime.sendMessage({ type: "TECH_DETECTIONS", items }, (response) => {
      if (chrome.runtime?.lastError) return; // service worker restarting; the next run reports again
      console.log("✅ [Awin Helper] Successfully sent to background!");
    });
  }

  // --- EXTENSION RELOADED / UPDATED ---
  // This copy of the script outlives the extension that injected it. Shut it down quietly:
  // anything logged with console.warn / console.error lands on chrome://extensions.
  const lifeCtl = new AbortController(); // every page listener below hangs off this signal
  const isAlive = () => !!globalThis.chrome?.runtime?.id;
  function shutDown() {
    lifeCtl.abort();
    clearTimeout(debounceTimer);
    clearTimeout(cookieTimer);
    scriptObserver?.disconnect();
  }
  let scriptObserver = null;
  let debounceTimer = null;
  let cookieTimer = null;

  const run = () => {
    if (document.prerendering) return; // hidden prerender (e.g. Google top result): wait for activation
    if (!isAlive()) return shutDown();
    detectAll().catch(e => {
      if (!isAlive()) return shutDown(); // reloaded mid-run
      console.error("[Awin Helper] Fatal Run Error:", e);
    });
  };

  //EVENT LISTENERS
  if (document.prerendering) {
    document.addEventListener("prerenderingchange", run, { once: true, signal: lifeCtl.signal });
  } else if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", run, { once: true, signal: lifeCtl.signal });
  } else {
    run();
  }

  chrome.runtime.onMessage.addListener((msg) => { if (msg?.type === "REDETECT_NOW") run(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") run(); }, { signal: lifeCtl.signal });
  
  // pushState / replaceState can't be hooked from the isolated world; background.js sends REDETECT_NOW instead
  window.addEventListener("popstate", run, { signal: lifeCtl.signal });

  // Awin cookie set, edited (DevTools included) or removed: refresh without a reload. HTTPS only.
  const isAwinCookie = (name) => (CFG.AWIN_COOKIES?.specs || []).some(s => s.name ? s.name === name : name.startsWith(s.prefix));
  try {
    window.cookieStore?.addEventListener("change", (e) => {
      if (![...(e.changed || []), ...(e.deleted || [])].some(c => isAwinCookie(c.name || ""))) return;
      clearTimeout(cookieTimer);
      cookieTimer = setTimeout(run, 300);
    }, { signal: lifeCtl.signal });
  } catch {
    // no Cookie Store API: Glance and Dock still re-check when they open
  }

  let isThrottled = false;
  let missedScript = false; // script added while throttled: run once more when the throttle ends
  // Only re-run when new <script> tags appear; detection doesn't depend on other DOM changes
  const addsScript = (mutations) => mutations.some(m => {
    for (const n of m.addedNodes) if (n.nodeName === "SCRIPT") return true;
    return false;
  });

  const scheduleRun = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      isThrottled = true;
      run();
      setTimeout(() => {
        isThrottled = false;
        if (missedScript) { missedScript = false; scheduleRun(); }
      }, 1500);
    }, 500);
  };

  scriptObserver = new MutationObserver((mutations) => {
    if (!addsScript(mutations)) return;
    if (isThrottled) missedScript = true;
    else scheduleRun();
  });
  scriptObserver.observe(document.documentElement, { childList: true, subtree: true });

})();