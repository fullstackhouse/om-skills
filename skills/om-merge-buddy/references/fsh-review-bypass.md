# Review bypass authors (FSH fork)

A repository whose merge queue or ruleset lets certain authors merge without a peer review lists
their logins in `.ai/agentic.config.json` → `reviewBypassAuthors` (default `[]`: every author needs
the review, as before). On their PRs the host's `reviewDecision: REVIEW_REQUIRED`, and the
`mergeStateStatus: BLOCKED` it causes, are expected, not a blocker: never ask anyone (the user, a
reviewer, the owner) for a GitHub approval. The list waives the peer review only. The QA gate, hold
labels, red or pending required checks, conflicts and a standing `CHANGES_REQUESTED` review still
stop the merge.

`REVIEW_BYPASS_AUTHORS` is loaded in step 0. Match the PR author (`author.login`) case-insensitively:

```bash
REVIEW_BYPASS=$(jq -rn --argjson list "$REVIEW_BYPASS_AUTHORS" --arg author "$PR_AUTHOR" \
  '($author | ascii_downcase) as $a | $a != "" and any($list[]; ascii_downcase == $a)')
```

## om-merge-buddy specifics

Set `PR_AUTHOR` from each PR's `author.login` in step 1. With `REVIEW_BYPASS=true`, step 2's review
gate passes on an empty or `REVIEW_REQUIRED` review decision (never on `CHANGES_REQUESTED`), and
`mergeStateStatus: BLOCKED` alone is not a blocker: the CI, mergeability, label and QA gates are
checked on their own. Never list "missing approval" for such a PR; its next action is
`om-approve-merge-pr`.
