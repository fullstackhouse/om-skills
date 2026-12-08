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

// --- attach-image-evidence helper (GitHub descriptor): node:test cases, reported at exit ---
await import("./test-fsh-qa-evidence.mjs");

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
// Every references/rules.md copy carries the aligned sentence, except the skills below, whose
// copies have no labels rule at all because they never claim or mutate labels. A new skill's copy
// must carry it, and the number of aligned copies may only grow.
const LABEL_FREE_RULES = new Set([
  "om-create-agents-md", "om-discover", "om-figma-design-with-ds", "om-mockup-prototype",
  "om-setup-discovery-pipeline", "om-synthetic-users", "om-ux-design", "om-ux-review-pr",
  "om-ux-setup", "om-ux-shape",
]);
const ALIGNED_RULES_FLOOR = 67;
const alignedLabelsRule = /`labels\.enabled: false` → skip all label work and note (that|it) in the [^,]*, except claiming: it needs labels on and the `in-progress` label present, so with `false` \(or that label missing\) a run cannot claim: it does none of the work that needs the claim and reports that claiming needs labels on\./;
let alignedRules = 0;
for (const name of readdirSync(join(root, "skills"))) {
  const path = `skills/${name}/references/rules.md`;
  if (!existsSync(join(root, path))) continue;
  const rules = read(path);
  if (LABEL_FREE_RULES.has(name)) {
    assert.doesNotMatch(rules, /labels\.enabled/, `${path}: a labels rule here must be the aligned one; drop ${name} from LABEL_FREE_RULES`);
    continue;
  }
  assert.match(rules, alignedLabelsRule, `${path}: labels.enabled text must match the claim procedure`);
  alignedRules++;
}
assert.ok(alignedRules >= ALIGNED_RULES_FLOOR,
  `only ${alignedRules} references/rules.md copies carry the labels.enabled claim rule (floor ${ALIGNED_RULES_FLOOR})`);

// Skill-specific labels-off texts must not promise work the claim rule forbids.
for (const [path, stale] of [
  ["skills/om-auto-fix-pr/references/automerge-mode.md", /Run the normal loop and report `Automerge: unavailable/],
  ["skills/om-auto-fix-issue/references/automerge-mode.md", /Run the normal chain and report `Automerge: unavailable/],
  ["skills/om-review-prs/SKILL.md", /label-based filters simply match nothing/],
  ["skills/om-setup-agent-pipeline/SKILL.md", /never acquire a claim and stop/],
  ["skills/om-setup-agent-pipeline/references/interview-questions.md", /stops without it/],
]) {
  const text = read(path);
  assert.doesNotMatch(text, stale, `${path}: labels-off text contradicts the claim rule`);
  assert.match(text, /none of the work that needs|review nothing/, `${path}: labels-off text must say claimed work does not run`);
}
assert.match(read("skills/om-fix/SKILL.md"), /The claim is the exception: with labels off or `in-progress` missing it cannot be acquired/,
  "om-fix: the missing-label skip must not cover the claim");
assert.doesNotMatch(read("skills/om-close-fixed-issues/references/agentic-setup.md"), /degrade to assignee-only/,
  "om-close-fixed-issues: labels off must not downgrade the claim");

// --- Hard pipeline holds (qa-failed, blocked, do-not-merge, qa) survive automated transitions ---
// set_pipeline_label clears every other pipeline label, so an approval used to move a qa-failed PR
// to merge-queue. Every skill that calls it carries an identical references/fsh-pipeline-hold.md.
const HOLD_SKILLS = ["om-auto-review-pr", "om-auto-fix-pr", "om-pr-autopilot"];
const holdDoc = read("skills/om-auto-review-pr/references/fsh-pipeline-hold.md");
for (const name of HOLD_SKILLS) {
  assert.equal(read(`skills/${name}/references/fsh-pipeline-hold.md`), holdDoc, `${name}: fsh-pipeline-hold.md must match om-auto-review-pr's copy`);
}
const holdCheck = holdDoc.match(/```bash\n([\s\S]*?)```/)?.[1];
assert.ok(holdCheck, "fsh-pipeline-hold.md: check snippet not found");
const labels = (...names) => JSON.stringify({ labels: names.map((name) => ({ name })) });
for (const [name, json, expected] of [
  ["qa-failed on an approved PR", labels("qa-failed", "needs-qa", "risk-low"), "qa-failed"],
  ["qa-failed next to a stale merge-queue", labels("merge-queue", "qa-failed"), "qa-failed"],
  ["blocked", labels("blocked"), "blocked"],
  ["do-not-merge", labels("do-not-merge", "review"), "do-not-merge"],
  ["active tester", labels("qa", "needs-qa"), "qa"],
  ["qa-failed wins over blocked", labels("blocked", "qa-failed"), "qa-failed"],
  ["review label", labels("review", "needs-qa"), "none"],
  ["merge-queue with qa-approved", labels("merge-queue", "qa-approved", "qa-self-verified"), "none"],
  ["no labels", labels(), "none"],
  ["labels field missing", "{}", "unreadable"],
  ["labels null", '{"labels":null}', "unreadable"],
  ["empty get-pr output", "", "unreadable"],
  ["not json", "not json", "unreadable"],
]) {
  const result = spawnSync("bash", ["-c", `set -euo pipefail\n${holdCheck}\nprintf '%s' "$PIPELINE_HOLD"`], {
    encoding: "utf8", env: { ...process.env, PR_JSON: json },
  });
  assert.equal(result.status, 0, `pipeline hold (${name}): snippet must not abort under set -e: ${result.stderr}`);
  assert.equal(result.stdout, expected, `pipeline hold (${name})`);
}
// Each transition site points at the check.
for (const path of [
  "skills/om-auto-review-pr/SKILL.md",
  "skills/om-auto-review-pr/references/verdict-and-labels.md",
  "skills/om-auto-review-pr/references/label-transitions.md",
  "skills/om-auto-review-pr/references/duplicate-detection.md",
  "skills/om-auto-fix-pr/references/pr-finalize.md",
  "skills/om-pr-autopilot/references/report-templates.md",
  ...HOLD_SKILLS.map((name) => `skills/${name}/references/ci-followup.md`),
]) {
  assert.match(read(path), /references\/fsh-pipeline-hold\.md/, `${path}: must run the hard-hold check before set_pipeline_label`);
}
// Automation stops on changes-requested, never on the human-only blocked hold, or a later run
// could never lift its own stop.
for (const [path, stale] of [
  ["skills/om-auto-fix-pr/SKILL.md", /labeled `blocked`/],
  ["skills/om-auto-fix-pr/references/stabilize-ci.md", /`changes-requested` or `blocked`/],
  ["skills/om-auto-fix-pr/references/pr-finalize.md", /\(`changes-requested`, `blocked`\)/],
  ["skills/om-pr-autopilot/references/report-templates.md", /the blocked state on a genuine blocker/],
]) assert.doesNotMatch(read(path), stale, `${path}: automation must not set the human-only blocked label`);
assert.doesNotMatch(holdDoc, /or a QA re-test\s+passes/, "fsh-pipeline-hold.md: only a human clears qa-failed");
assert.match(read("skills/om-auto-review-pr/references/verdict-and-labels.md"),
  /An approval never moves a `qa-failed` PR to `merge-queue`/, "om-auto-review-pr: approval must keep qa-failed");
assert.match(read("skills/om-auto-fix-pr/SKILL.md"), /never over a hard hold like `qa-failed`/,
  "om-auto-fix-pr step 6: merge-queue must not replace qa-failed");
// A skill that starts calling set_pipeline_label must carry the check, or be one that already
// handles holds on its own: merge-buddy stops at human gates first, qa-batch is the QA re-test
// that may clear qa-failed, om-review-pr has its own hold rule, the other two only document it.
const HOLD_EXEMPT = new Set(["om-auto-merge-buddy", "om-qa-batch", "om-review-pr", "om-create-skill", "om-setup-agent-pipeline"]);
const filesUnder = (dir) => readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? filesUnder(`${dir}/${entry.name}`) : entry.name.endsWith(".md") ? [`${dir}/${entry.name}`] : []);
for (const name of readdirSync(join(root, "skills"))) {
  if (HOLD_EXEMPT.has(name) || HOLD_SKILLS.includes(name)) continue;
  for (const path of filesUnder(`skills/${name}`)) {
    assert.doesNotMatch(read(path), /set_pipeline_label/,
      `${path}: calls set_pipeline_label without references/fsh-pipeline-hold.md (add the skill to HOLD_SKILLS)`);
  }
}

console.log("FSH fixes OK.");
