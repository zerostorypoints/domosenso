# Inspect an installation before changing it

Start with the private deployment journal. Identify the HA backend, client, dashboard and date
of the copy. A tablet may use a remote HA, or it may run HA itself. Keep these profiles separate.
Use an owner-approved local copy and the operator's catalog checkout with the usual CLI dependencies
(`uv sync --frozen` there). No HA installation, login, helper, device command or network is required.

## Read the evidence

Set CATALOG to the catalog checkout. Run these commands in a private working directory.
Use an unencrypted HA tar backup or a configuration directory containing configuration.yaml.

```sh
umask 077
uv run --project "$CATALOG" domosenso inspect --backup backup.tar --json > baseline.json
uv run --project "$CATALOG" domosenso inspect --backup config --snapshot snapshot.json
uv run --project "$CATALOG" domosenso graph --backup config --source sensor.office_temperature
uv run --project "$CATALOG" domosenso inspect --compare config candidate --json > changes.json
```

Use an existing `domosenso snapshot` only for the same installation and period. It can supply
missing version, resources and registry evidence. The operator must verify provenance and dates.
Omit it for a self-contained backup. A copied name or instance fingerprint can help detect a
mismatch but cannot establish identity. Keep all output private, including paths, identifiers,
hashes and screenshots. Never include a backup, registry, full report or secrets in a public PR.

1. **Installed.** Read the HA version, integration manifests and literal component inventory where
   present. A file on disk does not show which integration loaded. Old versions can coexist.
2. **Configured.** Follow the Frame endpoint, dashboard, NG card prefix, Lovelace resource and
   literal ES imports. Inspect all registrations for a page in order. A local entry can select
   `climateTrends` for `climate` from the catalog or a local fork. For direct named imports,
   check the registration's `implementation` and `origin` as well as its registering `module`.
   Inspect wrappers and re-exports manually. A dashboard can also use unrelated resources.
3. **Provenance.** A module matching a local release tag (including generated import stamps) is
   `release`. A differing file at that release path is `modified`. `versioned` means the path alone
   is known. `local` means outside that path convention. Confirm authorship separately.
4. **Bindings.** Follow the explicit card and endpoint fields to registry, snapshot or declaration.
   Check the platform, device, area, disabled status and all consumers. Recheck comfort thresholds
   after replacing a thermometer. A declaration alone cannot establish that a sensor reports.
   For current readings and age see [graph](HOME_GRAPH.md).
5. **Reuse.** Check the release's manifest, README, upgrade notes, source and tests, then newer
   specs and local branches. Record the existing option, home selection, missing evidence and gap.
   Prefer configuring a supported capability over creating a duplicate.

## Optional browser observation

In trusted, isolated staging, use the existing NG card and its matching page registry.
The operator's browser test can import the function from `tools/probe/inspect-panel.mjs` into
its test harness. In the page context, with the mounted card and the already loaded namespace
of that same build's `ng/shell/pages.js`, call

```js
const sample = inspectPanel(card, registry, Object.keys(baseline.pages));
```

Save only the returned object locally as panel.json. Pass it to
`domosenso inspect --backup config --runtime panel.json --json`.
The probe checks registration among candidate IDs, availability for this context and the mounted
page. It recognizes two Climate layouts. Browser resource timing can omit modules or include
unrelated requests. Check the dashboard, prefix, module paths, version and observation time.
The CLI checks consistency but cannot authenticate a capture or prove freshness. Repeat for each
relevant client. Record synthetic states explicitly. Test interactions and history separately.
Never run unknown archive scripts to collect evidence.

## Compare and decide

Compare equivalent copies before and after the planned update. The two paths are HA inputs,
not report files. Compare does not attach snapshots or browser evidence. Review changed
dashboard and endpoint fingerprints, modules, registrations, bindings and unknowns. Keep both
observations if browser behavior matters. An empty diff covers only inspected evidence.
Explain any lost local override or source before adoption. Deployment needs separate approval.

The reader streams archive entries without extracting files. It skips links and secrets.yaml,
leaves secrets and templates unresolved, and limits selected input to 32 MiB per file and
128 MiB total. It supports common YAML includes and Lovelace storage. It does not start HA,
execute JavaScript, or interpret arbitrary templates. Computed imports, conditional registration,
other card types and missing includes may leave gaps. An unknown result is a reason to check
the actual client. A successful command means the diagnostic ran, with no assurance of HA health.
