# Home data graph implementation plan

Approved scope in SPEC-118. Use existing Python CLI, YAML contracts and pytest.

- [x] Exercise graph command registration, offline version selection and incoming and outgoing links
  in tests/test_cli_graph.py. Implement tools/domosenso_cli/graph.py beside target_state and areas.
- [x] Use typed inputs, station overrides and the notice index. Check missing and restored readings,
  separate owners, transport, room conflicts and unmetered equipment. Test the device list with its renderer.
- [x] Check the optional hardware metadata in schemas/kind.schema.json and tools/catalog_check.py.
  Document read-only usage. Validate the catalog, CLI, a fresh home and both independent profiles.
  Verify Frame HA and native compatibility without changing their protocols.
