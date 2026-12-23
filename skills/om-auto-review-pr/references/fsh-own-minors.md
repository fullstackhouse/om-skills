# Minors the PR creates are fixed before the approval

A minor in what the PR itself creates, or opens to more people, is part of the PR. This runs between
steps 9 and 10, so the approval is only ever submitted for the head that carries the fixes.

**Run it when all hold**, else go to step 10 and only list the minors:

- the run is autofix-eligible, the verdict would be **approve**, and step 11 has not started (its loop
  has its own rules);
- the head is in the main repository (an approvable fork PR is never carried forward for a minor);
- one batch per PR: this run has not tried one, and no commit of the PR carries the trailer
  `Own-minors: fixed`;
- nobody's approval would go stale: no person's or earlier run's approval stands on the head, in
  whatever form it was recorded, and there is no `qa-approved`.

**Steps:**

1. Take the confirmed minors, `INHERITED` ones included, that the PR creates or opens to more people.
   Check each with `git show origin/{baseRefName}:<file>` (the old path for a rename): one the base has
   the same way, for the same people, is not the PR's. Only list those, nits, and any minor that hits a
   critical stop in `references/review-report.md`, with the reason. None of them changes the verdict or
   becomes a question to the user: a minor old gap is not work you recommend. Nothing to fix: go to step 10.
2. Fix them in one commit ending with the trailer `Own-minors: fixed`, with a test for each behaviour
   fix. Run the targeted validation, then push (never force). If the validation fails and the fix is
   not obvious, or the push is rejected, drop the commit.
3. Go back to step 2 of the skill under the same claim and review the head as it now is, keeping
   the current worktree and its cleanup record. That pass
   decides the verdict as usual: a blocker or major it finds means request changes and step 11, and
   minors it raises are listed, not fixed.

Listed minors stay in the review body, and callers still file them as they do today (`om-auto-fix-pr`
step 5, the `Deferred follow-ups` entries under `--orchestrated`).
