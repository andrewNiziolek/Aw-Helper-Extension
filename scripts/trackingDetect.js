// Copyright (c) 2023-2026 Andrew Niziolek
// SPDX-License-Identifier: AGPL-3.0-or-later

// scripts/trackingDetect.js — detection config shared with techDetectCS.js (content-script world)
// Loaded before techDetectCS.js in the same manifest entry, so both share the isolated world.
// Content scripts can't read page globals (window.OneTrust etc.), so every signal here is
// something the isolated world CAN see: script/resource URLs, cookies, and DOM nodes.

(() => {
  if (globalThis.AWH_DETECT_CONFIG) return; // already loaded in this frame

  // --- SHARED VALIDATORS ---
  const IOS_ID_RX      = /^\d{6,12}$/;
  const ANDROID_PKG_RX = /^[a-zA-Z][\w]*(?:\.[a-zA-Z_][\w]*)+$/;

  // --- CONSENT PROVIDERS (CMPs) ---
  // scripts: URL regexes · dom: presence = provider loaded · banner: visible = banner on screen
  // cookies: { name | prefix, parse?, match?, interacted? }
  //   parse      -> parser key in techDetectCS.js (reads category state)
  //   match      -> cookie value must match to count (guards generic cookie names)
  //   interacted -> cookie's presence alone means the user has answered the banner
  // stateHidden:  choices aren't readable from here, so Dock says so instead of "Not set yet"
  // bannerHidden: banner sits in a shadow root / vendor frame, so "not visible" can't be trusted
  const CONSENT_PROVIDERS = [
    {
      id: "onetrust", name: "OneTrust", priority: 10,
      scripts: [/(^|:\/\/)cdn\.cookielaw\.org\//i, /(^|:\/\/)optanon\.blob\.core\.windows\.net\//i, /(^|:\/\/)[^/]*\.onetrust\.com\//i],
      cookies: [{ name: "OptanonConsent", parse: "onetrust" }, { name: "OptanonAlertBoxClosed", interacted: true }],
      dom:     ["#onetrust-consent-sdk"],
      banner:  ["#onetrust-banner-sdk"]
    },
    {
      id: "cookiebot", name: "Cookiebot", priority: 20,
      scripts: [/(^|\/\/)consent\.cookiebot\.(com|eu)\//i, /(^|\/\/)[^/]*\.cookiebot\.(com|eu)\//i],
      cookies: [{ name: "CookieConsent", parse: "cookiebot", match: /stamp:|^-1$/ }],
      dom:     ["#CybotCookiebotDialog"],
      banner:  ["#CybotCookiebotDialog"]
    },
    {
      id: "iubenda", name: "Iubenda", priority: 30,
      scripts: [/(^|\/\/)cdn\.iubenda\.com\//i, /(^|\/\/)[^/]*\.iubenda\.com\/cookie-policy\//i],
      cookies: [{ prefix: "_iub_cs-", interacted: true }],
      dom:     ["#iubenda-cs-banner"],
      banner:  ["#iubenda-cs-banner"]
    },
    {
      id: "osano", name: "Osano", priority: 40,
      scripts: [/(^|\/\/)cmp\.osano\.com\//i, /(^|\/\/)[^/]*\.osano\.com\//i],
      cookies: [{ name: "osano_consentmanager", interacted: true }],
      dom:     [".osano-cm-window"],
      banner:  [".osano-cm-dialog"]
    },
    {
      id: "sourcepoint", name: "SourcePoint", priority: 50,
      scripts: [/(^|\/\/)cdn\.privacy-mgmt\.com\//i, /(^|\/\/)notice\.sp-prod\.net\//i],
      cookies: [{ name: "consentUUID", interacted: true }],
      dom:     ['iframe[id^="sp_message_iframe"]'],
      banner:  ['iframe[id^="sp_message_iframe"]']
    },
    {
      id: "didomi", name: "Didomi", priority: 60,
      scripts: [/^https?:\/\/sdk\.privacy-center\.org\//i],
      cookies: [{ name: "didomi_token" }, { name: "didomi_dcs" }],
      dom:     ["#didomi-host"],
      banner:  ["#didomi-notice", "#didomi-popup"],
      stateHidden: true, bannerHidden: true
    },
    {
      id: "usercentrics", name: "Usercentrics", priority: 70,
      scripts: [/^https?:\/\/(?:web(?:\.eu\d?)?\.cmp|app(?:\.eu\d?)?|privacy-proxy)\.usercentrics\.eu\//i],
      cookies: [],
      dom:     ["#usercentrics-root", "#usercentrics-cmp-ui"],
      banner:  [],
      stateHidden: true, bannerHidden: true
    },
    {
      id: "trustarc", name: "TrustArc", priority: 80,
      scripts: [/^https?:\/\/consent\.(?:trustarc|truste)\.com\//i],
      cookies: [],
      dom:     ["#truste-consent-track", "#teconsent"],
      banner:  ["#truste-consent-track"],
      stateHidden: true, bannerHidden: true
    },
    {
      // WordPress plugin; cookie names and values from its public source (cookiebanner/js/complianz.js)
      id: "complianz", name: "Complianz", priority: 90,
      scripts: [/^https?:\/\/[^?#]*\/plugins\/complianz-gdpr[^/?#]*\/cookiebanner\//i],
      cookies: [
        { name: "cmplz_banner-status", match: /^dismissed$/, interacted: true },
        { name: "cmplz_rt_banner-status", match: /^dismissed$/, interacted: true }, // multisite main site
        { prefix: "cmplz_", parse: "complianz" }
      ],
      dom:     ["#cmplz-cookiebanner-container"],
      banner:  [".cmplz-cookiebanner.cmplz-show"]
    },
    {
      id: "shopify_native", name: "Shopify Native", priority: 100,
      scripts: [],
      cookies: [{ name: "_tracking_consent", parse: "shopify" }],
      dom:     ["#shopify-pc__banner"],
      banner:  ["#shopify-pc__banner"]
    }
  ];

  // Human labels for parsed consent categories
  const CONSENT_CATEGORY_LABELS = {
    onetrust: { C0001: "Strictly Necessary", C0002: "Performance", C0003: "Functional", C0004: "Targeting", C0005: "Social Media" },
    shopify:  { a: "Analytics", m: "Marketing", p: "Preferences", s: "Sale of Data" },
    complianz: { preferences: "Preferences", statistics: "Statistics", marketing: "Marketing" }
  };

  // --- CONSENT FRAMEWORKS ---
  const CONSENT_FRAMEWORKS = {
    tcf: { name: "IAB TCF v2",          cookies: ["euconsent-v2"], dom: ['iframe[name="__tcfapiLocator"]'] },
    gpp: { name: "IAB GPP",             cookies: [],               dom: ['iframe[name="__gppLocator"]'] },
    // gcs=G1<ad_storage><analytics_storage>  (1 granted · 0 denied · - unset)
    // gcd (Consent Mode v2) is only checked for presence: Google doesn't publish how to decode it
    gcm: { name: "Google Consent Mode", param: "gcs", valueRx: /^G1([01-])([01-])$/, v2Param: "gcd", v2Rx: /^\d{2}[a-z0-9]{3,}$/i, pathRx: /(^|\/)(gtm\.js|collect|g\/collect)$/ }
  };

  // --- ADVERTISER APP SIGNALS ---
  // Only signals that carry a store ID which passes the validator count as detections.
  const APP_SIGNALS = {
    dom: [
      { id: "apple-itunes-app",   platform: "ios",     label: "Smart App Banner meta",  selector: 'meta[name="apple-itunes-app"]',           attr: "content", rx: /app-id=(\d{6,12})\b/i },
      { id: "google-play-app",    platform: "android", label: "Google Play meta",       selector: 'meta[name="google-play-app"]',            attr: "content", rx: /app-id=([a-zA-Z][\w]*(?:\.[a-zA-Z_][\w]*)+)/ },
      { id: "al-ios",             platform: "ios",     label: "App Links (al:ios)",     selector: 'meta[property="al:ios:app_store_id"]',    attr: "content", rx: /^\s*(\d{6,12})\s*$/ },
      { id: "al-android",         platform: "android", label: "App Links (al:android)", selector: 'meta[property="al:android:package"]',     attr: "content", rx: /^\s*([a-zA-Z][\w]*(?:\.[a-zA-Z_][\w]*)+)\s*$/ },
      { id: "alternate-ios",      platform: "ios",     label: "ios-app:// alternate",   selector: 'link[rel="alternate"][href^="ios-app://"]',     attr: "href", rx: /^ios-app:\/\/(\d{6,12})(?:\/|$)/i },
      { id: "alternate-android",  platform: "android", label: "android-app:// alternate", selector: 'link[rel="alternate"][href^="android-app://"]', attr: "href", rx: /^android-app:\/\/([a-zA-Z][\w]*(?:\.[a-zA-Z_][\w]*)+)(?:\/|$)/ },
      // weak: often stale theme values, so any other signal's ID wins
      { id: "twitter-ios",        platform: "ios",     label: "Twitter card (may be outdated)", weak: true, selector: 'meta[name="twitter:app:id:iphone"], meta[property="twitter:app:id:iphone"]',         attr: "content", rx: /^\s*(?:id)?(\d{6,12})\s*$/i },
      { id: "twitter-android",    platform: "android", label: "Twitter card (may be outdated)", weak: true, selector: 'meta[name="twitter:app:id:googleplay"], meta[property="twitter:app:id:googleplay"]', attr: "content", rx: /^\s*([a-zA-Z][\w]*(?:\.[a-zA-Z_][\w]*)+)\s*$/ }
    ],
    // App banner vendors: no store ID, counted only while the banner is visible (the SDK alone proves nothing)
    banners: [
      { id: "branch", name: "Branch", dom: ["#branch-banner-iframe"] }
    ],
    // Web app manifest related_applications
    manifest: {
      selector:  'link[rel="manifest"]',
      label:     "Web manifest",
      platforms: { itunes: "ios", play: "android" },
      urlRx:     { ios: /\/id(\d{6,12})(?:[/?#]|$)/, android: /[?&]id=([a-zA-Z][\w]*(?:\.[a-zA-Z_][\w]*)+)/ }
    },
    validators: { ios: IOS_ID_RX, android: ANDROID_PKG_RX },
    storeURL:   { ios: "https://apps.apple.com/app/id", android: "https://play.google.com/store/apps/details?id=" }
  };

  // --- PLATFORM SIGNALS (eComm plugins, custom platforms, TMS / providers) ---
  // strong: any single hit = detected · weak: needs 2+ distinct hits (conservative)
  //   urls      -> regexes tested against script src + resource-timing URLs (origin + path; query/hash stripped)
  //   query     -> regexes tested against full URLs incl. query string; always anchor with ^https?://host
  //   generator -> regex tested against <meta name="generator"> content
  //   dom       -> selectors; presence = hit (<a>/<form> only count when they point at this site)
  //   inline    -> regex tested against inline JS <script> text (page globals aren't readable here);
  //                must look like code (an assignment), never a bare word a search page could echo
  // variants: first match refines the label (e.g. Shopware 5 / 6)
  // detail:   { prefix, rx } on URLs -> first capture shown in Dock (e.g. a site/account ID)
  // exclude:  URLs matching these never count (e.g. a vendor's separate CMP host)
  // Only platforms with a published Awin integration guide belong here (help.awin.com/developers/docs)
  const PLATFORM_SIGNALS = [
    {
      id: "magento", label: "Magento",
      strong: { urls: [/\/static\/(?:version\d+\/)?frontend\//i], dom: ['script[type="text/x-magento-init"]'] },
      weak:   { urls: [/\/mage\/[^?]*\.js/i, /requirejs-config\.js/i], dom: ["[data-mage-init]"] }
    },
    {
      id: "prestashop", label: "PrestaShop",
      strong: { generator: /PrestaShop/i, inline: /\bvar\s+prestashop\s*=/ },
      weak:   { urls: [/\/modules\/ps_[a-z]/i, /\/themes\/[^/]+\/assets\/(?:js|cache)\//i], dom: ['[data-button-action="add-to-cart"]', '[data-link-action="add-to-cart"]'] }
    },
    {
      id: "shopware", label: "Shopware",
      strong: { generator: /Shopware/i, urls: [/\/bundles\/storefront\//i] },
      weak:   { urls: [/\/theme\/[0-9a-f]{32}\//i, /\/themes\/Frontend\//i, /\/web\/cache\/\d+_[0-9a-f]+\.(?:js|css)/i] },
      variants: [
        { label: "Shopware 6", urls: [/\/bundles\/storefront\//i, /\/theme\/[0-9a-f]{32}\//i] },
        { label: "Shopware 5", urls: [/\/themes\/Frontend\//i, /\/web\/cache\/\d+_[0-9a-f]+\.(?:js|css)/i] }
      ]
    },
    {
      id: "opencart", label: "OpenCart",
      strong: { generator: /OpenCart/i, urls: [/\/catalog\/view\/(?:javascript|theme)\//i] },
      weak:   { dom: ['a[href*="index.php?route=product/"]', 'a[href*="index.php?route=checkout/"]', 'form[action*="index.php?route="]'] }
    },
    {
      id: "shoplazza", label: "Shoplazza",
      strong: { urls: [/(?:^|\/\/)[^/]*shoplazza\.com\//i], inline: /\b(?:window\.)?SHOPLAZZA\s*=/ }
    },
    {
      id: "bigcommerce", label: "BigCommerce",
      strong: { urls: [/(?:^|\/\/)cdn\d*\.bigcommerce\.com\//i], inline: /\bvar\s+BCData\s*=/ }
    },
    {
      id: "lightspeed", label: "Lightspeed",
      strong: { urls: [/(?:^|\/\/)cdn\.shoplightspeed\.com\//i, /(?:^|\/\/)[^/]*\.webshopapp\.com\//i] },
      weak:   { generator: /Lightspeed/i }
    },
    {
      id: "squarespace", label: "Squarespace",
      strong: { urls: [/(?:^|\/\/)(?:static1|assets)\.squarespace\.com\//i], inline: /\bSQUARESPACE_CONTEXT\s*=/ }
    },
    {
      id: "wix", label: "Wix",
      strong: { generator: /Wix\.com/i, urls: [/(?:^|\/\/)static\.parastorage\.com\//i, /(?:^|\/\/)static\.wixstatic\.com\//i] }
    }
  ];

  // --- AWIN COOKIES ---
  // First-party cookies on the advertiser's domain (privacy.awin.com cookie list; help.awin.com:
  // Advertiser MasterTag, Shopify, Implementing Awin Consent, Direct S2S, Offline tracking).
  // AWC value = MID_unixSeconds_clickChecksum(32 hex), possibly several joined by "," / "%2C".
  //   prefix / name -> cookie name match (prefix names end in the advertiser MID)
  //   kind          -> click (holds an AWC) | journey (_aw_j_, format undocumented) | channel (dedup source)
  //   requireAwc    -> generic name: count only when the value holds a valid AWC
  //   valueRx       -> value must match to count
  //   needsClick    -> count only alongside at least one Awin click cookie (generic "source")
  // Not visible here: S2S cookies set server-side with HttpOnly (Awin requires it), and
  // awin1.com / zenaps.com cookies (aw<MID>, awpv<MID>, bId, AWSESS) on Awin's own domain.
  const AWIN_COOKIES = {
    awcRx: /(\d+)_(\d{10})_([0-9a-f]{32})/gi,
    specs: [
      { prefix: "_aw_m_",  kind: "click",   setBy: "MasterTag",   label: "MasterTag click" },
      { prefix: "_aw_sn_", kind: "click",   setBy: "MasterTag",   label: "Strictly necessary click", sn: true },
      { prefix: "_aw_j_",  kind: "journey", setBy: "MasterTag",   label: "Journey" },
      { prefix: "_awc_",   kind: "click",   setBy: "Shopify app", label: "Shopify app click" },
      { name: "awc",         kind: "click", setBy: "Plugin / server", label: "AWC", requireAwc: true },
      { name: "adv_awc",     kind: "click", setBy: "Plugin",          label: "AWC", requireAwc: true },
      { name: "awc_sn",      kind: "click", setBy: "Custom / server", label: "Strictly necessary AWC", sn: true, requireAwc: true },
      { name: "awin_awc",    kind: "click", setBy: "GTM",             label: "AWC", requireAwc: true },
      { name: "awin_sn_awc", kind: "click", setBy: "GTM (3rd-party)", label: "Strictly necessary AWC", sn: true, requireAwc: true },
      { name: "_awin_awc",   kind: "click", setBy: "Server",          label: "AWC", requireAwc: true },
      { name: "awcCookie",   kind: "click", setBy: "Server",          label: "AWC", requireAwc: true },
      { name: "_aw_channel",             kind: "channel", setBy: "Shopify app",       label: "Channel" },
      { name: "AwinChannelCookie",       kind: "channel", setBy: "GTM",               label: "Channel" },
      { name: "ServerAwinChannelCookie", kind: "channel", setBy: "GTM server",        label: "Channel" },
      { name: "awin_source",             kind: "channel", setBy: "Shopify app / GTM", label: "Channel" },
      { name: "source",                  kind: "channel", setBy: "Shopify app",       label: "Channel", needsClick: true, valueRx: /^[a-z0-9_-]{1,30}$/i }
    ]
  };

  // --- SHOPIFY AWIN APP ---
  // How the Awin app loads on the storefront. Confirmed Dec 2026 on twopagescurtains.com, erverte.com and
  // shop.minimuseum.com (App Embed) and totemlabs.com (old script tag). Stores that moved to App Embed can
  // still load the old script too, so embed is checked first. Script tags stop working after March 1, 2027.
  //   embedRx / scriptRx -> file name on any CloudFront host; ?aid= holds the MID
  //   commentRx          -> Shopify's app block comment, a backup for embedRx
  //   pixelRx            -> Awin's entry in Shopify's inline web pixel config (escaped JSON); capture = MID
  const AWIN_SHOPIFY_APP = {
    embedRx:   /^https:\/\/[^/?#]+\.cloudfront\.net\/awin-shopify-app-embed\.js(?:[?#]|$)/i,
    scriptRx:  /^https:\/\/[^/?#]+\.cloudfront\.net\/awin-shopify-integration-code\.js(?:[?#]|$)/i,
    commentRx: /BEGIN app block: shopify:\/\/apps\/awin-affiliate-marketing\//i,
    pixelHint: "shopifyApp_",
    pixelRx:   /advertiserId\\*"\s*:\s*\\*"(\d{1,10})\\*"[^{}]{0,300}?appVersion\\*"\s*:\s*\\*"shopifyApp_/
  };

  // --- ADDITIONAL DATA POINTS TO REVIEW (not wired yet) ---
  const REVIEW_POINTS = [
    "Xonic (shop-internal plugin): no public client-side signature identified yet",
    "Cake (S2S): server-side only; detect only if a client-side Cake pixel/domain is confirmed",
    "AppsFlyer Smart Script banners: no documented banner element identified yet"
  ];

  globalThis.AWH_DETECT_CONFIG = Object.freeze({
    CONSENT_PROVIDERS,
    CONSENT_CATEGORY_LABELS,
    CONSENT_FRAMEWORKS,
    APP_SIGNALS,
    PLATFORM_SIGNALS,
    AWIN_COOKIES,
    AWIN_SHOPIFY_APP,
    REVIEW_POINTS
  });
})();
