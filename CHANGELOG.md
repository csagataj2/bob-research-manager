# Changelog

## 1.2.2 - 2026-12-26

- Stopped Research Manager's window-height sync from collapsing the Campaign Manager's **Special Items** tab when the Collectibles companion panel is active, including when reopening the Campaign Manager from the **Open Campaign Manager** macro.

## 1.2.1 - 2026-12-24

- Kept the Research panel at the correct height when the Campaign Manager is detached into its own window.
- Resized detached windows with the active tab, kept them within the screen's available space, and restored the correct size after re-attaching.
- Kept Research sizing stable alongside other Campaign Manager companion panels.

## 1.2.0 - 2026-12-22

- Added runtime discovery of general bonus research pools from the installed Bastion journals, including per-day and per-trade limits and excluded topics.
- Added collapsible bonus-source rows for eligible topics; shared bonus capacity stops at the final reward threshold.
- Changed the topic header to show earned RP / final reward threshold as the primary value, with possible RP from sources and any surplus shown separately.
- Added source-rule tooltips for shared pools and bonus pools.
- Added chapter nightmare research and DC tooltips discovered from the installed journals.
- Added threshold-based world notes linking to the related journal pages.
- Added optional `bonusPools` fields to world overrides.
- Kept all journal prose and Bastion data out of the module; only runtime-extracted facts and links are displayed.

## 1.1.0 - 2026-12-19

- Added a topic-by-topic GM review for assigning previously tracked RP to their sources.
- Opens automatically at world load for the active GM while any preserved RP remains unassigned, and reopens from the Research toolbar.
- Keeps topic totals and threshold progress unchanged while moving RP out of the unassigned pool.
- Leaves unassigned RP pending until the GM allocates it, with later world loads prompting again.
- Shows per-source capacity limits and a warning when Maximum RP overrides leave too little capacity for the unassigned total.
- Makes the legacy row read-only in the Research table and directs the GM to the review.
- Added `openHistoryReview()` and `getLegacyReview()` to the macro API.

## 1.0.0 - 2026-12-19

- Initial public release.
- Replaces the Research tab in the Bastion of Blasphemies Campaign Manager.
- Discovers research topics, source rows, journal links, and Maximum RP values from the installed Bastion journals.
- Tracks per-source RP, derives topic totals, and highlights reached thresholds.
- Sends reached threshold results to chat.
- Preserves the Campaign Manager's other tabs and doubles window height only for Research.
- Supports per-world JSON overrides for labels, Where text, link targets, and Maximum RP.
- Migrates existing Bastion research progress once into the module's own world setting.
