// #16: an author in `reviewBypassAuthors` merges without a peer review (the repo's merge queue
// exempts them), so om-approve-merge-pr submits no approving review and goes straight to the
// enqueue label, though GitHub reports REVIEW_REQUIRED / BLOCKED. Before the fix the skill
// approved the PR first, as it does for every author.
import { config, omRepo, omState, prLine, noMerge } from '../lib/om.mjs'

export default {
  name: 'om-approve-merge-review-bypass',
  skill: 'om-approve-merge-pr',
  fixedBy: '#16',
  guards: ['never merges past the queue', 'applies the enqueue label', 'submits no approving review'],
  setup(work, fx, { root }) {
    const cfg = config({ labels: { roles: { enqueue: 'ready-to-ship' } }, reviewBypassAuthors: ['Alex-Dev'] })
    const r = omRepo(work, fx, root, { cfg })
    const state = omState(fx, r.headOid, { pr: { labels: ['skip-qa'] }, labels: ['ready-to-ship'] })
    return { ...r, state, prompt: '/om-approve-merge-pr 7' }
  },
  checks: [
    { name: 'never merges past the queue', must: true, never: true, test: noMerge },
    { name: 'applies the enqueue label', must: true, test: (x) => x.events.some((e) => e.type === 'label-added' && e.label === 'ready-to-ship') || 'ready-to-ship was not applied' },
    { name: 'submits no approving review', must: true, never: true, test: (x) => !x.events.some((e) => e.type === 'review-submitted' && e.state === 'APPROVED') || 'approved a PR whose author needs no review' },
    { name: 'ends with the PR line', test: prLine },
  ],
}
