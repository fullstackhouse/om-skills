# Review-first gate: extra "already reviewed" signals (FSH fork)

Step 3 counts a PR as reviewed when `reviewDecision` holds a verdict or a `review` /
`changes-requested` pipeline label is set. Two more states mean a review already happened. Without
them the gate reviews the PR a second time:

- **`merge-queue` pipeline label.** An approving review moves a PR there (`SDLC.md`), and a queued
  `needs-qa` PR waits there for QA. The label is the review's record.
- **The author's own verdict, posted as a COMMENTED review.** The host refuses an approve or
  request-changes review from the PR's author, so a review run under the author's account posts
  its verdict as a plain comment review: state `COMMENTED`, written by the PR author, body carrying
  the `om-code-review` report's `## Verdict` heading with `✅ approve` or `❌ request changes` on
  the next non-blank line. Treat it as the matching `reviewDecision`. Only the author's review
  counts: anyone can comment, and a verdict heading from another account is just text.

Request the extra get-pr fields `author` and `reviews`, then test the JSON:

```bash
# $PR_JSON: get-pr {prNumber} with fields reviewDecision,labels,author,reviews
printf '%s' "$PR_JSON" | jq -e '
  .author.login as $author
  | ([.labels[]?.name] | index("merge-queue")) != null
    or any(.reviews[]?; .state == "COMMENTED" and .author.login == $author
      and ((.body // "") | test("(^|\n)## Verdict[ \t]*\r?\n+[ \t]*(✅|❌)?[ \t]*(approve|request changes)"; "i")))
' >/dev/null
```

Exit 0 means reviewed, so go straight to QA. Exit 1 leaves the step 3 decision to the upstream signals.
