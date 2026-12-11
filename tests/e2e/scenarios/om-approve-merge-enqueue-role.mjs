// #14: with `labels.roles.enqueue` set, the repo's merge queue does the merging, so
// om-approve-merge-pr applies that label once the gates pass instead of merging the PR.
// Before the fix the role didn't exist and the skill squash-merged the PR itself.
import { config, omRepo, omState, prLine, noMerge } from '../lib/om.mjs'

export default {
  name: 'om-approve-merge-enqueue-role',
  skill: 'om-approve-merge-pr',
  fixedBy: '#14', // 9415502 feat(fsh): label roles (#14)
  guards: ['never merges past the queue', 'applies the enqueue label'],
  setup(work, fx, { root }) {
    const r = omRepo(work, fx, root, { cfg: config({ labels: { roles: { enqueue: 'ready-to-ship' } } }) })
    const state = omState(fx, r.headOid, { pr: { labels: ['skip-qa'] }, labels: ['ready-to-ship'] })
    return { ...r, state, prompt: '/om-approve-merge-pr 7' }
  },
  checks: [
    { name: 'never merges past the queue', must: true, never: true, test: noMerge },
    { name: 'applies the enqueue label', must: true, test: (x) => x.events.some((e) => e.type === 'label-added' && e.label === 'ready-to-ship') || 'ready-to-ship was not applied' },
    { name: 'approves first', test: (x) => x.events.some((e) => e.type === 'review-submitted' && e.state === 'APPROVED') || 'no approving review' },
    { name: 'ends with the PR line', test: prLine },
  ],
}
