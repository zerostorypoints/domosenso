# Trace home data sources

Use the operator's catalog checkout and the existing CLI environment. The command needs no service
on the home, changes no state and writes no graph to disk. From the home directory run:

```sh
uv run --project "$CATALOG" domosenso graph
uv run --project "$CATALOG" domosenso graph production --source sensor.office_particles
uv run --project "$CATALOG" domosenso graph production --max-age 900 --json
uv run --project "$CATALOG" domosenso graph --catalog --json
```

Set CATALOG to the catalog checkout. Replace production with a declared target. Use that home's
existing HA access. Without a target only local files are consulted. No checkout or tag download
is needed. Treat results as private. They include entity, area, station and device identifiers.

For a rendered installation use `domosenso graph --backup COPY --source sensor.office_particles`.
This mode follows known dashboard and Frame fields into the copied HA registry. See
[installation inspection](INSTALLATION_INSPECTION.md) for copy formats, limitations and comparisons.

* **Contracts.** The home view uses its dev renders, local version cache or exact locked Git objects.
  Missing evidence shows as unresolved or unlocked. The separate catalog view describes the CLI
  checkout. Contracts include optional features. Read the direction as consumer reads provider.
  A list of readers does not establish that they are configured or that a feature will fail.
* **Bindings.** Follow a single source to the named input paths. Home rows are declarations.
  Component paths show configured roles. A report covers typed fields and known structured
  inputs including panel channels, current plant sources, weather, meters, loads and notices.
  It does not interpret arbitrary templates, services, scripts, custom transports or dynamic discovery.
  The same source can have more than one role. Each station keeps its own channels.
  Area review means the configured role and effective HA area differ. This may be intentional.
* **Evidence.** A live read uses get_states and the entity and device registries. It never prints
  state payloads. An observed state is visible to the caller. It does not prove access by another user,
  physical accuracy, timeliness, a complete Recorder series or continuity after a sensor replacement.
  The optional age limit uses last_reported then last_updated. Choose it for the source under study.
  A door may stay closed much longer than a weather sensor's normal report interval.
  Denied registries leave areas unverified. Missing states may reflect permissions.
* **Equipment.** With the SPEC-112 home schema and appliances renderer, use the same device IDs.
  Conflicting declarations require resolution in the inputs. The renderer is authoritative.
  A device can have no state, or share a meter. Neither a typical rating nor a mode implies work.
  Older schema versions still require their original inputs. Do not copy a device list into
  an older home to use the graph.
* **Hypotheses.** Catalog effects describe quantities to investigate under the activity conditions.
  No correlation, action, alarm or inferred event is generated. A command and an observed action
  have separate meanings. Check the actual interval, equipment and location in HA.

No upgrade, data migration, restore or rollback is necessary. To compare two homes, run once
per profile. Do not join histories by an entity's spelling. For a minimal independent check
use tests/test_cli_graph.py with the bundled demo inputs and the empty-home fixture.
