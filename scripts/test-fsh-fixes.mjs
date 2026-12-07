#!/usr/bin/env node
// FSH fork: regression tests for FSH-only behavior (see FSH.md).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8");

// --- label_exists survives `set -o pipefail` (both copies of the GitHub descriptor) ---
// A fake gh prints the wanted label first, then far more than a pipe buffer. With `grep -q`
// grep exits at the match, gh dies of SIGPIPE, and pipefail reports "missing".
for (const path of [
  "skills/om-setup-agent-pipeline/references/trackers/github.md",
  ".ai/trackers/github.md",
]) {
  const fn = read(path).match(/^label_exists\(\) \{\n[\s\S]*?^\}$/m)?.[0];
  assert.ok(fn, `${path}: label_exists() not found`);
  for (const shell of ["bash", "zsh"]) {
    if (spawnSync(shell, ["-c", "true"]).error) continue;
    const run = (label) => spawnSync(shell, ["-c", `
set -o pipefail
tracker_repo() { printf 'owner/repo'; }
gh() { printf 'in-progress\\n'; i=0; while [ $i -lt 30000 ]; do printf 'label-%s\\n' "$i"; i=$((i+1)); done; }
${fn}
label_exists '${label}'
`], { encoding: "utf8" }).status;
    assert.equal(run("in-progress"), 0, `${path} (${shell}): an existing label must be found under pipefail`);
    assert.equal(run("not-a-label"), 1, `${path} (${shell}): a missing label must read as missing`);
  }
}

// --- om-auto-qa-pr review-first gate: FSH signals (references/fsh-review-gate.md) ---
const gateDoc = read("skills/om-auto-qa-pr/references/fsh-review-gate.md");
const gate = gateDoc.match(/```bash\n([\s\S]*?)```/)?.[1];
assert.ok(gate, "fsh-review-gate.md: gate snippet not found");

const head = "a".repeat(40);
const verdict = (body, extra = {}) => ({
  state: "COMMENTED", author: { login: "maintainer" }, commit: { oid: head }, body, ...extra,
});
const pr = (reviews, extra = {}) => ({
  author: { login: "maintainer" }, headRefOid: head, labels: [], reviews, ...extra,
});
const cases = [
  ["merge-queue label", pr([], { labels: [{ name: "merge-queue" }] }), "", true],
  ["changes-requested label", pr([], { labels: [{ name: "changes-requested" }] }), "", true],
  ["qa label", pr([], { labels: [{ name: "qa" }] }), "", true],
  ["qa-failed stays on through unreviewed fix pushes", pr([], { labels: [{ name: "qa-failed" }] }), "", false],
  ["qa-failed with the author's verdict on an older head", pr([verdict("## Verdict\n✅ approve", { commit: { oid: "b".repeat(40) } })], { labels: [{ name: "qa-failed" }] }), "write", false],
  ["review label means ready for review, not reviewed", pr([], { labels: [{ name: "review" }] }), "write", false],
  ["review plus other labels, no review record", pr([], { labels: [{ name: "review" }, { name: "needs-qa" }, { name: "qa-approved" }] }), "write", false],
  ["author's approve, write access", pr([verdict("# 🔍 Review\n\n## Verdict\n✅ approve — fine")]), "write", true],
  ["author's request changes, admin", pr([verdict("## Verdict\n\n❌ request changes — x")]), "admin", true],
  ["permission given as the operation's JSON", pr([verdict("## Verdict\n✅ approve")]), '{"login":"maintainer","permission":"write"}', true],
  ["read permission given as JSON", pr([verdict("## Verdict\n✅ approve")]), '{"login":"maintainer","permission":"read"}', false],
  ["CRLF body with a blank line", pr([verdict("## Verdict\r\n\r\n✅ approve")]), "maintain", true],
  ["outside contributor's own verdict", pr([verdict("## Verdict\n✅ approve")]), "read", false],
  ["permission lookup failed", pr([verdict("## Verdict\n✅ approve")]), "", false],
  ["verdict from another account", pr([verdict("## Verdict\n✅ approve", { author: { login: "other" } })]), "write", false],
  ["verdict on an older head", pr([verdict("## Verdict\n✅ approve", { commit: { oid: "b".repeat(40) } })]), "write", false],
  ["APPROVED-state review is not this signal", pr([verdict("## Verdict\n✅ approve", { state: "APPROVED" })]), "write", false],
  ["\"Approved later\" is not a verdict", pr([verdict("## Verdict\nApproved later, once tests land")]), "write", false],
  ["heading not at line start", pr([verdict("see ## Verdict\n✅ approve")]), "write", false],
  ["null authors", pr([verdict("## Verdict\n✅ approve", { author: null })], { author: null }), "write", false],
  ["no signals", pr([]), "write", false],
];
for (const [name, json, perm, expected] of cases) {
  const result = spawnSync("bash", ["-c", `set -euo pipefail\n${gate}\nprintf '%s' "$FSH_REVIEWED"`], {
    encoding: "utf8",
    env: { ...process.env, PR_JSON: JSON.stringify(json), AUTHOR_PERMISSION: perm },
  });
  assert.equal(result.status, 0, `review gate (${name}): snippet must not abort under set -e: ${result.stderr}`);
  assert.equal(result.stdout, String(expected), `review gate (${name})`);
}
for (const bad of ["", "not json"]) {
  const result = spawnSync("bash", ["-c", `set -euo pipefail\n${gate}\nprintf '%s' "$FSH_REVIEWED"`], {
    encoding: "utf8", env: { ...process.env, PR_JSON: bad, AUTHOR_PERMISSION: "write" },
  });
  assert.equal(result.stdout, "false", `review gate: unreadable get-pr output (${JSON.stringify(bad)}) must not count as reviewed`);
}

// Step 3 itself must not count the `review` label: SDLC.md uses it for "ready for review".
const step3 = read("skills/om-auto-qa-pr/SKILL.md").match(/^3\. \*\*Review-first gate[\s\S]*?(?=^4\. )/m)?.[0];
assert.ok(step3, "om-auto-qa-pr SKILL.md: step 3 not found");
assert.doesNotMatch(step3, /`review`/, "om-auto-qa-pr step 3: the `review` label is not evidence of a review");

// --- labels.enabled: false never lets a claiming skill skip the in-progress claim check ---
for (const name of readdirSync(join(root, "skills"))) {
  const path = `skills/${name}/references/rules.md`;
  if (!existsSync(join(root, path))) continue;
  const rules = read(path);
  if (!rules.includes("labels.enabled: false")) continue;
  assert.match(rules, /`labels\.enabled: false` → skip all label work and note (that|it) in the [^,]*, except claiming: it needs labels on and the `in-progress` label present, so with `false` \(or that label missing\) a run cannot claim: it does none of the work that needs the claim and reports that claiming needs labels on\./,
    `${path}: labels.enabled text must match the claim procedure`);
}
assert.doesNotMatch(read("skills/om-close-fixed-issues/references/agentic-setup.md"), /degrade to assignee-only/,
  "om-close-fixed-issues: labels off must not downgrade the claim");

console.log("FSH fixes OK.");
