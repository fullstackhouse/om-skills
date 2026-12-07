# Review-first gate: extra "already reviewed" signals (FSH fork)

Step 3 counts a PR as reviewed when `reviewDecision` holds a verdict or a `review` /
`changes-requested` pipeline label is set. Two more states mean a review already happened. Without
them the gate reviews the PR a second time:

- **`merge-queue` pipeline label.** An approving review moves a PR there (`SDLC.md`), and a queued
  `needs-qa` PR waits there for QA. Only an account with triage rights can set it, so the label is
  the review's record.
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
if printf '%s' "$PR_JSON" | jq -e --arg perm "${AUTHOR_PERMISSION:-}" '
  .author.login as $author | .headRefOid as $head
  | (($perm | fromjson? | .permission?) // $perm) as $perm
  | any(.labels[]?; .name == "merge-queue")
    or ($author != null and $head != null and ($perm | IN("admin", "maintain", "write"))
      and any(.reviews[]?; .state == "COMMENTED" and .author.login == $author
        and .commit.oid == $head
        and ((.body // "") | test("(^|\\r?\\n)## Verdict[ \\t]*(\\r?\\n[ \\t]*)+(✅|❌)?\ufe0f?[ \\t]*(approve|request changes)\\b"; "i"))))
' >/dev/null; then FSH_REVIEWED=true; else FSH_REVIEWED=false; fi
```

`FSH_REVIEWED=true` means reviewed, so go straight to QA. Any other result, a jq error included,
leaves the step 3 decision to the upstream signals.
