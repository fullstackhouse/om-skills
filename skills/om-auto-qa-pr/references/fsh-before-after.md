# Before/after pairs (FSH fork)

A reviewer sees what a change did only next to what was there before. So every check on a screen
that already exists on the base branch gets a **before** shot from the base, in the same run, beside
its **after** shot: same data, same steps, same crop. Required at both depths and in orchestrated
runs. Before shots are context: they never change a step's result or the verdict.

## Which checks pair

A check pairs when **the same locator resolves on both builds and shows the same records**. The crop
may show a result the base reaches with its own control (the subtask list after marking a task done
by checkbox, where the change adds a menu item); it never shows the control itself. One pair per
checkpoint that shows the changed behaviour; none for perf timings or repeated attempts.

Never pair with a stand-in: another record, another screen, or the screen before an action the base
lacks. When the locator does not resolve on the base (a new screen, dialog, action or menu), publish
the after shot alone and give it the caption `<caption> — new in this PR` through
**attach-image-evidence**'s captions (`{"step-07-row-menu.png": "Task row menu — new in this PR"}`),
with `"noBefore": "new in this PR: task row menu"`. An API-only check has no screenshot:
`"noBefore": "API-only"`.

## Same shot, other build

- **Crop to what changed.** A paired shot is the browser descriptor's **screenshot** of one element
  (the changed section, table, dialog or header): same locator, viewport, locale and role on both
  sides, at the provider's default device scale (1). Name the after crop `step-NN-<slug>.png`; a
  full-page context shot of the same step is `step-NN-<slug>-page.png` and publishes alone. A
  descriptor that cannot crop (an older copy: re-sync it) yields full-page shots, which still pair,
  stacked.
- **Same data.** Both sides start from the same seed. Replay on the baseline every fixture and
  action step the after shot needed, writes included: the baseline is disposable. Records match by
  name or number, never by id.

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
repo-local extension may name the repo's own command). When either fails:
`noBefore: "baseline boot failed (<its error line>)"`. Use the app only when its descriptor's
`startedAt` is after that boot and, where it records `builtCommit`, that equals `$MB`: else
`noBefore: "baseline unavailable (stale build)"`. Sign in with its own descriptor's credentials.

**Preview mode.** The after crops come from the preview while a pair's crops show the same records
on both sides. When they don't (the preview was seeded at its first deploy, or edited since), retake
that check's after crop from a local app at the change's head: after the before shots, stop the
baseline, restore dependencies in the change's worktree as `references/worktree-setup.md` does, boot
`om-prepare-test-env --force-rebuild` there, replay the same steps, then stop it. When the restore
or boot fails: `noBefore: "head app boot failed (<its error line>)"`. Before replaying, check the
build: its descriptor's `startedAt` is after that boot and its `builtCommit` (none recorded: the
worktree's `git rev-parse HEAD`) equals `$TIP`; else
`noBefore: "head app unavailable (stale build)"`. A retake that fails, a failed replay included,
publishes the preview's after crop alone. Record `"afterSource": "local"` on each kept retake and,
when there is one, `environment.afterLocal` = `{ "baseUrl", "sha" }`.

**Other failures.** When a replayed step fails on either app, that check gets
`noBefore: "replay failed at step N"`, N being its `report.json` step; go on with the next check.
Any other failure on the way to a pair (a sign-in, the screenshot, an empty crop) gets
`noBefore: "baseline unavailable (<its error line>)"`, or on the retake
`noBefore: "head app unavailable (<its error line>)"`.

The local apps this procedure boots are the only hosts besides `BASE_URL` QA may drive, for these
crops only. Cost (assumed, not measured): one more app boot per run, two in preview mode when the
preview's data has drifted.

**Teardown.** Register each local app in step 13's trap the moment you boot it: run
`om-prepare-test-env --stop` inside its worktree, then remove `$BASE_WT` (the only worktree this
procedure creates) with `git worktree remove --force "$BASE_WT"`. With `--keep-env`, do neither and
print `$BASE_WT`.

## Report

- `report.json`: per UI step exactly one of `"before": "<file>"` or `"noBefore": "<reason>"`;
  `environment.baseline` = `{ "baseUrl", "sha" }`, omitted when no step has a before shot.
  A step with `noBefore` keeps no before shot: delete its `before-<after file>` if one was saved,
  or the helper, which pairs by file name, shows a pair the report denies.
- `report.md`: under **Verified:**, a
  `**Before:** {base} @ {merge-base sha (short)}; {baseline baseUrl}` line, omitted when no step
  has a before shot; below it an
  `**After (local):** {branch} @ {afterLocal sha (short)}; {afterLocal baseUrl}` line, omitted
  without `environment.afterLocal`; each step's evidence cell links its before shot or says
  `new in this PR` / the `noBefore` reason. `report.json` keeps full SHAs.
- Save the before crop as `$ARTIFACTS_DIR/before-<after file>` (`before-step-03-task-list.png`),
  check it is non-empty, and pass both to **attach-image-evidence**: a descriptor that pairs by name
  shows a `Before | After` table, or Before above After when either image is wider than 800 px or
  not a PNG; any other shows both in order.
