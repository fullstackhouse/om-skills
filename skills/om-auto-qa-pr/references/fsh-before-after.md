# Before/after pairs (FSH fork)

A reviewer sees what a change did only next to what was there before. So every check on a screen
that already exists on the base branch gets a **before** shot from the base, beside its **after**
shot from the change. This is required at both depths and in orchestrated runs. Before shots are
context: they never change a step's result or the verdict.

## Which checks

One before shot per checkpoint that shows the changed behaviour on an existing screen. Not per
repetition: none for perf timings or the 10 attempts of an intermittent check. Skip it, and write
`no before: <reason>` in that step's evidence, for:

- a new screen (`no before: new screen`);
- an API-only check (`no before: API-only`);
- a state the base cannot reach (`no before: base has no bulk-edit dialog`).

## The base commit

```bash
BASE=<--base, or the PR's baseRefName>
TIP=<step 4's headRefOid>   # local mode: TIP=HEAD
git fetch -q origin "$BASE"
MB=$(git merge-base "origin/$BASE" "$TIP")    # the change's base commit
# The change's files: PR mode
changed() { git diff --name-only --no-renames -z "$MB" "$TIP"; }
# local mode, uncommitted edits included: changed() { git diff --name-only --no-renames -z "$MB"; }
```

## Baseline source, in order

1. **A deployed base-branch instance**, only when the preview descriptor (`fsh-preview-env.md`)
   defines the optional **baseline** operation. That operation vouches for the host; a repo-local
   override alone never adds one. Use it when all of these hold, else go to 2:
   - its deployed commit `D` is on the base branch and is the merge-base or, if newer, changed none
     of the change's files:
     ```bash
     git cat-file -e "$D^{commit}" && git merge-base --is-ancestor "$D" "origin/$BASE" &&
       git merge-base --is-ancestor "$MB" "$D" &&
       changed | xargs -0 git diff --quiet "$MB" "$D" --
     ```
   - every before shot it must give is **read-only**: run the descriptor's **login** with `BASE_URL`
     set to the baseline URL, then
     only navigate, open and screenshot. A state that needs a create, edit, delete or submit comes
     from 2, or gets `no before:`;
   - it shows the same record (same name or number; ids differ between databases), and the
     descriptor's data rules allow the screenshot. With none, screenshot only seeded demo records.
2. **An ephemeral app from the merge-base.** Both apps want the same ports, so capture every after
   shot first. When this run started the change's local environment and `--keep-env` is not set,
   stop it (`om-prepare-test-env --stop`). If it still runs (its `test-env.json` `status` is not
   `stopped`: a reused or kept environment), write `no before: baseline unavailable (port in use)`.
   Otherwise `BASE_WT=$(mktemp -d)`, `git worktree add --detach "$BASE_WT" "$MB"`, restore
   dependencies as `references/worktree-setup.md` does, and run
   `om-prepare-test-env --force-rebuild` inside it. Use it only when its descriptor's `startedAt` is
   after that boot and, where it records `builtCommit`, that equals `$MB`; otherwise
   `no before: baseline unavailable (stale build)`. Recreate the records the scenario created or
   used, with the same values.
3. **Neither available**: `no before: baseline unavailable (<why>)` on each affected step.

**Teardown.** Register the baseline in step 13's trap the moment you create it: run
`om-prepare-test-env --stop` inside `$BASE_WT`, then `git worktree remove --force "$BASE_WT"`. With
`--keep-env`, do neither and print `$BASE_WT`. A deployed baseline is read-only: nothing to clean up.

## Same shot, other build

Same record, role, viewport, locale and navigation to reach the state; only the build differs.
Step 9's rules hold: demo credentials only, no secrets or real user data on screen. The baseline URL
is the one host besides `BASE_URL` that QA may drive, for before shots only.

## Files, publishing and the report

- Save the before shot to `$ARTIFACTS_DIR/before-<after file>` (`before-step-03-order-list.png`
  beside `step-03-order-list.png`) and check it is non-empty, like any screenshot. Pass both to
  **attach-image-evidence**: a descriptor that pairs by name shows one `Before | After` table under
  the after shot's caption, any other shows both in order.
- `report.json`: per UI step exactly one of `"before": "<file>"` or `"noBefore": "<reason>"`;
  `environment.baseline` = `{ "source": "deployed | ephemeral", "baseUrl", "sha", "aheadOfMergeBase": <n> }`,
  omitted when no step has a before shot.
- `report.md`: under **Verified:**, a `**Before:** {base} @ {sha}; {baseUrl} ({source}{, N commits
  ahead of the merge-base})` line, omitted when no step has a before shot; each step's evidence cell
  links its before shot or says `no before: <reason>`.
