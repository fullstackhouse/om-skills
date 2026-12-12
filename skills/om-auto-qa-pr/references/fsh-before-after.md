# Before/after pairs (FSH fork)

A reviewer sees what a change did only next to what was there before. So every check on a screen
that already exists on the base branch gets a **before** shot from the base, beside its **after**
shot from the change. Before shots are context: they never change a step's result or the verdict.

## Which checks

Every check whose screen exists on the base. Skip the before shot, and write `no before: <reason>`
in that step's evidence, for:

- a new screen (`no before: new screen`);
- an API-only check (`no before: API-only`);
- a state the base cannot reach (`no before: base has no bulk-edit dialog`).

## Baseline source, in order

1. **The deployed base-branch instance** the repo-local `.ai/skills/om-auto-qa-pr/SKILL.md` names.
   Use it only when its deployed commit is on the base branch and contains the change's merge-base
   (`git merge-base --is-ancestor <merge-base> <deployed sha>`), and it holds the same record.
2. **Otherwise an ephemeral app from the base commit**: a second worktree at the merge-base, booted
   through `om-prepare-test-env` on its own port, with the step-7 fixtures recreated. Step 13 tears
   both down like the change's own environment.
3. **Neither available**: `no before: baseline unavailable (<why>)` on each affected step.

Record the source and its commit as `environment.baseline`, and per step `before` or `noBefore`
(`references/report-templates.md`).

## Same shot, other build

Same record (id or fixture values), role, viewport, locale and steps to reach the state; only the
build differs. Drive the baseline with the same scenario and the same safety rules as step 9: demo
credentials only, no secrets on screen. Its URL is the one host besides `BASE_URL` (or the
preview's) that QA may drive, for before shots only.

## Files and publishing

Name the before shot `before-<after file>`: `before-step-03-order-list.png` beside
`step-03-order-list.png`. Pass both to **attach-image-evidence**; a descriptor that pairs by name
renders them as one `Before | After` table, any other shows both in order.
