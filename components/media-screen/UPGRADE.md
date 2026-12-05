# media-screen: upgrade notes

Newest first.

## 0.1.0

First release (SPEC-065). A home that ran a local prototype keeps its helpers' entity ids by setting
`prefix` to what it used (the helpers are `input_select.<prefix>_layout`, `_background_style`,
`input_number.<prefix>_background`, `_corner`, `input_boolean.<prefix>_grain`); remove the local
package in the same deploy. Register the two dashboards (README, setup step 3).
