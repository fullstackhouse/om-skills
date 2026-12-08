# A merge approval carries across landing work (FSH fork)

The QA head check (step 2) asks for an explicit yes whenever the head moved past the sign-off's
`QA head:`. Most such moves are the work of landing the PR: a rebase, a merge of the base
branch, a restack, a conflict fix. The user's approval to merge this PR (the request that
started this run, or their reply approving the merge) already covers that work, so don't ask
again for it. Ask only when the diff shows the PR's own behaviour changed.

## When the head moved past the QA head

1. **The old head** is the `QA head:` sha. Run `git fetch origin <base> <old head> <new head>`. When the old head cannot be
   fetched, the range cannot be established: ask, as the QA head check says.
2. **Compare the PR's own commits at both heads**, without what the base brought in:
   `git range-diff origin/<base> <old head> <new head>`. For a restack
   (`references/fsh-stacked-prs.md`), start the old range at the merged parent's head:
   `git range-diff <parent head>..<old head> origin/<base>..<new head>` (fetch `<parent head>`
   too). For merges of the base
   into the branch, also read
   `git log --first-parent --merges --remerge-diff --format=%H <new head> ^<old head> ^origin/<base>`,
   which
   shows how each merge in the range resolved its conflicts (git 2.36 or later). Judge from these
   diffs, never from commit messages.
3. **Landing work only:** post a **comment-pr** with the old and new heads, one line on what
   changed (e.g. "rebased onto `<base>`, no conflicts", or "conflict in `<file>`: kept the base's
   rename"), and the line `Merge approval carried to: <new head>`. Write no `QA head:` line:
   nobody re-tested this head. Then finish step 2 and go on to step 3 on the original approval.

Landing work, measured from the old head of step 1: commits that pair up as `=`; `!` pairs
whose differences come from the base (an import the base renamed, lines the base moved); dropped
commits whose content the base already holds (a squash-merged parent's); merges of the base whose
conflict resolutions keep both sides' changes, combined mechanically (adjacent edits, renames,
imports, formatting). Everything else is new behaviour: any commit in the new range without such
a partner, however early it was pushed; any resolution that writes new logic to reconcile the two
sides; and any resolution that keeps one side and drops the other's change, unless the dropped
change survives elsewhere in the result or is only formatting.

## Still stop

Carrying the approval answers only the QA head check's question. Every other gate in steps 1–4
applies at the new head, as written there: re-read the labels (`qa-failed`, `do-not-merge`,
`blocked`, an active `qa`, the QA gate label without `qa-approved`), confirm a `changes-requested`
label as step 2 says, and merge only on genuinely green required checks. Also stop and ask when:

- the approval asked to be told about new changes ("merge, but ask me if anything changes") and
  the head moved after it;
- the range-diff shows new behaviour, or the range cannot be established.

A `Merge approval carried to:` comment records a past approval; it never approves a later run on
its own. Each run still starts from the user's own request.
