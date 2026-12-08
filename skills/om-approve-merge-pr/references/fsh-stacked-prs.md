# Stacked PRs: restack after the parent squash-merges (FSH fork)

A squash merge lands the parent PR as one new commit, while a PR stacked on it (its child)
still carries the parent's original commits. Left alone, the child conflicts with the base
wherever it edited the parent's lines, and its commit list still shows the parent's commits, so
anything that reads commits (changelog or release-note generators, commit-message checks)
counts them again. Merging the base into the child does not help: it keeps those commits, and
that is what the `mergeable == "CONFLICTING"` route in step 1 would do. Replay only the child's
own commits instead.

## Is it stacked?

`C` is stacked on a merged parent `P` when all of these hold:

- `P` is a merged PR found one of two ways:
  - `C`'s base is `P`'s head branch (**list-prs**, merged, head = `C`'s base). That base must not
    be the configured `baseBranch` or a long-lived branch (protected, or a release or integration
    branch other PRs also target).
  - `C`'s base is `P`'s base, because the host retargeted `C` when `P`'s branch was deleted, and
    `C` names `P` ("Stacked on #P" in its body: **get-pr** that number) or `P` is among the PRs
    recently merged into that base (**list-prs**, merged, base = `C`'s base) whose head passes the
    ancestor check below.
- `P`'s head branch was deleted or still points at `P`'s final head (`headRefOid`): nothing
  landed on it after the merge.
- `git fetch origin <P baseRefName> <P headRefOid> <C headRefOid>` succeeds,
  `git merge-base --is-ancestor <P headRefOid> <C headRefOid>` holds, and
  `git merge-base --is-ancestor <P headRefOid> origin/<P baseRefName>` does not (`P` was
  squashed, not merged with its commits).

`C`'s base is an **open** PR's head branch, other than the configured `baseBranch` or a
long-lived branch: stop with "stacked on #P; land it first". Merging now would land `C` into the
parent's branch. `C`'s base is a merged PR's head branch but the checks above fail (the parent
was merged with its commits, or its branch moved after the merge): stop with "based on merged
#P's branch; retarget it by hand". Merging now would land `C` on a dead branch.

## When

- **Before merging.** Check this before step 1's `CONFLICTING` route, and skip that route for a
  stacked PR: its conflicts are the parent's commits, which the restack drops. Restack only once step 2
  has run up to the QA head check: no hard block or active `qa`, the QA gate satisfied, no live
  claim (`references/rules.md`), and every question step 2 asks (an inconsistent `skip-qa`, a
  `changes-requested` confirm) answered with a yes. A PR the skill would refuse is never
  rewritten. After the restack, wait for CI on the new head (at most `ci.maxWaitMinutes`), then
  re-read **get-pr** (`headRefOid`, `mergeable`, `mergeStateStatus`, `labels`), apply step 1's
  checks to it, and run the QA head check at the new head (`references/fsh-approval-carry.md`). The force-push
  dismisses existing approving reviews where branch protection dismisses stale ones; step 3
  submits a new one. When `C` itself lives in a fork, post the commands from "Restack one child"
  on it for its author and stop: don't merge it unrestacked.
- **After merging.** Before calling **merge-pr**, list the open PRs whose base is this PR's head
  branch (**list-prs**, open, base = `headRefName`): once the branch is deleted, GitHub retargets
  them to this PR's base and that query finds nothing. Once the merge has landed, restack each of
  them. A merge only queued to happen once checks pass has not landed: name those PRs in the
  report instead. Skip a child that carries `qa-failed`, `do-not-merge`, `blocked`, an active
  `qa`, `in-progress` or another live claim, and report it with the reason. Also skip a draft
  child and one opened by someone other than this PR's author: the approval covered this merge,
  not rewriting their branch. Post the commands from "Restack one child" on it instead.

## Restack one child

1. **get-pr** `P` for `headRefOid` (its final head) and `baseRefName` (`<base>` below). **get-pr**
   `C` for `headRefName`, `headRefOid`, `baseRefName` and whether its head branch lives in this
   repository. A head in a fork: post the commands below on `C` for its author and skip it.
2. In a temporary worktree at `C`'s head (`git worktree add --detach <tmp dir> <C headRefOid>`,
   removed when done; fetch both heads first, as in "Is it stacked?"), run
   `git fetch origin <base>`, then
   `git rebase --onto origin/<base> <P headRefOid>`. It replays only the commits after the
   parent's final head.
   A child that merged the base into itself after the parent landed
   (`git rev-list --merges <P headRefOid>..<C headRefOid>` is not empty) would replay the base's
   own commits that way and conflict on them. Start from the base instead and pick only the
   child's own commits: `git checkout --detach origin/<base>`, then
   `git cherry-pick $(git rev-list --reverse --no-merges <C headRefOid> ^<P headRefOid> ^origin/<base>)`.
3. On a conflict, run `git rebase --abort` (or `git cherry-pick --abort`) and leave `C` untouched. Don't resolve it here: hand
   it to `om-auto-fix-pr`. Before merging, that ends this run. After merging, report `C` with the
   conflicting files and go on with the next child, the follow-up and the report.
4. Verify with `git range-diff <P headRefOid>..<C headRefOid> origin/<base>..HEAD` (after a
   cherry-pick: `git range-diff origin/<base>..<C headRefOid> origin/<base>..HEAD`, where the
   parent's own commits stay unpaired on the old side and nothing else may). Every child
   commit must pair up: `=`, or `!` only where `<base>` changed the same lines after the parent
   merged. An unpaired commit or an unexplained difference: handle it as a conflict in 3.
5. If `C`'s base is still `P`'s branch (not already retargeted by the host), retarget it to `<base>` with **update-pr** (new base).
   A descriptor whose **update-pr** cannot change the base: report the retarget as a manual step.
6. Push with a lease on the head you read in 1:
   `git push --force-with-lease=refs/heads/<headRefName>:<C headRefOid> origin HEAD:refs/heads/<headRefName>`.
   This is the only force-push this skill makes. The lease makes it fail, rather than overwrite,
   when someone pushed to `C` since step 1; then re-read and start over.
7. **comment-pr** on `C`: the old and new heads, the parent it was restacked off, and the
   range-diff result. Write no `QA head:` line: the change is the same, but only a QA reviewer
   records QA heads. The next merge of `C` carries its approval across this restack per
   `references/fsh-approval-carry.md`.
8. PRs stacked on `C` still carry `C`'s old commits. Move each one that passes the skip rules
   above onto `C`'s new head the same way, keeping its base:
   `git rebase --onto <C new head> <C headRefOid>`, verified with
   `git range-diff <C headRefOid>..<its old head> <C new head>..HEAD`, pushed and commented as in
   6 and 7.

Report each restacked PR (old → new head) in the merge report, and each one you skipped with the
reason.
