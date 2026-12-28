# Website audit for Android tablet requirements

[PR #589](https://github.com/zerostorypoints/domosenso/pull/589) merged into main at
`f1046607760204d93545d1271fe9e99afbc93617`. The website selects that reviewed revision
for the manual, moving the previous shared reference from `1ff34936`.

| Surface | Result |
| --- | --- |
| Guides | Add the [tablet guide](../tablet-requirements.md), an index entry and the link from Getting started. Regenerating the manual also updates existing source links, the agent prerequisites, contributing, compatibility, upgrades and the photo guide. |
| Hardware | The new guide distinguishes pilot observations from buying targets. Samsung is a setup example. The device pages keep their existing source revision. |
| Catalog and release ledger | No component selections, tags or versions change. The manual describes the framework at the selected source revision. Check the installed release before using newer photo caption options. Release publication stays separate. |
| Examples and views | No change to dashboards, device bindings or examples. |
| Journal and homepage | No article or announcement. The new guide appears in the documentation, sitemap and Markdown index. |

The export and its check passed with remote verification. The local production build
contains HTML and Markdown with the correct source link. The browser suite passed
55 tests with 7 skipped. At widths of 390 and 1440 pixels the four tables fit
within the article. The guide links from the documentation index and Getting started.

This is local verification. After deployment, check the public HTML, Markdown, source
link and sitemap. No device or Home Assistant changes are required.
