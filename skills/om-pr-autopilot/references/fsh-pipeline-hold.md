# Hard pipeline holds survive automated transitions (FSH fork)

`set_pipeline_label` removes every other pipeline label. Four of them are not states an
automated run may move a PR out of, because `SDLC.md` lets only people clear them (default names;
a repository's `labels.roles` renames them, `references/fsh-label-roles.md`):

- `qa-failed` — QA failed. It stays a hard block until a human removes it, normally a QA
  reviewer after a passing re-test. A code review, an approval, a pushed fix or an automated QA
  PASS never clears it.
- `blocked`, `do-not-merge` — set and cleared by humans. Automation never sets them: a run that
  stops on a blocker leaves the PR in `changes-requested` (or keeps `review`) and reports it, so a
  later run can still move it.
- `qa` — a tester is on the PR right now.

So before **every** `set_pipeline_label` call (approve → `merge-queue`, request changes →
`changes-requested`, a red check after approval, a duplicate stop), re-read the PR's labels
with **get-pr** and run:

```bash
# $PR_JSON: get-pr {prNumber} with the labels field
# → PIPELINE_HOLD: the hold label, `none`, or `unreadable`
PIPELINE_HOLD=$(printf '%s' "${PR_JSON:-}" | jq -er \
  --arg holds "${LABEL_QA_FAILED-qa-failed} ${HOLD_LABELS-do-not-merge blocked} ${LABEL_QA_IN_PROGRESS-qa}" '
  if (.labels | type) != "array" then error("no labels") else
    [.labels[] | .name] as $l
    | first(($holds | splits(" +") | select(length > 0)) as $h | select(any($l[]; . == $h)) | $h)
      // "none"
  end' 2>/dev/null) || PIPELINE_HOLD=unreadable
```

- `none` — make the transition.
- A hold label — keep it, skip `set_pipeline_label` and remove `LABEL_ENQUEUE` if set. The submitted review still stands; only
  the pipeline label stays. Say in the report and the label-rationale comment that the hold was
  kept and who clears it (`qa-failed`: a human, after a QA re-test).
- `unreadable` — read the labels again; if they still cannot be read, skip the transition and
  report it. Never move the label on a guess.

Meta labels are unaffected: after a fix lands on a `qa-failed` PR, `needs-qa` is still re-applied
to request a QA re-test.
