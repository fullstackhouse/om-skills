# Hard pipeline holds survive automated transitions (FSH fork)

`set_pipeline_label` removes every other pipeline label. Four of them are not states an
automated run may move a PR out of, because `SDLC.md` lets only people clear them:

- `qa-failed` — QA failed. It stays a hard block until a human removes it, or a QA re-test
  passes. A code review, an approval or a pushed fix never clears it.
- `blocked`, `do-not-merge` — set and cleared by humans.
- `qa` — a tester is on the PR right now.

So before **every** `set_pipeline_label` call (approve → `merge-queue`, request changes →
`changes-requested`, a red check after approval, a duplicate stop), re-read the PR's labels
with **get-pr** and run:

```bash
# $PR_JSON: get-pr {prNumber} with the labels field
# → PIPELINE_HOLD: the hold label, `none`, or `unreadable`
PIPELINE_HOLD=$(printf '%s' "${PR_JSON:-}" | jq -er '
  if (.labels | type) != "array" then error("no labels") else
    [.labels[] | .name] as $l
    | first(("qa-failed", "do-not-merge", "blocked", "qa") as $h | select(any($l[]; . == $h)) | $h)
      // "none"
  end' 2>/dev/null) || PIPELINE_HOLD=unreadable
```

- `none` — make the transition.
- A hold label — keep it and skip `set_pipeline_label`. The submitted review still stands; only
  the pipeline label stays. Say in the report and the label-rationale comment that the hold was
  kept and who clears it (`qa-failed`: a human, or a passing QA re-test).
- `unreadable` — read the labels again; if they still cannot be read, skip the transition and
  report it. Never move the label on a guess.

Meta labels are unaffected: `needs-qa` is still re-applied to request a QA re-test.
