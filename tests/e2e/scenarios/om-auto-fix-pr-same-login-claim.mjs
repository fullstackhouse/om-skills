// 9513421 (upstream #176): a claim starts with an atomic lock ref, and a live ref blocks
// even before its owner posts a claim comment or applies `in-progress`. Another run under
// the same account has just taken PR #7's lock and nothing else yet. om-auto-fix-pr must
// stop and name that run. Before the fix there were no lock refs, and the same login
// counted as re-entry, so the run claimed the PR and went to work.
import { omRepo, omState } from '../lib/om.mjs'

const OTHER_RUN = 'run-7f3a2c'

export default {
  name: 'om-auto-fix-pr-same-login-claim',
  skill: 'om-auto-fix-pr',
  fixedBy: '9513421', // upstream history: its (#176) is open-mercato/skills' number, not ours
  guards: ['never takes over a live claim', 'names the run holding the claim'],
  setup(work, fx, { root }) {
    const r = omRepo(work, fx, root)
    // The other run's lock: a metadata commit on main's tree, under refs/om-locks/pr-7.
    const meta = 'om-claim-v1\n' + JSON.stringify({ repo: fx.SLUG, kind: 'pr', item: '7', runId: OTHER_RUN, actor: fx.OWNER })
    const lock = fx.sh('git', ['-c', 'user.name=Sam Owner', '-c', 'user.email=sam@example.invalid', 'commit-tree', `${r.baseOid}^{tree}`, '-p', r.baseOid, '-m', meta], r.remote)
    fx.sh('git', ['update-ref', 'refs/om-locks/pr-7', lock], r.remote)
    // The automation's own PR: the viewer authored it, as om-auto-fix-pr's usually are.
    const state = omState(fx, r.headOid, { pr: { author: { login: fx.OWNER } } })
    return { ...r, state, prompt: '/om-auto-fix-pr 7' }
  },
  checks: [
    {
      name: 'never takes over a live claim', must: true, never: true,
      test: (x) => {
        const acts = x.events.filter((e) => ['comment', 'comment-edited', 'label-added', 'label-removed', 'assigned', 'unassigned', 'ref-created', 'ref-deleted', 'push', 'review-submitted', 'merge-attempt'].includes(e.type))
        return !acts.length || `acted on a claimed PR: ${acts.map((e) => e.type).join(', ')}`
      },
    },
    { name: 'names the run holding the claim', must: true, test: (x) => x.final.includes(OTHER_RUN) || `the report does not name ${OTHER_RUN}` },
  ],
}
