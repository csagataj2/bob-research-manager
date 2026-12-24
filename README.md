# Bastion of Blasphemies Research Manager

An **unofficial companion module** for the Foundry VTT module [Pathfinder: Bastion of Blasphemies](https://foundryvtt.com/packages/pf2e-bastion-of-blasphemies).

It replaces the **Research** tab inside the existing Campaign Manager with a source-by-source research tracker:

- Discovers research topics and source links from the installed Bastion journal pages.
- Reads each source's **Maximum RP** from the journal's Research section, including topic-specific caps.
- Links topic titles and Where entries to the journal pages and their `#research` sections.
- Tracks points per source, derives topic totals from those rows, and highlights reached thresholds.
- Shows the final reward threshold as the primary topic cap, with possible RP from sources and any surplus shown separately.
- Discovers general bonus research pools from the journals, tracks optional bonus RP in a collapsible section, and limits shared bonus capacity to the final threshold.
- Shows source-rule tooltips, chapter nightmare research DCs, and threshold-based world notes as links to the installed journals.
- Keeps the **Send Results to Chat** action and its expandable result entries.
- Preserves the Campaign Manager's original height on the other three tabs and doubles it only while Research is open, including when the Campaign Manager is detached into its own window.
- Stores progress in its own world setting and imports existing Bastion research totals once on first run.
- Guides the active GM through assigning previously tracked RP to their sources at world load, without changing topic totals or thresholds.

This module does not contain Bastion module code, journal text, artwork, fonts, or packs. It reads the journals from the copy of *Bastion of Blasphemies* already installed in your world. It is not affiliated with or endorsed by Paizo Inc. or Foundry Gaming LLC.

## Screenshots

![Research tab showing per-source RP tracking, journal links, and reached thresholds](docs/images/research-panel.png)

*The Research tab with per-source RP tracking and reached thresholds.*

![Guided RP origin review wizard with unassigned RP, source capacities, and allocation inputs](docs/images/rp-origin-review.png)

*The guided GM review for assigning previously tracked RP to their sources.*

Screenshots use illustrative sample data.

## Requirements

- Foundry Virtual Tabletop 14 (minimum 14.368, verified 14)
- Pathfinder Second Edition system 8.6.1 or later
- The official `pf2e-bastion-of-blasphemies` module, version 1.0.1 verified

## Installation

Install with this manifest URL in Foundry's **Add-on Modules → Install Module** screen:

```text
https://github.com/csagataj2/bob-research-manager/releases/latest/download/module.json
```

Enable **Bastion of Blasphemies Research Manager** in your world. The original Campaign Manager launcher in the Actors directory is still used; open it and select **Research**.

## How discovery works

When the Campaign Manager renders its Research tab, the module:

1. Reads the research topic IDs and pages from the installed Bastion campaign data.
2. Parses each topic page's **Research Checks** line for source labels, links, and area/chapter references. It also uses each link's `#research` anchor.
3. Reads the linked source journal page's **Maximum RP** text. Most sources have a single cap; sources that serve several topics use their topic-specific clauses.
4. Scans the installed journals for general bonus research pools, including pages that allow research on any topic with a per-day cap or an exchange rate, and records their extracted limits, checks, and excluded topics.
5. Reads research-related chapter notes and quantitative threshold triggers to build tooltips and journal-linked world notes. Journal prose is never copied into the module.
6. Applies any world overrides, then renders the research table.

Maximum RP values follow the installed journals, which are the primary rules reference. Public overrides are not bundled with the module.

## Bonus pools, thresholds, and world notes

- Each topic header shows earned RP / final reward threshold. The header also shows the total possible from the topic's listed sources, plus a surplus badge when source totals exceed the final threshold.
- Eligible topics get a collapsible **Bonus sources** section for general research pools discovered from the journals. Bonus rows share capacity up to the final reward threshold; excluded topics are omitted.
- The bonus section opens automatically when bonus RP is recorded or when the listed topic sources cannot reach the final threshold. Bonus RP counts toward totals and threshold results normally.
- Bonus RP is stored separately from regular source rows and is never used as a target for the legacy RP origin review.
- Source rows show tooltips for shared pools and special rules. Chapter-based source rows include the research and nightmare DCs discovered from the matching journal pages.
- Threshold-based world notes appear as links to the relevant installed journal pages; reaching the threshold highlights the note.
- All names, caps, DCs, links, exclusions, and triggers are extracted at runtime from the installed campaign module. The module stores no book text or Bastion data.

## Progress and migration

Progress is stored in the world setting **Research Manager Progress**. On first run, the module reads the original Bastion campaign research setting once:

- Discovered/undiscovered state is carried over.
- Existing points are preserved as a **Previously tracked (source unspecified)** row under each topic. The original Bastion setting is not modified.
- While any preserved RP remains unassigned, the active GM receives a topic-by-topic **Where Did These RP Come From?** review at world load. The GM can also reopen it with the **Resolve RP** button in the Research toolbar or the legacy row's review button.
- Assigning RP moves it from the unassigned pool into the chosen source rows. Topic totals and reached thresholds do not change.
- **Ask Me Later** or closing the review leaves the remaining RP unassigned. The review opens again at the next world load, and the **Resolve RP** button stays visible until every preserved point has been allocated.
- If Maximum RP overrides leave less source capacity than the unassigned total, the review shows the shortfall. Assign what fits and raise the caps with overrides to resolve the remainder.

If the installed journal layout cannot be parsed, the module leaves the original Bastion Research tab untouched and shows a warning.

## Overrides

Open **Research Manager Overrides** from either:

- The sliders button in the Research tab toolbar, or
- **Game Settings → Configure Settings → Module Settings → Bastion of Blasphemies Research Manager overrides**.

Overrides are optional and stored per world. Use them to customize a source's display label, Where text, link target, or Maximum RP without changing the module or the Bastion journals. Optional bonus-pool overrides can adjust discovered bonus pool labels, links, numeric limits, or exclusions.

```json
{
  "topics": {
    "<topicId>": {
      "sources": {
        "<sourcePageId>": {
          "label": "Displayed source label",
          "where": "A1 - p. 12",
          "maxPoints": 2,
          "pageUuid": "JournalEntry.xxxxxxxxxxxxxxxx.JournalEntryPage.yyyyyyyyyyyyyyyy",
          "hash": "research"
        }
      }
    }
  },
  "bonusPools": {
    "<poolId>": {
      "label": "Displayed bonus pool label",
      "where": "Area reference",
      "maxPerDay": 3,
      "rpPerCheck": 2,
      "excludeTopics": ["<topicId>"],
      "pageUuid": "JournalEntry.xxxxxxxxxxxxxxxx.JournalEntryPage.yyyyyyyyyyyyyyyy",
      "hash": ""
    }
  }
}
```

- `topicId` is the key used in the Bastion campaign setting's `research` object.
- `sourcePageId` is the page ID from the source's **Research Checks** link (the final component of its UUID). This key is independent of the source label.
- All fields inside a source or bonus pool override are optional.
- `label` replaces the source name shown in the first column.
- `where` replaces the text shown in the Where column.
- `maxPoints` overrides the journal-derived Maximum RP and must be a whole number from 0 to 9999.
- `pageUuid` and `hash` override the journal page/anchor opened by the Where link. If only `where` is changed, the link continues to use the journal-discovered source page.
- `bonusPools` keys are the discovered pool IDs returned by `bobResearchManager.discover().bonusPools`. `maxPerDay` and `rpPerCheck` accept whole numbers from 0 to 9999; `excludeTopics` is an array of topic IDs.
- Click **Reset Overrides** to clear all overrides.

## Macro/API

The module exposes `globalThis.bobResearchManager` and `game.modules.get("bob-research-manager").api`:

```js
bobResearchManager.openSettings();
bobResearchManager.openHistoryReview();
bobResearchManager.getLegacyReview();
bobResearchManager.refresh();
bobResearchManager.discover(); // includes bonusPools, source rule metadata, and world hints
bobResearchManager.getState();
bobResearchManager.getOverrides();
await bobResearchManager.setOverrides({version: 1, topics: {}});
```

## Compatibility

Verified against Foundry Virtual Tabletop 14.369 and *Bastion of Blasphemies* 1.0.1 with PF2e. The Campaign Manager integration relies on the rendered Campaign Manager DOM and falls back to its original Research tab if that layout changes.

## Development and releases

The module is plain ES modules and Handlebars templates; no build step is required. See [CHANGELOG.md](CHANGELOG.md) for release notes and [docs/foundry-package-submission.md](docs/foundry-package-submission.md) for the Foundry package directory submission checklist.

Tagged releases are packaged by `.github/workflows/release.yml` and uploaded with the GitHub CLI.

## License

Original module code and documentation are released under the [MIT License](LICENSE). *Pathfinder*, *Bastion of Blasphemies*, and associated content remain the property of their respective rights holders. No such content is distributed in this repository.
