# Before/after pairs (FSH fork)

A reviewer sees what a change did only next to what was there before. So every check on a screen
that already exists on the base branch gets a **before** shot from the base, in the same run, beside
its **after** shot: same data, same steps, same crop. Required at both depths and in orchestrated
runs. Before shots are context: they never change a step's result or the verdict.

## Which checks pair

A checkpoint pairs when the base can reach the same state with the same steps, or with the base's
own control for the same result (a checkbox where the change adds a menu item). One pair per
checkpoint that shows the changed behaviour; none for perf timings or repeated attempts.

Never pair with a stand-in: another record, another screen, or the screen before an action the base
lacks. When the base cannot reach the state, publish the after shot alone, captioned
`<caption> — new in this PR`, with `"noBefore"` naming why:

- a new screen, dialog, action or menu (`noBefore: "new in this PR: task row menu"`);
- an API-only check (`noBefore: "API-only"`), with no screenshot pair at all.

## Same shot, other build

- **Crop to what changed.** A paired shot is an element screenshot (the browser descriptor's
  **screenshot** of one locator: the changed section, table, dialog or header), taken with the same
  locator, viewport, locale and role on both sides. Full-page shots are context: publish them alone.
- **Same data.** Both sides start from the same seed. Replay on the baseline every fixture and action
  step the after shot needed, writes included: the baseline is disposable. Records match by name or
  number, never by id.
- **Same build otherwise.** If the after side's data differs from that seed (a preview cloned or
  edited elsewhere), take the after crops from a second ephemeral app at the change's head too.

## The baseline: an ephemeral app at the merge-base

```bash
BASE=<--base, or the PR's baseRefName>
TIP=<step 4's headRefOid>   # local mode: TIP=HEAD
git fetch -q origin "$BASE"
MB=$(git merge-base "origin/$BASE" "$TIP")
BASE_WT=$(mktemp -d)
git worktree add --detach "$BASE_WT" "$MB"
```

Capture every after shot first. When the change's environment is local, this run started it and
`--keep-env` is not set, stop it (`om-prepare-test-env --stop`): both apps want the same ports. If
it still runs (its `test-env.json` `status` is not `stopped`), write
`noBefore: "baseline unavailable (port in use)"`. Otherwise restore dependencies in `$BASE_WT` as
`references/worktree-setup.md` does and run `om-prepare-test-env --force-rebuild` inside it (a
repo-local extension may name the repo's own command). Use the app only when its descriptor's
`startedAt` is after that boot and, where it records `builtCommit`, that equals `$MB`; otherwise
`noBefore: "baseline unavailable (stale build)"`. Its URL is the one host besides `BASE_URL` QA may
drive, for before shots only, signed in with its own descriptor's credentials.

**Teardown.** Register the baseline in step 13's trap the moment you create it: run
`om-prepare-test-env --stop` inside `$BASE_WT`, then `git worktree remove --force "$BASE_WT"`. With
`--keep-env`, do neither and print `$BASE_WT`.

## Files, publishing and the report

- Save the before crop to `$ARTIFACTS_DIR/before-<after file>` (`before-step-03-task-list.png`
  beside `step-03-task-list.png`) and check it is non-empty. Pass both to
  **attach-image-evidence**: a descriptor that pairs by name shows them as one `Before | After`
  table, or stacked when either is wider than a table column; any other shows both in order.
- `report.json`: per UI step exactly one of `"before": "<file>"` or `"noBefore": "<reason>"`;
  `environment.baseline` = `{ "baseUrl", "sha" }`, omitted when no step has a before shot.
- `report.md`: under **Verified:**, a `**Before:** {base} @ {merge-base sha}; {baseline baseUrl}`
  line, omitted when no step has a before shot; each step's evidence cell links its before shot or
  says `new in this PR` / the `noBefore` reason.
