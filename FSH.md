# Full Stack House fork

This is Full Stack House's fork of [open-mercato/skills](https://github.com/open-mercato/skills).
Every FSH repo that uses the `om-*` skills installs them from here, pinned to one commit of this repo. Before the fork, each
repo pinned upstream at a different point, or floated on upstream `main` with no review.

## What lives where

- **Here:** upstream's skills, plus FSH changes that every FSH repo wants (for example, QA against a
  deployed PR preview). This repo is **public**: no client names, hosts, users or data, and no FSH internal product
  names or plans.
- **In each repo:** its own settings. That means `.ai/agentic.config.json`, the tracker and browser
  descriptors (`.ai/trackers/`, `.ai/browsers/`), and thin repo-local overrides in
  `.ai/skills/<skill>/SKILL.md`. A repo-specific rule never comes here.
- **In the `fsh` plugin** (`fullstackhouse/skills`): FSH's own delivery skills (`fsh:deliver`,
  `fsh:review-loop`, …). They call `om-*` skills by name where useful.

## Keeping merges cheap

Upstream moves fast (about a dozen commits a week). Every FSH change is a merge conflict waiting to
happen, so:

- Prefer a new file (`references/fsh-<topic>.md`, a new script) over editing upstream lines. Where
  an upstream file must change, keep the hunk small and point to the new file.
- Keep the skills product-agnostic, as upstream's lint gate requires (`scripts/lint.sh`).
- Never open PRs, issues or comments on `open-mercato/*`. Every fix lands here; `fsh:upstream-pr`
  refuses that upstream.

## Upstream sync

`.github/workflows/fsh-upstream-sync.yml` merges `upstream/main` into `main` every Monday. A clean
merge is pushed straight to `main`. A conflict opens (or updates) an issue labelled
`upstream-sync`; resolve it by hand:

```bash
git remote add upstream https://github.com/open-mercato/skills.git   # once
git fetch upstream && git merge upstream/main   # resolve, keep FSH intent, push
```

## Consuming repos

A consumer pins this repo by commit, so a sync never changes a repo until its pin moves:

- Installers that read `.ai/skills/tiers.json`: `"external": { "source": "fullstackhouse/om-skills", "ref": "<40-char sha>" }`.
- Plain `skills` CLI: `npx skills add fullstackhouse/om-skills@<sha> --skill '<name>'`.

Bump a pin with the repo's installer (`yarn install-skills --update` where supported) and ship it
as an ordinary PR.

## FSH additions

- **QA against a deployed PR preview** (`om-auto-qa-pr`). A repo whose PRs get preview deployments
  sets `"preview": { "descriptor": ".ai/previews/<name>.md" }` in `.ai/agentic.config.json` and
  commits that descriptor. It implements **preview-url**, **wait-preview**, **login** and **roles**.
  QA then skips the local boot and drives the preview. Spec: `skills/om-auto-qa-pr/references/fsh-preview-env.md`.
- **Image evidence that renders in private repositories** (GitHub descriptor,
  **attach-image-evidence**). Images embedded in a comment only render in a public repository, so
  the operation now runs `.ai/trackers/github-qa-evidence.mjs` (shipped as
  `skills/om-setup-agent-pipeline/references/trackers/github-qa-evidence.mjs`, installed beside the
  descriptor). It writes the images and an embedding `README.md` to a history-free
  `qa-evidence-pr-<n>` branch and comments a link to it; later rounds append. Public repositories
  also get the images inline. A PR's page also becomes a `Screenshots` deployment on the PR's head
  commit (environment `screenshots/pr-<n>`), so tools that list a PR's deployments link it; a
  closed or merged PR gets none.
  Tests: `scripts/test-fsh-qa-evidence.mjs`, run by `test-fsh-fixes.mjs`.
- **Review-first gate counts every recorded review** (`om-auto-qa-pr` step 3). A PR in
  `merge-queue`, or a write-access author's own PR whose current head carries their verdict as a
  COMMENTED review (GitHub refuses approve and request-changes from the author), is already
  reviewed, so QA no longer reviews it again. So is a PR in `qa` (a QA reviewer moved it there from
  `merge-queue`). The `review` label means "ready for review", so it no longer lets QA skip the
  review, and neither does `qa-failed`, which stays on while unreviewed fixes are pushed.
  Spec: `skills/om-auto-qa-pr/references/fsh-review-gate.md`. FSH-only regression tests run from
  `scripts/test-fsh-fixes.mjs` (wired into `scripts/lint.sh`).
- **`labels.enabled: false` blocks claimed work** (every `references/rules.md` copy). The claim
  procedure verifies the `in-progress` label as its second check, so with labels off a run does
  none of the work that needs a claim. `om-close-fixed-issues` therefore closes no issue with
  labels off; it used to fall back to an assignee-only claim. The same holds in the skill-specific
  texts: automerge mode in `om-auto-fix-pr` and `om-auto-fix-issue` no longer falls back to the
  normal loop, `om-review-prs` reviews nothing, and `om-fix` no longer lets a missing
  `in-progress` label pass as a logged skip. Tests require the rule in every `rules.md` copy
  outside a fixed list of label-free skills, and never fewer than 67 copies.
- **Approval keeps `qa-failed`** (`om-auto-review-pr`, `om-auto-fix-pr`, `om-pr-autopilot`).
  `set_pipeline_label` clears every other pipeline label, so approving a PR that carried
  `qa-failed` moved it to `merge-queue` and dropped the QA failure. Before every transition these
  skills now check for a hard hold (`qa-failed`, `blocked`, `do-not-merge`, active `qa`) and keep
  it; the review itself still stands. Only a human clears `qa-failed`, normally a QA reviewer
  after a passing re-test. A run that stops on a blocker now leaves `changes-requested` instead of
  setting `blocked`, which `SDLC.md` reserves for humans.
  Spec: `references/fsh-pipeline-hold.md` in each of those skills.
- **Restack stacked PRs after a squash merge** (`om-approve-merge-pr`). A squash merge lands the
  parent as one new commit, so a PR stacked on it still carries the parent's original commits and
  conflicts with the base. Before merging such a PR, and for every open PR based on the branch it
  just merged, the skill replays only the child's own commits (`git rebase --onto`), checks them
  with `git range-diff`, retargets the base (**update-pr** now takes an optional new base) and
  pushes with `--force-with-lease`. Spec: `skills/om-approve-merge-pr/references/fsh-stacked-prs.md`.
- **A merge approval carries across landing work** (`om-approve-merge-pr`). The QA head check no
  longer asks for a new yes after a rebase, a base merge, a restack or a mechanical conflict fix:
  `git range-diff` (plus `git log --remerge-diff` for merges) must show no new behaviour, and the
  skill comments `Merge approval carried to: <sha>` without writing a `QA head:` line. Every other
  gate still applies at the new head. Spec: `skills/om-approve-merge-pr/references/fsh-approval-carry.md`.
- **How It Works diagrams in specs** (`om-spec-writing`). A spec whose change spans two or more
  modules or an external system, or adds a job, a retry or a lifecycle, carries at most three
  Mermaid diagrams (module flowchart, a sequence with failures in `alt`, a state diagram) whose
  arrows name the real commands and events. Review heuristic 11 checks it.
  Spec: `skills/om-spec-writing/references/fsh-how-it-works.md`.
- **Values the clock alone changes** (`om-code-review` heuristic 11). A stored value that goes
  stale with time alone, with nothing scheduled to rewrite it, is a major finding.
- **Instance or class** (`om-code-review` heuristic 12). A fix for one instance of a pattern that
  recurs elsewhere, or an app-code workaround for a gap a shared package owns, is a major finding
  that gives the sibling count or the owner.
- **Entrypoint lessons** (`om-prepare-test-env`). Ask once whether to run managed or boot once
  (managed when unattended); detach the long-lived owner with `nohup` plus a new session (`setsid`,
  or Perl's on macOS) and tear down its process group; verify the rebuild in before/after QA;
  make the lock a file (`owner.json`) inside the lock directory; and four smaller traps.
  Spec: `skills/om-prepare-test-env/references/fsh-entrypoint-lessons.md`.
- **Design before code** (`om-auto-create-pr` step 3). Work that changes a screen's design with no
  signed-off design covering it (an accepted `Prototype:` or `Atlas:` line in the driving spec, or an
  approved design linked from the brief) stops before the plan with `⚠ NEEDS HUMAN CONFIRMATION`,
  naming the repository's design step. Spec: `skills/om-auto-create-pr/references/fsh-design-first.md`.
- **32 KiB AGENTS.md chain budget** (`om-create-agents-md`). Every root-to-leaf `AGENTS.md` chain
  stays within Codex's default `project_doc_max_bytes`, checked after every change.
  Spec: `skills/om-create-agents-md/references/fsh-instruction-budget.md`.
- **Label names from the config** (every skill that touches labels). `labels.roles` in
  `.ai/agentic.config.json` names the repository's label for each pipeline, QA, claim, priority
  and risk role, or `null` for a role it does not use. Absent keys keep today's names, so a repository
  that does not opt in sees no change. `approved` (`merge-queue`) never merges; with `enqueue` set,
  the merge skills apply that label instead of merging. With `roles` set, **ensure-label-taxonomy**
  creates only the roles in use, `labels.category` and `labels.extra`, so a dropped label is not
  recreated. Each skill's `references/rules.md` points at its own copy of
  `references/fsh-label-roles.md`, so the default names in upstream text stay as written.
- **Authors who merge without peer review** (`om-approve-merge-pr`, `om-merge-buddy`,
  `om-auto-merge-buddy`). `reviewBypassAuthors` in `.ai/agentic.config.json` (default `[]`) lists
  the logins a repository's merge queue or ruleset exempts from review. On their PRs GitHub's
  `REVIEW_REQUIRED` / `BLOCKED` is expected: `om-approve-merge-pr` skips the approve step and goes
  straight to **merge-pr** or the `enqueue` label, `om-merge-buddy` does not report a missing
  approval, and `om-auto-merge-buddy` skips a config-required independent approval. No skill asks
  anyone for a GitHub approval on such a PR. The QA gate, holds, CI and conflicts still stop the
  merge. Spec: `references/fsh-review-bypass.md` in each of those skills.
- **Before/after screenshot pairs** (`om-auto-qa-pr`, GitHub **attach-image-evidence**). Every
  check on a screen the base branch already has gets a before shot in the same run, from an app
  booted at the merge-base with the same seed, replaying the same fixture and action steps: same
  data, same element crop, same viewport. A state the base can't reach is published alone as "new in
  this PR", never paired with a stand-in. The helper renders `before-<file>` with `<file>` as one
  `Before | After` table, or stacked when either is wider than 800 px (read from the PNG header) or
  not a PNG. The browser descriptors' **screenshot** takes an optional element to crop to. A local
  app is used only when its descriptor shows this run's boot and, where it records `builtCommit`,
  the commit it stands for: the merge-base, or the PR head for a preview-mode after retake (whose
  worktree's `HEAD` stands in when none is recorded). A step left without a before shot says why
  (`noBefore`: a failed boot, a stale build, `replay failed at step N`), and its `before-` file is
  deleted so the helper can't pair it. Spec: `skills/om-auto-qa-pr/references/fsh-before-after.md`.
- **Minors the PR creates are fixed before the approval** (`om-auto-review-pr` step 9). On an
  autofix-eligible same-repo PR about to be approved, the minors the PR creates or opens to more
  people get one batch and a review of the new head, once per PR, with no question to the user. Minors the base
  already has are only listed. Spec: `skills/om-auto-review-pr/references/fsh-own-minors.md`.
