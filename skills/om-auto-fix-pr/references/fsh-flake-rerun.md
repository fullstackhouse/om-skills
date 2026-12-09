# A suspected flake gets one rerun

A failing check is a **suspected flake** when the failure is unrelated to the diff,
timing-dependent, or historically intermittent. Suspicion buys exactly one retry:

1. **rerun-failed** once, before touching any code.
2. **Passes on rerun** → a confirmed flake. Change no code for it; file the follow-up
   (test name, failure signature, run link, rerun evidence) per `references/stabilize-ci.md`.
3. **Fails again with the same failure** — same job and test, same first real error from
   **get-run-failed-logs** — → it is **not a flake**. Do not rerun it again; diagnose it as a
   real code bug or a test bug and fix the root cause.
4. **rerun-failed prints `RERUN_UNAVAILABLE <link>`** → not a second failure. Record an
   unconfirmed flake with the link, change no code, and leave the re-run to a human (the
   remaining blocker if the check gates the merge).

**Never go green by papering over.** Weakening or deleting an assertion, skipping or
quarantining the test, disabling the check, adding automatic retries, or raising a timeout to
hide a race are all forbidden — a repo-local override cannot relax this. A test made
deterministic (waiting on the real condition instead of a sleep) is a fix, not papering over.
