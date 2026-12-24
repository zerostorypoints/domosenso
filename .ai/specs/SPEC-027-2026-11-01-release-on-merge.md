# SPEC-027: Tag on merge, and a website PR for every new tag

- Status: approved 2026-11-01 by the maintainer, as written; the open questions are settled below as
  the spec's defaults
- Source: the maintainer, 2026-11-01, after Ramka 0.8.0–0.9.0 and audio-sensor's SPEC-025 contract
  waited on main without a tag (ten "Unreleased" sections in Ramka's UPGRADE.md; audio-sensor's new
  entities in no tag while the released Ramka 0.9.0 consumed them). Every tag so far was made by
  hand (32 tags: 28 by one maintainer, 3 by the other, 1 by a third account); feature sessions end
  at the merge, and `docs/TEAM_WORKFLOW.md` names no release owner by default.

## Goal

A merged change reaches a tag and the website without anyone remembering to do it:

1. **Tag on merge.** When main gains a component version that has no tag (`release_status.py`
   `untagged`), a workflow tags `<id>/<version>` on that commit once its required checks have
   passed, and pushes the tag once.
2. **Website PR.** For each tag it pushed, the workflow opens a pull request that selects the tag
   on the website and makes the mechanical updates; the texts are finished on that PR by an agent
   or a maintainer, as the `domosenso-website-audit` skill describes.

What stays human: when to release and which version (the version bump is a reviewed PR), merging,
the website texts, production, flashing and a home's update.

## The decision point: the version-bump PR

- A component's `version:` in `component.yaml` changes only in a PR meant to release it: a release
  PR (as zerostorypoints/domosenso#145, #148), or a feature PR that bumps the version itself when no
  other open PR changes the same component. It carries the `## <version>` entry in the component's
  `UPGRADE.md` (required by `release.py` when the contract changed, required by this spec always).
- **Approving and merging that PR is the go-ahead to publish its tag.** AGENTS.md and
  TEAM_WORKFLOW.md say so in place of "publishing a tag needs the maintainer's go-ahead in the
  conversation"; tagging by hand stays possible and follows the same checks.
- A feature PR that does not bump leaves an "Unreleased" section, as today; the open
  `release-reminder` issue lists it until a version-bump PR merges.

## Workflow `release.yml` (new)

- **Trigger:** `workflow_run` of "Framework checks" and "Framework website" (the two checks
  `main` protection requires) completing on a push to `main`, and `workflow_dispatch` with an
  optional component id.
- **Concurrency:** one group, never cancelled: two runs never tag at once.
- **Steps:**
  1. Check out the run's `head_sha` with full history and tags; skip unless that commit is
     `origin/main`'s current head or an ancestor of it.
  2. `uv run tools/release_status.py --hold <ids> --format lines`; for each `untagged <id> <version>`:
     `uv run tools/release.py <id> --skip-checks`. The tool's CI evidence (every required check
     completed and successful for that commit, from its bound app) is the gate: while the second
     workflow is still running it fails `CI <name>: no current successful check`, and the run ends
     without a tag; the other workflow's completion runs it again.
  3. `git push origin refs/tags/<id>/<version>` for each tag made, one at a time; a push that fails
     because the tag exists on the remote is reported and not retried.
  4. For each tag pushed: `uv run tools/publish_release.py <id>` on a branch
     `release/website-<id>-<version>`, push it, open the PR (below).
  5. `gh workflow run release-reminder.yml` (a push with the workflow's token starts no other
     workflow; a dispatch does), so the reminder issue shows the new state.
- **Permissions:** `contents: write` (tags and the website branch), `pull-requests: write`,
  `actions: write` (the dispatch), `checks: read`. No other secret.
- **Holds:** one list for both workflows, `.github/release-hold` (component ids, one a line;
  today `remote-access`), replacing `HOLD` in `release-reminder.yml`.

## Tool `tools/publish_release.py <id>` (new)

Mechanical website updates for the component's newest tag, the steps the last three publications
did by hand:

- `website/content/publication.json`: the component's `version`, `tag` and full `commit`;
- `website/content/components/*.json`: every view whose `owner` is the component cites the tag's
  commit; the component's own record its `version` and `sourceCommit`;
- `website/content/devices/*.json`: a `compatibility` entry for the component names the version;
- `uv run tools/export_website.py --verify-remote`.

It changes no text. Output: one line per file changed and `ok`, or `FAIL <reason>`.

The PR it opens is titled `website: publish <id> <version>`, labelled `website-publish`, and its
body lists what is left for a person or an agent: the view conditions and setup steps against the
`## <version>` entry of UPGRADE.md (quoted), a journal article if the release is worth one, the e2e
counts, the audit note, the post-merge live checks and the sitemap resubmission. A reviewer is
requested from `CODEOWNERS` if the repository has one; the workflow names nobody.

## GitHub settings (a maintainer applies them; the workflow cannot)

- A tag ruleset on `*/*`: no update, no deletion, for everyone, no bypass. Creation allowed.
- Branch protection of `main` unchanged; the website PR needs the same approval as any PR.

## Compatibility

- Unchanged: the tag scheme `<component>/<version>` (FROZEN), `release.py`'s command line and
  output, `release_status.py`'s, the lock.
- Changed agent rules: AGENTS.md "Boundaries" and "Main, tags and pull requests", TEAM_WORKFLOW.md
  "Roles and decisions" and "Release, then home adoption", the reminder issue's text, the
  `domosenso-website-audit` skill (it starts from the bot's PR when there is one).
- A home: nothing. It still adopts a tag with `domosenso update`, on its own staging.

## Tests

- `tests/test_publish_release.py`: on a fixture website tree, the four file kinds change as listed,
  texts never; a component without views or devices; a tag not on the remote fails.
- `tests/test_release_workflow.py`: the workflow's YAML: its triggers, concurrency, permissions,
  that it reads `.github/release-hold`, that it never pushes a branch named `main` and never passes
  `--force` or `-f` to git.
- A dry run: `workflow_dispatch` on a fork, or `act`, with a fixture component bumped.
- `tools/check-all.sh`.

## Out of scope

- Bumping versions automatically or choosing semver from the diff.
- Merging the website PR, writing journal articles, live verification and the sitemap resubmission
  (the Search Console and Bing accounts are a maintainer's).
- Releasing from a feature branch.

## Open questions, settled by the approval

The maintainer approved the spec as written, so each question keeps the behaviour the sections above
describe: (1) a feature PR may bump its own version; (2) one website PR per tag; (3) a release waits
for the required checks only, not `demo`; (4) no reviewer is named by the workflow.


1. **A feature PR that bumps its own version** (allowed above) can collide with another open PR on
   the same component; the second to merge then needs a rebase and a new number. Acceptable, or
   should a bump always be its own release PR?
2. **One tag, several components.** A version-bump PR that bumps two components gets two tags and
   two website PRs. One combined website PR may read better (as #137 did for three); inference: the
   mechanical part is per component, the article is shared, so one PR per run is the alternative.
3. **The `demo` check.** It is not required by `main` protection, so `release.py` does not wait for
   it. Verified: required checks are `framework` and `website` (2026-11-01). Should a release wait
   for `demo` when the PR carried `run-demo`?
4. **CODEOWNERS at initial rollout.** There was no file at the time. See the
   [agent workflow](../../docs/AGENT_WORKFLOW.md) for current reviewer policy.

## Amendment 1 (2026-11-01, found while building)

- **The full gate, not `--skip-checks`.** `release.py --skip-checks` reads main's required checks
  (`GET /repos/{owner}/{repo}/branches/main/protection/required_status_checks`), which needs the
  repository permission "Administration: read" (GitHub's table of fine-grained permissions); the
  workflow's token cannot hold it, and the spec allows no other secret. The workflow therefore runs
  `release.py <id>` with its full local gate (`check-all`), the evidence a local release uses.
- **One trigger.** With the gate inside the job, the workflow waits only for "Framework website"
  (the required check that `check-all` does not cover: lint, typecheck, build, e2e) to pass on the
  merged commit; "Framework checks" is repeated by the gate. A run takes the gate's time
  (about 20 minutes) per component it tags.

## Amendment 2 (2026-11-02, the maintainer): one website PR per run

Settles open question 2 the other way. #175 raised thirteen versions in one merge for one shared
change (assistant metadata); the workflow opened eleven website PRs (#176–#184, #186, #187) that
each changed `publication.json` and the generated content, so each conflicted with the next after
the first merge, and each asked for the same texts and its own audit note. The maintainer chose one
combined PR (2026-11-02) and asked for the workflow to do that from now on.

- The tag loop is unchanged: `release.py <id>` and one push per untagged component.
- Then, for the tags pushed in the run, one branch from the merged commit: one tag keeps
  `release/website-<id>-<version>` and the title `website: publish <id> <version>`; several get
  `release/website-<short sha>` and `website: publish <n> releases from <short sha>`.
- `publish_release.py <id> --no-export` for each tag on that branch, then one
  `export_website.py --verify-remote`, one commit, one push, one PR. A component the website does not
  list yet fails as before (`::error::`) and is left out of the PR; the others still go in.
- The body lists the tags, the checklist once (one audit note for the PR), and each component's
  `## <version>` entry of UPGRADE.md in its own collapsed section.
- Tests: `tests/test_release_workflow.py::test_one_website_pull_request_per_run`.

## Amendment 3 (2026-11-28): merge generated website publications after CI

The release App opens the website PR on the current main commit. The earlier tag is
still published from the reviewed version bump. The public PR keeps the generated
selection, pinned references and upgrade notes visible. Editorial updates go through a
reviewed PR. If the App is unconfigured, the release workflow uses its ordinary token
and publishes a PR for human approval.

The merge workflow starts when either required PR workflow succeeds or when main advances.
It verifies the latest runs of both standard workflows for the exact head SHA, associated
with a same-repository `website: publish` PR to main from the dedicated App. A reused source branch or
a PR whose target changed stays in review. In a trusted checkout
of current main it replays the existing publisher and exporter using public tags and
compares the entire generated Git tree. The branch may contain one publication commit
followed by clean merges from successive commits on main, ending at the current tip.
For an updated branch, the verifier also reproduces the original publication on its
then-current main base and each intermediate merge. If main advanced, the verifier first checks
the exact tree a clean merge from current main would produce. The App updates only that
verified PR head, and the refreshed head must pass both checks and verification again. A merge conflict, other commits, an editorial edit,
a modified executable bit, a missing tag or a failed check leaves the PR for ordinary review.
The merge request specifies the verified head. GitHub's required checks and up-to-date rule are
still enforced at merge time.

### Repository activation

1. Create a private GitHub App for website publication. Disable webhooks and install it
   only on this repository. Grant repository **Contents: read and write** and
   **Pull requests: read and write**. Create its private key.
2. Create the GitHub Actions environment `website-publish`. Under deployment branches,
   allow only the branch `main`. Store the private key as the environment secret
   `WEBSITE_PUBLISH_APP_PRIVATE_KEY`. Keep the key out of repository secrets and logs.
3. Keep the existing strict GitHub Actions checks `framework` and `website` and
   conversation resolution on main with admin enforcement. Add an active main-only
   ruleset requiring one PR approval. Add only this App to that ruleset's bypass list
   with **For pull requests only**. Preserve the live review settings, including
   stale-review dismissal, code-owner approval and last-push approval if enabled.
   Check the rule is effective for ordinary PRs before removing only the duplicate
   approval count from classic branch protection. Preserve the other live protections.
   Do not grant bypass on the CI rules. Do not grant a direct-push exception.
4. Set the repository variables `WEBSITE_PUBLISH_APP_SLUG` (without `[bot]`) and
   `WEBSITE_PUBLISH_APP_ID`. Set the ID last so the workflow starts after the secret
   and both merge rules are in place. To disable, remove the ID first. Review
   ruleset changes as a separate administrative operation.
5. On the first release verify the bot opens the PR, both jobs succeed on its head,
   the verifier matches its entire tree and the PR is merged by the App. Verify a
   regular PR still reports a required review. The normal main push runs the website
   and Search engines workflows.

## Amendment 4 (2026-12-14): a merge queue on main

Main required a branch that is up to date, `framework` takes about 25 minutes, and every release
merges a website publication. Each merge therefore sent every other open pull request back to
update its branch and wait for both checks again. A merge queue gives the same guarantee, a pull
request tested on the main it will merge into, without the author updating the branch: GitHub
builds each entry on top of main and of the entries ahead of it and merges it when `framework` and
`website` pass there.

- `check.yml` and `website.yml` also run on `merge_group`. The release preflight stays a pull
  request step: a merge group names no base branch, and the pull request already ran it.
- The queue is a separate main-only ruleset with one `merge_queue` rule and no bypass actor. The
  release App keeps its one exception, the approval, and waits in the queue like any other entry.
- The queue merges with a merge commit, the one method that keeps an integration pull request's
  child commits and a publication's verified commits. `docs/TEAM_WORKFLOW.md`'s preference for
  squash no longer applies to main.
- The merge job asks for the asynchronous merge of the verified head (`merge-async` with its `sha`)
  and succeeds when the pull request is merged or holds a queue entry at that head. What reaches
  main is then the verified head on top of the entries ahead of it, no longer the exact tree the
  verifier compared; `website` checks the export on that merge group, as it does on every push.
- The verifier's update of a stale publication head stays. With the queue it costs one more pair
  of checks; whether to drop it is left until the queue has carried a few releases.

### Activation

1. Merge this change, so both required checks answer `merge_group` on main.
2. An administrator adds the ruleset: target `refs/heads/main`, enforcement active, no bypass
   actors, rule `merge_queue` with `merge_method: MERGE`, `grouping_strategy: ALLGREEN`,
   `max_entries_to_build: 5`, `min_entries_to_merge: 1`, `max_entries_to_merge: 5`,
   `min_entries_to_merge_wait_minutes: 1`, `check_response_timeout_minutes: 60`.
3. On the first ordinary pull request verify that it enters the queue behind main without an
   update, that both checks run on the merge group and that it merges. If GitHub still asks for an
   update, turn off "require branches to be up to date" in the classic protection: the queue
   replaces it.
4. On the first release verify that the App's request puts the publication in the queue and that
   it merges. GitHub does not document which permissions the request needs; if it is refused, the
   publication stays open for a maintainer to queue, and the App's permissions are reviewed.

To turn the queue off, disable the ruleset; nothing else depends on it.

## Amendment 5 (2026-12-14): the commit's CI result is the gate again

Amendment 1 put the full local gate inside the job. It takes about 20 minutes per component, and
`release.py` refuses when `main` moves meanwhile: on 2026-12-14 three merges in a row each voided
the release of the one before.

- **The gate.** The workflow runs `release.py <id> --skip-checks --required-check NAME=APP_ID ...`.
  The required checks come from the workflow's `REQUIRED_CHECKS` instead of main's protection,
  which its token cannot read; the list must follow main's protection, and a test ties it to the
  jobs `framework` and `website`. The evidence rule is unchanged: every named check completed and
  successful, from the named App, on the commit or on the merged pull request's last commit with
  the same tree. The workflow gains `checks: read`.
- **Fallback.** When that evidence is missing (a commit that reached `main` without a tested pull
  request, or a merge whose tree differs from the tested one) the workflow runs `release.py <id>`
  with the full gate, as before.
- **A moving main.** `release.py` fetches `origin/main` itself when its tracking ref is behind the
  remote, then requires the release commit to be contained in it. A merge during the checks no
  longer voids a release; a commit outside the remote `main` is refused as before.


## Amendment 6 (2026-12-15) — evidence for scoped checks

The required framework and website jobs now select checks by change. Both must still succeed.
To reuse CI for a tag, the same commit must also carry a successful GitHub Actions check named
`full-catalog-<git-tree-id>` for the release tree. Only a full framework run produces this result.
The identical-tree rule for a merged PR from amendment 5 still applies. A skipped check, another
tree or a partial run alone leaves Release on its existing full local verification path, including
when a documentation merge triggers a pending release. See [check selection](../../docs/CHECKS.md).
