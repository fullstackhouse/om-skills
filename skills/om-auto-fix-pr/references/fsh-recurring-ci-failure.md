# A recurring CI failure means the diagnosis is wrong

A fix that does not change a check's failure signature did not address its cause.
Count attempts per job and failure signature (the failing step, assertion or error and
its causal frame; ignore timestamps, temporary paths and run ids).

- **Second identical failure after a targeted fix** — the diagnosis is wrong.
  Re-diagnose from scratch: re-read the failed logs, reproduce locally, and drop the
  earlier hypothesis. Do not stack another guess on top of it.
- **Third identical failure** — stop working that job. Report the stuck state: the
  job, the signature, each hypothesis tried and why it failed. Leave the PR in its
  honest state, never merge-ready.

A failure that also occurs on the base branch is out of scope: report it, never fix
unrelated base breakage from this branch.
