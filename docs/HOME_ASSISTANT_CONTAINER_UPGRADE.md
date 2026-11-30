# Upgrade Home Assistant Container

Use this playbook to change the Home Assistant Core image in a Docker or Docker Compose
installation. Use the installation's own runbook for commands, host and volume paths, database
backup tools, credentials, approval, and retention. Keep evidence and recovery data in private
storage. The [Home Assistant Container documentation](https://www.home-assistant.io/common-tasks/container/#update)
covers image replacement and version-specific installation.

## Identify the target and record a baseline

1. Confirm the running Core version and the affected clients. Record the current image ID or
   digest and the exact target image version and digest. Check the release notes across the full
   version gap and the compatibility of installed custom integrations. Identify any other
   Home Assistant instance that provides the same functions for the installation.
2. Record enough of the current deployment to recreate it with the same persistent storage,
   network, device access, environment, restart policy, and logging. For Compose, keep the
   effective service definition and its inputs. Keep sensitive values outside shared logs.
3. Capture the current state of required integrations, entities, automations, and dashboards.
   Pick representative live readings and a known Recorder history query from before the upgrade.
   Record existing errors and unavailable entities. Identify required acceptance checks, the
   startup and acceptance deadlines, and the conditions for recovery or rollback. For a
   DomoSenso home, use `domosenso snapshot` with the verified target and a private output file.

## Test the candidate on staging

Start the exact candidate image with an isolated configuration and representative fixtures.
Run `check_config` and read its output. Check for rejected packages and automation-blueprint
errors as well as the exit code. Boot the candidate and verify that its API and frontend respond
and that the relevant fixtures load. Exercise any applicable migration with a disposable copy
or test fixture. Keep staging unable to issue commands to production devices or services.

Record integrations and behavior that depend on access unavailable to staging. Use those cases
to define production acceptance checks. Review the image, changes, expected outage, rollback
point, and acceptance checks with the owner under the installation's approval rules.

## Verify a recovery point before starting the new image

Reserve the old image by its exact identity and keep the previous container or its verified
definition. Create a fresh, consistent backup under the running version as close to cutover
as the installation permits. If taking a cold copy, stop the old container gracefully first
and keep it available to restart with its original data.

- Confirm that the new artifact exists in the expected location, was created for this
  cutover, and can be read. Check the configuration and registries, including `.storage`,
  and the Recorder database or its matching external backup. Record the creation time,
  version, location, and integrity evidence.
- For SQLite, use Home Assistant's backup including history or a consistent stopped copy.
  In isolation, open the existing restored database read-only and check its integrity, for
  example with `PRAGMA quick_check`. For an external Recorder database, create and verify a
  separate database-native backup. Align it with the configuration backup at a common recovery
  point and verify that both can be restored together under the old version. For either backend,
  confirm that the restored Recorder returns the known history sample from the baseline.
- Rehearse reading or extracting the backup to an isolated location. For an encrypted
  Home Assistant backup, verify access to the backup emergency kit and that the restore
  workflow can open the archive. Keep the backup and recovery instructions accessible
  outside any directory that will be replaced, migrated, or removed.

**The backup artifact and restore check must pass before the candidate can access the live
configuration or Recorder database.**
A command can exit successfully without creating an archive. If the artifact is absent,
stale, incomplete, or unreadable, stop the cutover. If the old container was stopped for the
backup, start it again with its original data and confirm service recovery.
See [Home Assistant backup and restore](https://www.home-assistant.io/common-tasks/general/backups/).

## Replace the container and verify service

Within the approved window, recreate the service with the pinned image and the recorded
runtime settings. Confirm that the old and candidate processes cannot write to the same
configuration or Recorder database at the same time. Preserve the verified recovery point
through the installation's retention window.

1. Confirm the running Core version, authenticated API access, normal startup, and the log
   and Repairs status. Allow the agreed time for startup and migrations.
2. Compare required integrations and entity availability with the baseline. Read history
   from before the upgrade and check that new readings are recorded. Verify the relevant
   dashboard and controls from the actual client where authorized. Record any missing
   client or physical-device checks as unverified.
3. For a DomoSenso home, run `domosenso verify` against the private baseline in addition
   to the installation-specific checks. Repeat verification at the times specified by the
   home's runbook. Compare equivalent features on other instances and record any version
   or feature gaps.

Every required check must pass for acceptance. Diagnose failed or unverified checks within
the agreed window and scope. If a compatible integration release or retry restores the
behavior, rerun the affected checks. If any required check still fails or remains unverified
at the acceptance deadline, follow the planned rollback and the installation's approval rules.

## Roll back and close the change

Stop the candidate and preserve its configuration and Recorder data separately. Restore the
previous image together with the verified compatible configuration and database recovery
point. If the candidate already migrated persistent data, the old image needs the previous
data as well. Record the recovery point and the time range whose newer data remains in the
preserved candidate copy. Verify the restored service, critical integrations, and history
against the baseline.

Record the actual versions, acceptance or rollback results, remaining checks, and recovery
locations in the installation's rollout journal. Remove task staging resources and retain the
recovery data until the owner confirms the retention condition.
