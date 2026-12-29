---
name: audit-home
description: Audit one Domosenso installation in read-only mode, record evidence in a private local report, and prepare a restricted comparison extract for owner review. Use when an owner asks what is deployed, used, or needed after an update.
---

# Audit a home

## Agree on access

Before looking at home data, confirm the scope and the permitted local processing method with the
owner. Confirm a neutral profile code, which client types to cover, and one additional activity the
owner needs to preserve. Audit each Home Assistant backend separately and use the same profile
code for all clients of that backend. Confirm which hardware and screens are present.

Only the owner or an approved local process may inspect raw configurations, snapshots, logs and
Home Assistant responses. Never send raw evidence to an external model. Give a session with an
external model only owner-approved values from the categories below. If local processing is
unavailable, interview the owner using those categories and record the evidence gaps locally.
Never ask the owner to paste secrets or home files.

Use read-only access throughout. Do not change repositories, Home Assistant, devices or
permissions. Leave rendering, installation, restarts, disconnect tests and any other action that
would change state to a separate isolated exercise. Keep the audit and its outputs private.

## Check the installed configuration first

Within the agreed local processing boundary, follow [installation inspection](../../../docs/INSTALLATION_INSPECTION.md).
Date the copy and identify its client. Trace resources, local selections, endpoint and source bindings
before inferring missing functionality. Check the matching catalog version for an existing option.
Keep full inspection output private. Only the restricted extract below may leave the installation.

## Collect evidence

1. In the approved local environment, read the home repository's instructions and locate the
   authoritative configuration. Record the catalog revision and distinguish declarations in
   `domosenso.yaml`, versions pinned in `domosenso.lock`, and versions actually running. Confirm
   the running version and deployment with a permitted current read. Record the date and source of
   each observation. Without current confirmation, record the running version as unknown and use
   `deployed=unknown`. A denied read, a lock file or a historical report cannot establish current
   presence or absence.
2. Review the air source, its history, its thresholds, the owner's additional activity and the
   components in use. Check that readings and history belong to the same station and that gaps
   in measurements remain visible. Keep each station's channels with that station. If the owner
   confirms a sensor or channel such as IAQS is absent, mark the check for it `na`. An unverified
   absence leaves the result `unknown`. Identify which settings come from Home Assistant and
   which represent local overrides.
3. Assess the CO₂ rating, alarm and hint separately against the relevant rule version and the
   existing thresholds. Use `unknown` when the behavior cannot be safely verified. Agree on an
   observable criterion for the additional activity with the owner before assessing it. Ask
   separately how often each feature is used and whether it must be kept after an update. A
   rarely used requirement can have `use=rare` and `keep=yes`. Protect a feature from retirement
   when `keep` is `yes` or `unknown`.

## Prepare the private files

Write `report.md` in an owner-approved private directory outside Git. Record dates, declared,
locked and running versions, assignments, dependencies, overrides, evidence and its limits, owner
requirements and open questions. Omit secrets. In interview mode, keep findings to confirmed
categories and note evidence gaps.

Build `extract.csv` from scratch in that same directory using the allowed values below. Keep any
profile mapping and evidence details local. Let the owner omit any sensitive
row. An omitted row gives no evidence about need or use. Validate the entire extract before
presenting it to the owner. If local file writing is unavailable, give the owner only the
validated extract and state the limitation. The owner decides whether to hand off the extract.
Do not send or publish either file.

## Extract format v1

Use comma-separated UTF-8 CSV with this exact header and one row per unique combination of
`profile`, `client`, `feature` and `rule`. Include only the header and data rows.

```csv
profile,client,feature,rule,deployed,use,keep,evidence,result,exception,minutes
```

| Column | Allowed values and meaning |
| --- | --- |
| `profile` | `P1`, `P2`, `P3`. Agree on distinct neutral codes for backends in the comparison. |
| `client` | `web`, `frame`, `pilot`, `pocket`, `backend`, `other`. Use `backend` for screen-independent features. |
| `feature` | `air-source`, `air-history`, `co2-rating`, `co2-alarm`, `co2-hint`, `owner-task` or a public component ID listed below. Use `owner-task` for the local activity. |
| `rule` | `m0-v1`, the audit rule version for this extract. |
| `deployed` | `yes`, `no`, `unknown`. Use `unknown` without current confirmation. |
| `use` | `regular`, `rare`, `never`, `unknown`. The owner assesses frequency. |
| `keep` | `yes`, `no`, `unknown`. The owner assesses the requirement independently of frequency. |
| `evidence` | `live`, `staging`, `historical`, `config`, `owner`, `none`. Use the source that directly supports the finding, or `none` when there is no evidence. |
| `result` | `pass`, `diff`, `na`, `unknown`. Use `pass` for directly verified behavior, `diff` for a confirmed discrepancy, `na` for a check that does not apply and `unknown` for an unresolved check. |
| `exception` | `none`, `source`, `version`, `override`, `permission`, `missing`, `other`. Keep descriptions in the local report. |
| `minutes` | Non-negative whole minutes of active human work on this check, written with digits `0` through `9`, or `NA` if unmeasured. Count shared work once. |

Use this fixed v1 allowlist of public component IDs. Keep new IDs local until the comparison's
allowlist is updated and agreed.

`audio-sensor`, `awnings`, `backup`, `bermuda-presence`, `ble-reception`, `calendar`, `climate-air`,
`floorplan`, `gate-remote`, `knob`, `lights`, `live-sound`, `media-screen`, `media`, `music-bar`,
`notices`, `plants`, `pocket`, `ramka`, `remote-access`, `roon`, `screen-host`, `timers`, `watchdog`,
`weather`.

## Check before handoff

Check the full CSV manually or with an approved local tool. Verify the header, the number of
fields in every row, and each value against the allowlist. Check for duplicate keys using
`(profile, client, feature, rule)` even when the other values differ. Stop the entire handoff if
there is an extra or unknown field, an invalid value, free text, a private identifier or a
duplicate key. Correct the extract locally and recheck it in full before presenting it. Only
report automated validation if you ran it. Use `unknown` for unresolved findings, never to
disguise invalid input.
