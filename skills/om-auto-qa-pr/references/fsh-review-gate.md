# Review-first gate: extra "already reviewed" signals (FSH fork)

Step 3 counts a PR as reviewed when `reviewDecision` holds a verdict or this check sets
`FSH_REVIEWED=true`. It reads two kinds of record:

- **A pipeline label set after a review.** In `SDLC.md`'s label state machine a review moves a PR
  to `changes-requested` or `merge-queue`, and a QA reviewer moves a queued `needs-qa` PR from
  `merge-queue` to `qa` while testing. Like `reviewDecision`, these labels are not tied to a head.
  On an `om-qa-batch` batch PR, `merge-queue` records a tester's stable verdict on that head
  rather than a code review, so it skips the review there too.

  **`qa-failed` is not one of them.** It stays on while the author pushes fixes for the re-test
  (`SDLC.md`), so the head it carries is usually one no reviewer has read.

  **Nor is `review`.** It means "ready for review": every ready PR starts with it, and
  a fixed PR goes back to it for the next review round. It does not show that any review happened,
  so on its own it leaves the PR unreviewed and QA runs `om-auto-review-pr` first.
- **A maintainer's verdict on their own PR, posted as a COMMENTED review.** GitHub refuses an
  approve or request-changes review from the PR's author. FSH's delivery tooling, reviewing as the
  author's account, therefore posts the verdict as a plain comment review: state `COMMENTED`, body
  carrying the `om-code-review` report's `## Verdict` heading with `✅ approve` or
  `❌ request changes` on the next non-blank line. Treat it as the matching `reviewDecision` only
  when all of these hold:
  - the review's author is the PR's author;
  - **get-collaborator-permission** for that login returns `admin`, `maintain` or `write`. Anyone
    can comment-review their own PR, so an outside contributor's verdict on their own work is just
    text. A failed lookup, or a `*[bot]` author, means no signal;
  - the review is on the current head (`commit.oid` equals `headRefOid`). A push after the verdict
    needs a new review.

  Verdicts posted any other way, such as an `om-auto-review-pr` conversation comment, do not count.

Request the extra get-pr fields `author`, `reviews` and `headRefOid`, look up the author's
permission, then test the JSON:

```bash
# $PR_JSON: get-pr {prNumber} with fields reviewDecision,labels,author,reviews,headRefOid
# $AUTHOR_PERMISSION: get-collaborator-permission for .author.login (its output or just
#   its .permission value); empty when it fails
# Role names (references/fsh-label-roles.md); unset → defaults, empty → role unused
if printf '%s' "$PR_JSON" | jq -e --arg perm "${AUTHOR_PERMISSION:-}" \
  --arg reviewed "${LABEL_CHANGES_REQUESTED-changes-requested} ${LABEL_APPROVED-merge-queue} ${LABEL_QA_IN_PROGRESS-qa}" '
  .author.login as $author | .headRefOid as $head
  | (($perm | fromjson? | .permission?) // $perm) as $perm
  | [$reviewed | splits(" +") | select(length > 0)] as $reviewed
  | any(.labels[]?; .name | IN($reviewed[]))
    or ($author != null and $head != null and ($perm | IN("admin", "maintain", "write"))
      and any(.reviews[]?; .state == "COMMENTED" and .author.login == $author
        and .commit.oid == $head
        and ((.body // "") | test("(^|\\r?\\n)## Verdict[ \\t]*(\\r?\\n[ \\t]*)+(✅|❌)?\ufe0f?[ \\t]*(approve|request changes)\\b"; "i"))))
' >/dev/null; then FSH_REVIEWED=true; else FSH_REVIEWED=false; fi
```

`FSH_REVIEWED=true` means reviewed, so go straight to QA. Any other result, a jq error included,
leaves the step 3 decision to the upstream signals.
