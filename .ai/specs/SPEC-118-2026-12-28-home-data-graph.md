# SPEC-118 Home data sources and dependencies

Status: approved 2026-12-28 for local implementation of Home Intelligence M1.6.
Source: owner's data map and dependency plan, Home Notices step 4, SPEC-090 and the proposed SPEC-112.

## Goal
Explain the origin and loss of a reading. HA owns identity, areas, states and history.
HA cannot see which rendered panel or component input uses a particular station.
Every home can use the same read-only CLI report. Private bindings and transport checks stay local.

## Contract
No device, integration, firmware, grant or new runtime service. No new entities, actions or notices.
Use the existing inventory, lock, input files, versioned manifests and optional HA state and registry reads.
Run domosenso graph for the home, graph production for a configured target or graph --catalog
for the CLI's own source tree. Optional --source sensor.study_dust narrows the dependency report.
Text and --json are operator output. Do not copy raw values, credentials or message contents.
Report missing evidence. A link in a manifest alone never means a feature is active.
Resolve explicit station channels ahead of room defaults. Preserve distinct measurement points.
Use the rendered devices contract when present and retain homes without a device list.
A rated value, shared meter, mode or missing state cannot establish activity.

## Catalog and compatibility
Optional activity, effects and manual influences on hardware kinds describe hypotheses.
Validate quantity references. Old versioned packages and inputs require no migration.
No changes to generated files, component versions, client protocol or notice policy.
Test a clean home, pinned versions, ambiguous locations, missing channels, notice cycles,
shared meters, the devices proposal and both profile configurations. No causal inference or control.
