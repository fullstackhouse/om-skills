# A merge approval carries across landing work (FSH fork)

The QA head check (step 2) asks for an explicit yes whenever the head moved past the sign-off's
`QA head:`. Most such moves are the work of landing the PR: a rebase, a merge of the base
branch, a restack, a conflict fix. The user's approval to merge this PR (the request that
started this run, or their reply approving the merge) already covers that work, so don't ask
again for it. Ask only when the diff shows the PR's own behaviour changed.

## When the head moved since the QA head or the approval

1. **Pick the old head:** the `QA head:` sha when there is one, else the head the approval was
   given for. Run `git fetch origin <base> <old head>`. When the old head cannot be fetched, the
   range cannot be established: ask, as the QA head check says.
2. **Compare the PR's own commits at both heads**, without what the base brought in:
   `git range-diff origin/<base> <old head> <new head>`. For a restack
   (`references/fsh-stacked-prs.md`), start the old range at the merged parent's head:
   `git range-diff <parent head>..<old head> origin/<base>..<new head>`. For a merge of the base
   into the branch, also read `git show --remerge-diff <merge sha>`, which shows how each conflict
   was resolved. Judge from these diffs, never from commit messages.
3. **Landing work only:** post a **comment-pr** with the old and new heads, one line on what
   changed (e.g. "rebased onto `<base>`, no conflicts", or "conflict in `<file>`: kept the base's
   rename"), and the line `Merge approval carried to: <new head>`. Write no `QA head:` line:
   nobody re-tested this head. Then go on to step 3 on the original approval.

Landing work is: commits that pair up as `=`; `!` pairs whose differences come from the base
(an import the base renamed, lines the base moved); dropped commits whose content the base
already holds (a squash-merged parent's); conflict resolutions that keep one side, or combine
both mechanically (adjacent edits, renames, imports). Everything else is new behaviour: a commit
added or changed after the approval, or a conflict resolution that writes new logic to reconcile
the two sides.

## Still stop

Carrying the approval answers only the QA head check's question. Every other gate in steps 1–4
applies at the new head: re-read the labels (`qa-failed`, `do-not-merge`, `blocked`, an active
`qa`, the QA gate label without `qa-approved`), and stop on `CHANGES_REQUESTED`, an open review
finding, or failing required checks. Also stop and ask when:

- the approval asked to be told about new changes ("merge, but ask me if anything changes") and
  the head moved after it;
- the range-diff shows new behaviour, or the range cannot be established.

A `Merge approval carried to:` comment records a past approval; it never approves a later run on
its own. Each run still starts from the user's own request.
