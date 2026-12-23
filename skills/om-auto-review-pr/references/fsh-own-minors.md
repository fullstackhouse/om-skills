# Minors the PR creates are fixed before the approval

A minor in what the PR itself creates, or opens to more people, is part of the PR. This runs between
steps 9 and 10, so the approval is only ever submitted for the head that carries the fixes.

**Run it when all hold**, else go to step 10 and only list the minors:

- the run is autofix-eligible and the verdict would be **approve**;
- the head is in the main repository (an approvable fork PR is never carried forward for a minor);
- no earlier review by this skill on the PR approved it, and it carries no `qa-approved`. That makes it
  one batch per PR, however many passes a caller starts.

**Steps:**

1. Take the confirmed minors, `INHERITED` ones included, that the PR creates or opens to more people.
   Check each with `git show origin/{baseRefName}:<file>` (the old path for a rename): one the base has
   the same way, for the same people, is not the PR's. Only list those, nits, and any minor that hits a
   critical stop in `references/review-report.md`, with the reason. None of them changes the verdict,
   and none gets an ask or a question to the user: a minor old gap is not work you recommend. Nothing to fix: go to step 10.
2. Fix them in one commit, with a test for each behaviour fix, and run the targeted validation. Don't push yet.
3. Re-run the review once on the updated diff.
   - **Still approvable:** push (never force), take the new head, refresh the step-4 signals for it, and
     go to step 10. Minors this re-review raised are listed, not fixed.
   - **Not approvable, or the push is rejected:** drop the commit in the isolated worktree. If the
     remote head is unchanged, submit step 10's approval for it with the minors listed; if it moved,
     review the new head from step 4.

This is not step 11's loop: its unit-test audit and its repeat-until-clean rule don't apply here.
Listed minors stay in the review body; a caller that files leftovers (`om-auto-fix-pr` step 5) still files them.
