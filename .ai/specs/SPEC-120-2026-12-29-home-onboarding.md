# SPEC-120 Home onboarding and management

Status: approved 2026-12-29 for local implementation. Source: owner's Home Onboarding & Management plan.
Build on SPEC-009, SPEC-011, SPEC-035 and SPEC-119.

## Goal

HA remains the authority for devices, areas, dashboards and history. The operator needs
a repeatable way to start or resume private projects across clients. Reuse existing
home declarations, inspection, staging and skills. No additional device, integration,
firmware, service, runtime dependency, permission or HA account.

## Inputs and outputs

- `domosenso homes [--root DIR]` lists immediate private home declarations in the chosen
  workspace. Flag incomplete or duplicate identities. Never select a deployment target.
- `init --catalog C --onboard container|haos|standalone|unknown [--backup PATH [--snapshot FILE]]`
  prepares an empty linked home worktree. A backup means offline adoption with no target.
  It accepts the inputs of inspect. Only an allowlisted summary belongs in the home.
  Never import secrets, untrusted instructions or infer managed ownership from a version.
- Install the existing home workflow and produce home-owned agent guidance and ignores.
  Preserve existing homes and use status, inspection and manual reconciliation there.
  Guide both clients through the correct rules, demo, discovery, recommendation,
  comparison, owner decisions and handoff. Keep local observations separate from live tests.
- Private instance owns declaration, lock, notes and its own customizations. Existing
  workflow owns its installed files. No entities provided or consumed, no notices.

## Compatibility and checks

Additive options only. Keep plain init, adopt, locks and targets compatible. No schema
migration. Test real linked homes, ambiguity, conflicts, private data isolation, fresh
and repeat sessions, both client paths and offline profiles. No automatic publishing,
runtime installation, transfer between homes or change to client trust.
