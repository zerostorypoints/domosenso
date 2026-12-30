# Website audit for Energy 0.14.1 and Ramka 0.80.1

Prepared on main at `81b72228` from publication PRs #601 and #603.
The inputs are the published tags at `ad56afc9` and `dc3a8242`.
Ramka 0.80.1 includes 0.80.0. The selection uses the later patch.
This combined change includes editorial updates and needs ordinary review.

| Surface | Evidence and decision |
| --- | --- |
| Catalog | Select Energy 0.14.1 and Ramka 0.80.1. The Energy manifest lists nine cards, including tariff comparison. Keep the existing field evidence and local data requirements. |
| Examples and views | Refresh owner commits. Describe parent selection and photo counts in Photos. The illustrated Energy states and the Photos slideshow still apply. A dedicated Tariff preview is deferred until a demo with hourly meter history is available. |
| Hardware | Refresh compatibility references for Ramka. No new required device or wiring change for these views. Leave the documentation pin in place. |
| Guides | Update Energy setup for the optional tariffs input and the grid counter. Include the restart and Settings reload from the Ramka upgrade notes. |
| Journal and homepage | Keep existing articles and historical references. These releases add no new field report. |
| Release ledger | Pin both public tags and their commits in publication.json. Check the release links, live routes and Search engines workflow after merge. |

Appliances 0.11.0 and energy-meter 0.6.0 were tagged alongside Energy.
Neither has a website entry in #601. First entries require their own examples,
setup instructions and editorial review. The later untagged work in #604–607
and #609 is outside this selection.
