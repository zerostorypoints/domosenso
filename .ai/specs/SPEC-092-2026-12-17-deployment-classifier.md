# SPEC-092 — Deployment classification for operators

Status: approved 2026-12-17

Source: maintainer request for proportionate HA frontend and Android client updates.

## Goal

Let operators see the scope of a change before choosing a delivery method and recovery
point. HA already checks its configuration and serves dashboards. The catalog knows its
rendered file changes, ownership record and resource reconciliation. These are shared
across installations, so classification belongs in catalog tooling and the common
Codex and Claude workflow. Each installation still selects its target and transport.

## Devices and integrations

No required hardware, new integration, firmware or HACS dependency. Use the existing
HA deployment target and checks. No device is assumed to support partial updates.

## Inputs and output

Use the computed HA Plan and the requested orphan removals (list of paths, default
empty). No new flags or home inputs. Add an advisory `data[].plan.deployment` object
to the JSON plan in both plan and apply modes. Example for a managed change to
`www/example/card.js` with complete evidence:

```json
{"class": "UI", "reasons": ["frontend_file"]}
```

Return one class and sorted unique reason codes without paths or values. Highest
applicable row wins, with reasons from all applicable changes.

| Class | Evidence |
| --- | --- |
| SYSTEM | Deletion, orphan, effective prune, unknown or unsafe path, custom integration, unverified resource, dirty or incomplete target evidence, incompatible target or inconsistent restart signal. Require review. |
| CONFIG | Known backend configuration such as configuration.yaml or package YAML, including generated changes. Also use for a deployment record update alone. |
| UI | Only managed static files or dashboard YAML and supported local Lovelace resource creates or updates. Verify local destination against the plan record and check the previous URL on updates. |
| NONE | No effective writes, including no change of deployment record. Ignore kept files and unwanted resources left alone. |

## Shared operator rules

- Inspect the actual plan for each HA. Missing evidence or unsupported actions require
  review. The class grants no permission. Keep confirmation, preflight, backups,
  rollback and health checks. A file update may use the existing bounded backup.
  A configuration restore is always SYSTEM, even for a UI payload. Keep the full
  recovery point where required. No new lightweight transport in this change.
- APP is a separate operator decision for an Android client update. It needs no HA plan
  or HA backup by itself. For a combined change assess both deliveries independently.
  Verify the actual connected HA and the client. Never infer the host from the build.
- Play and locally distributed clients must work with same-device or LAN HA. Leave all
  runtime logic in its owning product. No CLI, ADB, agent, special server or deployment
  privileges required to use the app.

## Ownership and compatibility

Catalog tooling owns the additive JSON field and common agent instructions. No entity
provided or consumed, generated home artifact, notice or runtime change. No migration,
component version bump, compatibility bridge or component UPGRADE entry. Preserve
text output, plan hash, exit codes, restart and apply semantics.

## Tests and limits

Fail first on missing assessment in unit and CLI tests. Cover precedence, unsafe paths,
resources, incomplete checks, record-only, no-op, unchanged hash, plan and apply.
Verify the shared rules in both agent workflows and a fresh home template. No rendered
screen, HA runtime, ESPHome or demo change. Device acceptance, asset transfer, retention,
backup deletion and changes to reload behavior are separate work.
