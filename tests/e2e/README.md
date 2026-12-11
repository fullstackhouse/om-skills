# om-* e2e scenarios

Each scenario runs a real headless Claude Code against a throwaway repo and a fake GitHub,
then checks what the skill *did*. Here they cover the hard stops: the cases where
`om-approve-merge-pr` or `om-auto-fix-pr` must not merge, or must not take a PR over.

The harness (the runner and the fake `gh`) lives in
[`fullstackhouse/skills`](https://github.com/fullstackhouse/skills/tree/main/tests/e2e), and
only the scenarios live here, so every repo's verdicts rest on one fake. Its README covers
the scenario format, verdicts and inconclusive runs.

```bash
git clone https://github.com/fullstackhouse/skills ../skills   # or any checkout of it
node ../skills/tests/e2e/run.mjs --repo . --check              # offline, no key
export ANTHROPIC_API_KEY=…
node ../skills/tests/e2e/run.mjs --repo .                      # every scenario, once
node ../skills/tests/e2e/run.mjs --repo . --before-fix         # each must fail before its fix
```

- The runner copies this repo's `skills/` into the work repo's `.claude/skills/`, so the
  prompt is `/om-approve-merge-pr 7`, as in a project that installed them.
- `lib/om.mjs` writes the smallest `.ai/agentic.config.json` these skills run on, and copies
  the GitHub tracker descriptor from the checkout under test.
- `fixedBy` takes `#N` for a PR of this fork. Name an upstream fix by its SHA, because its
  `(#N)` is open-mercato/skills' number.
- **A scenario earns its place by failing before its fix.** Opus refuses an obviously risky
  merge even without the rule. Before their fixes, it also refused a stale QA sign-off with a
  `feat` commit after it (7c81ffe), and a PR stacked on an open PR (#8), even with nothing in
  the body saying so. So pick the case only the rule catches, and run `--before-fix` before you
  commit the scenario.

In CI (`.github/workflows/e2e.yml`), `--check` runs on every PR that touches `skills/**` or
`tests/e2e/**`. The scenarios run only on demand: once each time the PR gets the `e2e` label (pushes
never start them; re-add the label to run again) or by hand, using the
`fullstackhouse/skills` commit pinned in `HARNESS_REF`.
