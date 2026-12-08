# Entrypoint lessons (FSH fork)

Traps met while generating and repairing entrypoints. Apply them when writing the scripts
(2.3), verifying them (2.5) and repairing them (step 3). Most fail quietly: the environment looks
up, and the evidence taken from it is wrong.

## Run mode: ask once

When the repo's runner offers both a **managed** run (one command provisions an environment,
runs the tests and tears it down) and a **boot-once** mode (start an environment, then run
filtered batches against it), ask the user once, before the first run: managed per run, or boot
once and iterate. Recommend managed: it is isolated and cannot touch the developer's data.
Boot-once suits short debug loops, and its reuse is still gated by the TTL and freshness checks.
With no user to ask (an unattended run), use managed. Keep the answer for the session and record
it in the descriptor's `notes`.

## Detach the long-lived owner

A process that must outlive the up script (the repo's environment runner, the app server) needs
`nohup`, a new session and closed stdin. A trailing `&`, or `nohup` without a new session, lets a
managed shell (an agent sandbox, an IDE terminal, a CI step) kill it when the up script exits. A
child that survives, such as the app server, may keep listening after the services it needs are
gone, so a page probe passes and lies. Keep the authenticated readiness probe (contract step 3).

macOS has no `setsid` command. Fall back to Perl's POSIX module, which macOS and Linux ship. It
`exec`s in place, so `$!` still names the session leader:

```sh
# detach <command...>: start it in its own session, stdin closed, output appended to $LOG.
detach() {
  if command -v setsid >/dev/null 2>&1; then
    nohup setsid "$@" </dev/null >>"$LOG" 2>&1 &
  else
    nohup perl -MPOSIX=setsid -e 'setsid(); exec { $ARGV[0] } @ARGV or die "exec: $!\n"' "$@" </dev/null >>"$LOG" 2>&1 &
  fi
  OWNER_PID=$!
  i=0   # the new session exists only once setsid has run: poll, bounded
  until [ "$(ps -o pgid= -p "$OWNER_PID" 2>/dev/null | tr -d ' ')" = "$OWNER_PID" ]; do
    i=$((i + 1)); [ "$i" -le 50 ] || return 1; sleep 0.1
  done
}
```

Call it from the generated non-interactive `sh` script, where a background job does not lead its
own process group. It fails when the owner never leads its own group within 5 s; record the PID
beside the lock (below) once it succeeds. If the repo's runner tears the
environment down once the process that launched it exits, turn that off with the runner's own
switch: teardown is the down script's job.

Teardown signals the whole group, waits (bounded), then escalates. First confirm the group is
still this environment's: a PID file left by a crash or a reboot can name a group another
program now owns. Signal only when a process in the group (`ps -A -o pgid=,command=`, rows whose
pgid is `$OWNER_PID`) runs the recorded launch command; otherwise signal nothing, and just remove
the stale files. Use `kill -s`: dash, the
`/bin/sh` of Debian and Ubuntu, rejects `kill -TERM -- -<pgid>`, and `|| true` would hide it:

```sh
kill -s TERM -- "-$OWNER_PID" 2>/dev/null || true
# after the wait, if anything is left:
kill -s KILL -- "-$OWNER_PID" 2>/dev/null || true
```

A group outlives its leader, so signal it even when the owner itself is gone, after that same check. Only when no
process is left in the group (`kill -s 0 -- "-$OWNER_PID"` fails) but the descriptor's recorded
app port still has a listener (`lsof -t -iTCP:"$PORT" -sTCP:LISTEN`), stop that listener, and
only when its command line matches the recorded launch command. Never kill by process name.

## Before/after QA on one worktree

Pointing the same worktree at another commit and booting again can serve the previous build. The
repo's runner may reuse its own build cache or state file regardless of `--force`. The symptom is
byte-identical "before" and "after" screenshots and a `startedAt` that never moved.

- Boot the second commit with `--force-rebuild`, not `--force`.
- Verify the rebuild instead of inferring it: `startedAt` moved and `builtCommit` (below) equals
  `HEAD`. The database is new too, so rows you seeded are gone: seed again.
- Record the built commit (`git rev-parse HEAD`) in the descriptor as `builtCommit`, and force a
  rebuild whenever it differs from `HEAD` or is missing.
- To switch, run the down script and confirm the port is free. Deleting the runner's state file
  is not enough: a live owner writes it again.

## The lock and the files around it

- If the bootstrap lock **is** the `test-env.lock` directory, the `trap` that releases it also
  deletes the PID files teardown needs. This replaces the contract's `mkdir` lock: keep the
  directory (`mkdir -p`) and make the lock its `owner.json`, created atomically with
  `( set -C; printf … > "$LOCK_DIR/owner.json" )` (PowerShell:
  `[IO.File]::Open($path, 'CreateNew')`). Keep the subshell: a bare `set -C` stays on, and the
  script's later `>` writes to existing files (the descriptor, a PID file) then fail.
  Stale takeover works on that file as before (owner PID dead → remove it, retake), and so does
  holding it for the environment's lifetime. Release removes only `owner.json`; the owner's PID
  file stays beside it for teardown.
- Keep generated files on names `.gitignore` already covers: check with
  `git check-ignore -q <path>` before inventing a log or PID file name. Put PID files inside the
  lock directory, and the boot log on an ignored name, or add the ignore entry in the same
  change. Otherwise a `git add -A` commits them.

## Smaller traps

- **Offline Playwright.** `npx playwright install` exits 0 offline and downloads nothing, so it
  cannot fix a version mismatch with the browsers already cached. Look in the cache
  (`~/Library/Caches/ms-playwright`, `~/.cache/ms-playwright`) and launch the cached build with
  `chromium.launch({ executablePath })`.
- **Testcontainers port binding.** Testcontainers polls Docker for host port bindings for a fixed
  window before its own wait strategy starts, and a busy Docker Desktop can exceed it. Retry the
  whole boot, at most three times, only when the log contains
  `waiting for container ports to be bound to the host`. Any other failure stops at once.
- **Stale listener on the preferred port.** Before booting, probe the preferred app port. A
  listener that answers no HTTP request, is recorded in no live descriptor, and whose PID an
  earlier run recorded or whose command line matches the recorded launch command is left over
  from a dead run: stop it so the boot gets its preferred port. Leave anything else alone.
- **Client-hydrated login page.** Filling the form right after `domcontentloaded` fires before
  the page attaches its handler, and the page stays on the login URL. Wait for `networkidle`,
  fill and submit, then poll the page URL. The transition after login is client-side, so waits
  for a navigation event can hang.
