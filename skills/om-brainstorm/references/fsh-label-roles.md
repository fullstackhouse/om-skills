# Label roles (FSH fork)

Each pipeline, QA, claim, priority and risk label this skill names is a **role**, written by its
default name. A repository renames or drops roles in `.ai/agentic.config.json` → `labels.roles`.
Without `roles`, or without a key, the default name stands: a repository that does not opt in sees
no change.

| Role | Default | Role | Default |
|---|---|---|---|
| `review` | `review` | `qaGate` | `needs-qa` |
| `approved` | `merge-queue` | `qaApproved` | `qa-approved` |
| `changesRequested` | `changes-requested` | `qaSkip` | `skip-qa` |
| `qaInProgress` | `qa` | `qaSelfVerified` | `qa-self-verified` |
| `qaFailed` | `qa-failed` | `claim` | `in-progress` |
| `holds` | `["do-not-merge","blocked","qa-failed"]` | `claimReset` | `claim-reset` |
| `enqueue` | `null` | `ciMonitoring` | `ci-monitoring` |
| `priority.{low,medium,high,extreme}` | `priority-<level>` | `risk.{low,medium,high}` | `risk-<level>` |

Resolve them once, right after loading the config:

```bash
LABEL_ROLES=$(jq -r '
  def r: .labels.roles // {};
  def ok: if . == null or (type == "string" and test("^[^\\s]+$")) then . else error("labels.roles: invalid label \(tojson)") end;
  def raw($k; $d): if (r | has($k)) then r[$k] else $d end;
  def role($k; $d): raw($k; $d) | ok;
  def lvl($k; $l): (if (r | has($k) | not) then "\($k)-\($l)" elif r[$k] == null then null
    elif (r[$k] | has($l)) then r[$k][$l] else "\($k)-\($l)" end) | ok;
  . as $root
  | if (r | type) != "object" then error("labels.roles must be an object") else . end
  | (raw("holds"; ["do-not-merge", "blocked", "qa-failed"]) // []) as $holds
  | if ($holds | type) != "array" then error("labels.roles.holds must be an array") else . end
  | ($holds | map(ok)) as $holds
  | role("qaFailed"; "qa-failed") as $qaFailed
  | {
      LABEL_REVIEW: role("review"; "review"), LABEL_APPROVED: role("approved"; "merge-queue"),
      LABEL_CHANGES_REQUESTED: role("changesRequested"; "changes-requested"),
      LABEL_QA_IN_PROGRESS: role("qaInProgress"; "qa"), LABEL_QA_FAILED: ($qaFailed // $holds[0]),
      LABEL_ENQUEUE: role("enqueue"; null), LABEL_QA_GATE: role("qaGate"; "needs-qa"),
      LABEL_QA_APPROVED: role("qaApproved"; "qa-approved"), LABEL_QA_SKIP: role("qaSkip"; "skip-qa"),
      LABEL_QA_SELF_VERIFIED: role("qaSelfVerified"; "qa-self-verified"),
      LABEL_CLAIM: role("claim"; "in-progress"), LABEL_CLAIM_RESET: role("claimReset"; "claim-reset"),
      LABEL_CI_MONITORING: role("ciMonitoring"; "ci-monitoring"),
      LABEL_PRIORITY_LOW: lvl("priority"; "low"), LABEL_PRIORITY_MEDIUM: lvl("priority"; "medium"),
      LABEL_PRIORITY_HIGH: lvl("priority"; "high"), LABEL_PRIORITY_EXTREME: lvl("priority"; "extreme"),
      LABEL_RISK_LOW: lvl("risk"; "low"), LABEL_RISK_MEDIUM: lvl("risk"; "medium"), LABEL_RISK_HIGH: lvl("risk"; "high")
    }
  | .HOLD_LABELS = ($holds + [$qaFailed | values] | unique | join(" "))
  | .PIPELINE_LABELS = (if ($root.labels.roles == null) and ($root.labels.pipeline | type) == "array"
      then $root.labels.pipeline
      else [.LABEL_REVIEW, .LABEL_CHANGES_REQUESTED, .LABEL_QA_IN_PROGRESS, $qaFailed, .LABEL_APPROVED] + $holds
      end | map(values) | reduce .[] as $l ([]; if index([$l]) then . else . + [$l] end) | join(" "))
  | .QA_GATE_LABEL = ($root.qaGateLabel // .LABEL_QA_GATE)
  | to_entries[] | "\(.key)=\(.value // "" | @sh)"
' "$CONFIG") || { echo "Invalid labels.roles in $CONFIG" >&2; exit 1; }
eval "$LABEL_ROLES"
```

Rules:

- **Resolved names only.** Wherever this skill (or a tracker operation it runs) writes a default
  name, in prose, a snippet, a jq filter or a comment, apply, remove, read back and gate on the
  resolved name instead. The pipeline guard clears `PIPELINE_LABELS`; hard holds are
  `HOLD_LABELS` (`holds` plus `qaFailed`); the QA gate keys on `QA_GATE_LABEL` (`qaGateLabel` when
  set, else the `qaGate` role).
- **Null means unused.** Skip every set and removal of a null role and every gate keyed on it.
  A transition to a null pipeline role leaves the pipeline label as it is. Exceptions: a QA failure
  applies `LABEL_QA_FAILED`, which falls back to the first hold when `qaFailed` is null. A null
  priority or risk level is never set, and "exactly one" counts only the levels in use. A null
  `claim` is an explicit opt-out, unlike a missing label: the lock and claim comment carry the
  claim, and the label's set, check and removal are skipped.
  With a null `qaGate` and no `qaGateLabel`, nothing requests QA and the QA gate is off.
- **`approved` never merges.** It records an approval. A merge still passes every gate of the
  merging skill. When `LABEL_ENQUEUE` is set, the merge is done by applying it (the repository's
  merge queue merges) instead of merging directly, never before the gates pass. A run that
  requests changes or finds a hold removes `LABEL_ENQUEUE`.
- `labels.extra` lists further labels (`{"name","color","description"}` or a bare name) for
  **ensure-label-taxonomy** only. With `labels.roles` set, that operation creates exactly the
  non-null roles, `labels.category` and `labels.extra`, never a label the repository set to null.
