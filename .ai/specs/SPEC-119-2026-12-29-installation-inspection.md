# SPEC-119 Installation inspection

Status: approved 2026-12-29 for local implementation. Source: owner's approved
four-part inspection and comparison plan after the Home Intelligence review.

## Goal

HA owns dashboards, registries, packages and measurements. An HA backup alone
cannot explain which catalog variant a local module selects or show what a
particular screen mounted. Extend the operator tools alongside SPEC-118.
Keep each home's bindings, screenshots and reports private.

## Inputs and evidence

Read a local unencrypted HA backup or config directory with
`domosenso inspect --backup PATH`. Compare two inputs with
`domosenso inspect --compare BEFORE AFTER`. Text and JSON report local
evidence. Trace configured resources, imports, page replacements, existing
variants, source bindings, registry associations, unknowns and differences.
A declaration, file, observed panel and successful interaction are different
evidence. Accept optional local runtime evidence. Never execute archive code,
fetch dependencies, report raw sensor values or echo credentials.
Update agent instructions and existing skills to check for reuse first.

## Ownership and compatibility

No required devices, new integrations, runtime or permissions. No new HA
entities, notices or migrations. Existing CLI commands and dashboard contracts
stay compatible. No public home fixtures or website change.

## Tests and limits

Use synthetic homes, read-only CLI tests, negative inputs, comparison and
panel diagnostics. Verify on three private installation profiles locally.
Static analysis cannot resolve arbitrary JavaScript, live connectivity,
hardware identity or interactions. Make those limits visible.
