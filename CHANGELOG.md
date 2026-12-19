# Changelog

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
