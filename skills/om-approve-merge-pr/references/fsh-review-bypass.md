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

## om-approve-merge-pr specifics

Set `PR_AUTHOR` from step 1's `author.login`. With `REVIEW_BYPASS=true`:

- **Step 3:** skip it. Submit no approving review and ask no one for one.
- **Step 4:** go straight to the merge: apply `LABEL_ENQUEUE` when set (`references/fsh-label-roles.md`),
  else **merge-pr**, with the merge-once-checks-pass option while required checks still run.
  `REVIEW_REQUIRED` or `BLOCKED` caused by the missing review is no reason to stop.
- If the host still refuses the merge for the missing review (no merge queue, and the merge actor
  is not exempt), report the refusal and that the exemption lives in the repository's merge queue
  or ruleset. Do not turn it into a request for approval.
