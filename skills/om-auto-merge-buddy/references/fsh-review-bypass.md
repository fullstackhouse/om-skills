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

## om-auto-merge-buddy specifics

Set `PR_AUTHOR` from the PR's `author.login`. The automatic code review (signal 1) and its findings
stay mandatory for every author. With `REVIEW_BYPASS=true`:

- **Independent review:** when `automerge.requireIndependentReview` from config requires a native
  approval, the item resolves to `skipped` instead, recorded with source `reviewBypassAuthors`. An
  explicit `--require-independent-review` still requires it.
- **Host refusal:** if the host still refuses the merge for the missing review, keep the
  `waiting-human` record of `references/automerge-now.md`, but name an authorized repository
  maintainer and the merge path (the merge queue or ruleset exemption) as the next owner. Never
  request a reviewer's approval for it.
