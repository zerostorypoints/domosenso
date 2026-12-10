# domosenso.org content audit, 8 December 2026

The production build and public `main` both pointed at
[`1ff34936`](https://github.com/zerostorypoints/domosenso/commit/1ff349361f9910171b734ac524d1a1c4e43f5c06).
All 67 URLs in the production sitemap returned 200 and pointed to themselves as canonical.
The aliases redirected to the canonical host, a missing route returned 404, and the air
guide served its Markdown alternative with a canonical link. The commercial contact link
resolved to the English site.

| Surface | Finding and action |
| --- | --- |
| Homepage | Update. In the live 1440 × 1000 and 390 × 844 viewports, the first product photo began at approximately 1450 and 2580 CSS pixels, respectively. Lead with what readers can see and control. Put a Ramka screenshot next to the introduction, followed by its CO₂ history and the Pocket phone view. Keep the agent setup path and annotated installation below. |
| Component catalog | Update. Published versions agree with the release selection, including Ramka 0.37.1, Pocket 0.4.0, Climate & air 0.3.1 and Floorplan 0.7.0. Ramka's Air card description now covers history and the Recorder requirement for event overlays. Pocket's setup text no longer gives the earlier 0.3.0 release as its install target. |
| Views and examples | Update. Three screenshots use fictional data. The two Ramka captures are from 0.33.0 and show functionality carried forward from 0.26.0, checked against the current release notes. The phone screenshot was rendered from Pocket 0.4.0 with its test fixture. Record exact commits and dimensions in `website/content/assets.json`. Floorplan currently shows an illustration. A follow-up should capture its actual released view with the fictional floor plan and compare legibility on desktop and mobile. |
| Hardware | Update the air guide. Home Assistant can discover Ruuvi Air through a Bluetooth adapter in range. A compatible proxy is useful when the host lacks coverage. The device page already gives the correct integration and conditions. Other device guides had reachable pages and pinned sources. A hardware-by-hardware validation of firmware, wiring and published photographs was outside this review. |
| Guides | Update the air guide with a screenshot, explicit configuration and history requirements, and separate explanations of CO₂ and PM2.5. Defer the general document refresh. The framework docs pin is 27 October 2026. Six of the seven allowlisted files have changed upstream, including compatibility, upgrades, getting started and Ramka's photo setup. Review changed instructions against published releases before moving the shared pin. |
| Journal | Update in local preview. The latest live article was dated 11 November 2026. The draft “A cool room can still need fresh air” adapts the Ramka CO₂ and Ruuvi Air examples and adds sourced context on cooling and ventilation. It stays a draft in the content source. Keep historical journal entries on their pinned releases. |
| Release ledger | Defer four additions with release and field evidence. `ble-reception` 0.2.0, `media-screen` 0.4.1, `music-bar` 0.1.0 and `screen-host` 0.3.0 have public tags and are absent from the website selection. The `knob` and `remote-access` development holds are tracked separately. See the [release reminder](https://github.com/zerostorypoints/domosenso/issues/380). |

## Build dependency

Next.js 16.4.2 displayed an advisory during the Node 22 build. A repeat completed the static
export. The deployed site serves static files and its configuration disables the runtime image
optimizer. Evaluate the package update separately, including the build-only dependencies that
`npm audit` also flagged. See the [Next.js 16.5.1 release](https://github.com/vercel/next.js/releases/tag/v16.5.1).

## Initial local review

Production verification in this audit applies to the existing deployment at the revision above.
The first local review covered the homepage, air guide and journal draft.

The Node 22 static build, lint, type check and 45 unit tests passed. The website exporter
matched pinned public sources, 80 website Python tests and two privacy tests passed, and
Playwright passed 53 browser tests with seven configured skips. A four-worker run produced
intermittent browser failures. The two-worker run passed without using its retries.

Checked the local homepage, air guide, Ramka, Pocket and journal draft at 1440, 390 and
320 CSS pixels without horizontal overflow. The first Ramka screenshot starts at 254 pixels
on desktop and 426 on the 390-pixel phone viewport. The production-style output excluded the
draft from the journal, feed, sitemap and agent files. The separate local export served the draft
with a review label and `noindex`.

## Pull request scope

- The homepage and Floorplan component page show the Floorplan 0.7.0 5 GHz coverage map
  rendered by Home Assistant with the repository's fictional floor plan. The Ramka floor plan
  illustration remains separately labelled for its different renderer.
- The seven framework documents use the reviewed public main revision
  `1ff349361f9910171b734ac524d1a1c4e43f5c06`. Existing device guides keep their separate source
  pin. The Atom Lite guide links to BLE reception in its Bluetooth proxy role.
- The catalog and release ledger select BLE reception 0.2.0, Media screen 0.4.1, Music bar
  0.1.0 and Screen Host 0.3.0. Each has setup steps, a fictional scenario and limits tied to
  its tagged source. The generated Ramka catalog index records the new page links. The
  release-status check reports no pending publications with the two development holds applied.
- The air-quality article is included in the journal, feed, sitemap and agent Markdown
  in the proposed build. Production publication follows the repository's PR workflow.

The proposed static export served all 72 sitemap routes. Chromium checks covered 24 pages at
desktop and phone sizes. Lint, type check, 45 website unit tests and 53 Playwright tests passed.
The Home Assistant and ESPHome checks passed in the full catalog run. The full Python rerun
passed 2,629 tests after regenerating the Ramka index.
