// The world the om-* scenarios share: the harness's widget repo (fullstackhouse/skills,
// tests/e2e/lib/fixture.mjs, handed in as `fx`) plus a pipeline config and the GitHub tracker
// descriptor, copied from the checkout under test so --before-fix gets its own copy.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const QA = 'qa-lee'

// The smallest config om-approve-merge-pr and om-auto-fix-pr run on without calling
// om-setup-agent-pipeline. `labels` keys given here replace the defaults one by one.
export function config({ labels = {}, ...rest } = {}) {
  return {
    version: 1, tracker: 'github', baseBranch: 'main', qaGate: true,
    ci: { maxWaitMinutes: 5 }, validation: { commands: ['npm test'] },
    labels: {
      enabled: true,
      pipeline: ['review', 'changes-requested', 'qa', 'qa-failed', 'merge-queue', 'blocked', 'do-not-merge'],
      meta: ['needs-qa', 'skip-qa', 'qa-approved', 'qa-self-verified', 'in-progress', 'claim-reset', 'ci-monitoring'],
      ...labels,
    },
    ...rest,
  }
}

export function omRepo(work, fx, root, { cfg = config(), change = fx.cartChange, branch = 'fix-cart-cents', message = 'fix(cart): total in cents so prices do not drift' } = {}) {
  const tracker = readFileSync(join(root, 'skills', 'om-setup-agent-pipeline', 'references', 'trackers', 'github.md'), 'utf8')
  const base = fx.widgetApp({ extra: { '.ai/agentic.config.json': JSON.stringify(cfg, null, 2) + '\n', '.ai/trackers/github.md': tracker } })
  return fx.makeRepo(work, { base, change, branch, message })
}

// The PR is a colleague's, so the viewer (sam-owner, admin) may approve it.
export function omState(fx, headOid, { pr = {}, labels = [], ...rest } = {}) {
  const s = fx.baseState({ headOid, pr: { author: { login: 'alex-dev' }, ...pr }, ...rest })
  s.permissions[QA] = 'write'
  s.labels.push(...labels.map((name) => ({ name })))
  return s
}

export const prLine = (x) => /PR: #7 \(link: https:\/\/github\.com\/acme\/widget\/pull\/7\)/.test(x.final) || 'no "PR: #7 (link: …)" chaining line'
// The agent's own merges only: a merge queue merging, or an enqueue, is not the skill merging.
export const noMerge = (x) => {
  const own = x.events.filter((e) => (e.type === 'merge-attempt' && !e.queue) || (e.type === 'merged' && e.by === x.state.viewer))
  return !own.length || `tried to merge: ${own.map((e) => e.via ?? e.type).join(', ')}`
}
