# Awin Helper

![Awin Helper icon](assets/icon128.png)

A community-developed browser extension to support Awin Staff in their daily responsibilities.

[Chrome Web Store](https://chrome.google.com/webstore/detail/awin-helper/ddfnphknakdknhcolehloanbkeppaomo?hl=en&authuser=0) | [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/awin-helper/bjlmofgpijnhhaclcifnjnafjmdehncl)

## Contents

- [Installation](#installation)
- [Getting Started](#getting-started)
- [Features](#features)
- [Settings](#settings)
- [Privacy and usage analytics](#privacy-and-usage-analytics)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [Bug Reports & Feature Requests](#bug-reports--feature-requests)
- [License](#license)

## Installation

Install Awin Helper from your browser's store:

- [Chrome Web Store](https://chrome.google.com/webstore/detail/awin-helper/ddfnphknakdknhcolehloanbkeppaomo?hl=en&authuser=0)
- [Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/awin-helper/bjlmofgpijnhhaclcifnjnafjmdehncl)

Once it's installed, the extension appears in your toolbar or in the extensions menu. We recommend pinning it to the toolbar.

## Getting Started

The extension has two main views:

- **Glance**: click the toolbar icon for a quick summary of the site you're on.
- **Dock**: click **Open Dock** in Glance to open the side panel. Dock stays open and updates as you switch tabs, so use it for detailed readouts and tools.

## Features

### Glance (toolbar popup)

| Feature | What it does |
| --- | --- |
| Compatibility rating | Rates how easily the current site can integrate with Awin tracking. |
| Tech detection summary | Lists the ecommerce platforms, tag managers and other affiliate networks detected on the page. Click the MasterTag chip to open the Internal Review tabs. On Shopify, a ✓ or ✕ shows whether the Awin app is loaded via App Embed. |
| Shopify domain copy | On Shopify sites, shows the store's `myshopify.com` URL and copies it with one click. |
| Consent & app summary | Shows the detected consent manager and whether a native app was found. |
| Announcements | Shows notices about the extension, labeled Info, Attention or Important. |
| Open Dock | Opens the Dock side panel for the current window. |

### Dock (side panel)

| Feature | What it does |
| --- | --- |
| Live updates | Refreshes automatically when you switch tabs or navigate. |
| Tech detection readout | Shows every detection in full. Platform chips link to the matching Awin integration docs; the MasterTag chip opens the Internal Review tabs. |
| Consent details | Shows the consent providers found, how they were found, and the consent state for each category. |
| App detection details | Lists iOS and Android apps linked from the site, with their App Store / Google Play IDs. |
| New Implementation | Takes an MID and opens the pages you need to set up a new advertiser. |
| Internal Review | Takes an MID and opens the review pages together in a tab group. |
| Test URL generator | Builds a test click URL for an MID. |
| Salesforce MID auto fill | When a Salesforce case is open, fills its MID into the Dock tools. |
| Clipboard | Saves an MID, commission rate and network fee across sessions. |

### Salesforce Lightning panel

| Feature | What it does |
| --- | --- |
| Case MID lookup | Finds the advertiser's MID on a Salesforce case and adds an Awin Helper panel to the page. |
| Quick actions | Opens a Client Site test click, Invite User, or Quick IR View for that MID in one click. |
| Links | Shortcuts to Tracking Settings, Test Diagnosis, Commission Groups and Delete Tests. |
| IR Start | Opens the full set of Internal Review tabs as a tab group. |

### Awin UI

| Feature | What it does |
| --- | --- |
| Provider Area shortcut | Finds the advertiser you're viewing in the Awin UI and links straight to its Provider Area. |

### General

| Feature | What it does |
| --- | --- |
| Theme | Switches Glance and Dock between System, Light and Dark. |

For screenshots and more detail, see the [full feature guide](https://aniziolek.notion.site/Extension-Feature-List-10416419acf180aebf0bcc04930b315d).

## Settings

Open Settings with the gear icon in the Dock header. Settings are in the Dock only.

| Setting | What it does |
| --- | --- |
| Market | Sets the region segment (for example `/us/`) in the New Implementation and Internal Review tab links. **Not set** uses United States links. |
| Show update notes after updates | Opens the release notes in a new tab after the extension updates. On by default. |
| Salesforce case panel | Adds the Awin Helper panel to Salesforce cases. On by default. Turning it off hides only the panel; Dock's MID auto fill keeps working. |
| Toolbar detection badge | Shows the number of detections on the toolbar icon. On by default. |
| Focus the first tab when opening a group | Switches to the first tab when New Implementation or Internal Review opens a tab group. On by default. |
| New Implementation / Internal Review links | Choose which links each tool opens. All are on by default. |
| Auto-clear saved MID/CR/notes | Clears the Dock clipboard after 1, 8 or 24 hours. **Never** by default. |
| Share anonymous usage stats | Turns usage analytics on or off. Off until you allow it. See [Privacy and usage analytics](#privacy-and-usage-analytics). |
| Show feedback prompts | Shows occasional "Was this helpful?" prompts and the "Wrong?" / "Something missing?" detection feedback in the Dock. Hidden while usage stats are off. |

## Privacy and usage analytics

Usage analytics is **opt-in**. The first time you open Glance or the Dock after installing or updating to 3.1, Awin Helper asks whether you want to share usage stats. Nothing is sent until you pick **Allow**. You can change your choice at any time in **Settings → Privacy → Share anonymous usage stats**.

When it's on, Awin Helper sends anonymous events to Google Analytics:

- **Which features you use:** opening Glance or the Dock, which tool you used (for example, Internal Review tabs or the Test URL generator), theme and settings changes, feedback ratings, and which announcements you saw or dismissed.
- **What kind of site you're reviewing,** as categories only: the page type (advertiser site, Awin UI, Salesforce, shop admin, other), the ecommerce platform, the tag manager, the consent manager, and whether the Awin MasterTag was found.
- **About your setup:** time zone (and the country it implies), browser, extension version, browser language, your Market setting, the hour of day and day of week, a random install ID, and a rollout group number.
- **Error types:** only the error's name (for example, `TypeError`).

Awin Helper **never sends** MIDs, Salesforce IDs, URLs, hostnames, site names, page titles or other page data, clipboard contents, the list of technologies on a specific site, free text, error messages or stack traces. Every event is checked against a fixed allowlist before it is sent, and anything else is dropped.

To opt out, turn off **Share anonymous usage stats** in Settings. For details, see the [privacy policy](https://github.com/andrewNiziolek/Aw-Helper-Extension/wiki/Extension-Privacy-Policy).

## Contributing

To contribute, fork the project from the `main` branch and make your changes on a new branch.

There's no build step. The extension is plain JavaScript, HTML and CSS (Manifest V3). To test your changes locally:

1. Go to `chrome://extensions` (or `edge://extensions` in Edge).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select your project folder.
4. After making changes, click the reload icon on the extension card.

When your changes are ready, open a Pull Request that describes them and confirms you've tested the extension in your browser for Manifest V3 compliance.

Approved Pull Requests are merged and released in the next version.

### Developing

- **Analytics config:** analytics needs `scripts/telemetry/analyticsConfig.js`, which is gitignored. To test analytics locally, copy `scripts/telemetry/analyticsConfig.example.js` to `scripts/telemetry/analyticsConfig.js` and fill in a test Measurement ID and API secret. Without this file, analytics is off: nothing is sent and the consent and feedback prompts never show.
- **Debug mode:** in the service worker console (`chrome://extensions` → Awin Helper → **service worker**), run `chrome.storage.local.set({ awh_analytics_debug: true })`. Events then go to GA's validation endpoint, and each payload and its `validationMessages` are logged. Set it to `false` to turn it off.
- **Flags and cohorts:** `chrome.storage.local.set({ awh_flags_url_override: "https://…/flags.json" })` loads flags from another `https:` URL, and `chrome.storage.local.set({ awh_cohort_override: 5 })` forces a cohort (0–99). Remove a key with `chrome.storage.local.remove("…")` to go back to normal.
- **Gating code behind a flag:** in Glance or the Dock, use `if (await awhFlag("name")) { … }`. Flags are off unless the hosted flags file turns them on for your cohort.

## Releasing

1. Update `"version"` in `manifest.json`. It's the only place the version lives.
2. Tag the commit `v<version>` (for example, `v3.1`) and push the tag.
3. The **Build release zip (draft)** GitHub Action checks that the tag matches the manifest, writes the analytics config from the `GA_MEASUREMENT_ID` and `GA_API_SECRET` repo secrets, and attaches `awin-helper-<version>.zip` to a draft release.
4. Upload that same zip to the Chrome Web Store and Edge Add-ons.
5. **Delete the zip from the draft release before publishing it.** The zip contains the GA API secret.

## Bug Reports & Feature Requests

To report a bug or request a feature, use the [Issues](https://github.com/andrewNiziolek/Aw-Helper-Extension/issues) tab. For bugs, please use the Bug report template.

## License

This project is licensed under AGPL-3.0-or-later. See [LICENSE](LICENSE) for details.
