# Stacked PRs: restack after the parent squash-merges (FSH fork)

A squash merge lands the parent PR as one new commit, while a PR stacked on it (its child)
still carries the parent's original commits. Left alone, the child conflicts with the base
wherever it edited the parent's lines, and its commit list still shows the parent's commits, so
anything that reads commits (changelog or release-note generators, commit-message checks)
counts them again. Merging the base into the child does not help: it keeps those commits.
Replay only the child's own commits instead.

## When

- **Before merging (step 1).** The PR's base is the branch of a merged PR, or the PR names a
  merged parent (for example "Stacked on #P" in its body) whose final head is still in its
  history (`git merge-base --is-ancestor <P headRefOid> <C headRefOid>`). Restack it, wait for
  CI on the new head, then continue with step 2. When the base is still an open PR's branch,
  stop with "stacked on #P; land it first": merging now would land it into the parent's branch.
- **After merging (step 4).** Once the merge has landed, restack every open PR whose base is
  this PR's head branch (**list-prs**, open, base = this PR's `headRefName`). A merge only queued
  to happen once checks pass has not landed: name those PRs in the report instead.

## Restack one child

`P` is the merged parent, `C` the stacked child.

1. **get-pr** `P` for `headRefOid` (its final head) and `baseRefName` (`<base>` below). **get-pr**
   `C` for `headRefName`, `headRefOid`, `baseRefName` and whether its head branch lives in this
   repository. A head in a fork: post the commands below on `C` for its author and skip it.
2. In a worktree at `C`'s head, run `git fetch origin <base>`, then
   `git rebase --onto origin/<base> <P headRefOid>`. It replays only the commits after the
   parent's final head.
3. On a conflict, run `git rebase --abort`, report the files and stop. Don't resolve it here:
   hand the PR to `om-auto-fix-pr`.
4. Verify with `git range-diff <P headRefOid>..<C headRefOid> origin/<base>..HEAD`. Every child
   commit must pair up: `=`, or `!` only where `<base>` changed the same lines after the parent
   merged. An unpaired commit or an unexplained difference: stop as in 3.
5. If `C`'s base is still `P`'s branch, retarget it to `<base>` with **update-pr** (new base).
   A descriptor whose **update-pr** cannot change the base: report the retarget as a manual step.
6. Push with a lease on the head you read in 1:
   `git push --force-with-lease=refs/heads/<headRefName>:<C headRefOid> origin HEAD:refs/heads/<headRefName>`.
   This is the only force-push this skill makes. The lease makes it fail, rather than overwrite,
   when someone pushed to `C` since step 1; then re-read and start over.
7. **comment-pr** on `C`: the old and new heads, the parent it was restacked off, and the
   range-diff result. Write no `QA head:` line: the change is the same, but only a QA reviewer
   records QA heads. The next merge of `C` carries its approval across this restack per
   `references/fsh-approval-carry.md`.

Report each restacked child (old → new head) in the merge report, and each child you skipped
with the reason.
