# Foundry Package Directory Submission

This checklist is for the repository owner when submitting the module to the Foundry VTT package directory. A package listing is reviewed by Foundry staff and is separate from publishing a GitHub release.

## Preliminary values

- **Package Name / ID:** `bob-research-manager`
- **Title:** Bastion of Blasphemies Research Manager
- **Author:** csagataj2
- **Repository URL:** https://github.com/csagataj2/bob-research-manager
- **Latest Manifest URL:** https://github.com/csagataj2/bob-research-manager/releases/latest/download/module.json
- **Version:** `1.2.0` (tag `v1.2.0`)
- **License:** MIT (original module code only)
- **Foundry compatibility:** minimum `14.368`, verified `14`, maximum `14`
- **Required system:** `pf2e`, minimum `8.6.1`
- **Required module:** `pf2e-bastion-of-blasphemies`, version `1.0.1`

Suggested short description:

> Unofficial companion module for Bastion of Blasphemies. Replaces the Campaign Manager's Research tab with a source-by-source research tracker that discovers sources, journal links, Maximum RP values, bonus pools, tooltips, and threshold notes from the installed Bastion journals.

## Submission notes

- The module is a compatibility add-on for owners of the official Bastion of Blasphemies module. It requires that module and does not bundle its code, journals, artwork, fonts, packs, or research data.
- It reads the installed Bastion journals at runtime. The public repository contains no Bastion data; the author's local world overrides are excluded under `private/` and by `.gitignore`.
- The title and description identify it as an unofficial companion and do not claim endorsement by Paizo Inc. or Foundry Gaming LLC.
- If Foundry review asks for clarification on naming or the runtime journal integration, use the statement above and the compatibility/requirement fields in `module.json`.

## Steps

1. Create a Foundry account or sign in, then open the package submission form:
   https://foundryvtt.com/packages/submit
2. Submit the package using the preliminary values above and a link to the GitHub release manifest:
   https://github.com/csagataj2/bob-research-manager/releases/download/v1.2.0/module.json
3. After approval, open the package's page in Foundry's package management interface and copy its **Package Release Token**.
4. Add that token as a GitHub repository secret named `FOUNDRY_RELEASE_TOKEN` (Settings → Secrets and variables → Actions).
5. Future version tags (`v*`) will build `bob-research-manager.zip` and a release manifest, publish the GitHub release, and send the release to Foundry's Package Release API when the secret is present.
