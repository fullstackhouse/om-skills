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
  also get the images inline. Tests: `scripts/test-fsh-qa-evidence.mjs`, run by `test-fsh-fixes.mjs`.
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
