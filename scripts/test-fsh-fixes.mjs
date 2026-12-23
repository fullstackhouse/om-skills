#!/usr/bin/env node
// FSH fork: regression tests for FSH-only behavior (see FSH.md).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

// --- om-auto-qa-pr before/after pairs: the skill names before shots the way the helper pairs them ---
{
  const { BEFORE_PREFIX } = await import("../skills/om-setup-agent-pipeline/references/trackers/github-qa-evidence.mjs");
  const doc = read("skills/om-auto-qa-pr/references/fsh-before-after.md");
  assert.ok(doc.includes(`/${BEFORE_PREFIX}<after file>\``), "fsh-before-after.md: before shots use the helper's prefix");
  // The second host is allowed only where each "drive only" rule lives, and only the local merge-base app.
  assert.match(read("skills/om-auto-qa-pr/SKILL.md"), /drive only `BASE_URL`;\s+before shots: `references\/fsh-before-after\.md`/, "step 9 names the before-shot exception");
  assert.match(read("skills/om-auto-qa-pr/references/driving-scenario.md"), /Drive only `BASE_URL` \(and,\s+for before\/after crops only, the local apps/, "driving-scenario names it");
  assert.match(read("skills/om-auto-qa-pr/references/fsh-preview-env.md"), /except the local apps `references\/fsh-before-after\.md` boots/, "preview mode names it");
  assert.doesNotMatch(doc, /deployed|demo instance/i, "one baseline path: an app booted from the merge-base");
  assert.match(doc, /Never pair with a stand-in/, "unreachable states publish alone");
  assert.match(doc, /new in this PR/, "and say so");
  assert.match(doc, /Register each local app in step 13's trap/, "the baseline is torn down");
  // Pairing rules.
  assert.match(doc, /A check pairs when \*\*the same locator resolves on both builds and shows the same records\*\*/, "pairs need the same locator and records");
  assert.match(doc, /same locator, viewport, locale and role on both\s+sides/, "pairs are like-for-like crops");
  assert.match(doc, /"noBefore": "new in this PR: /, "a new state records why it has no before");
  assert.match(doc, /"noBefore": "API-only"/, "API-only checks have no before");
  assert.match(doc, /exactly one of `"before": "<file>"` or `"noBefore": "<reason>"`/, "every UI step says before or why not");
  // Each local app is used only when it was built from the commit it stands for.
  assert.match(doc, /`builtCommit`, that equals `\$MB`: else\s+`noBefore: "baseline unavailable \(stale build\)"`/, "stale baseline is refused");
  assert.match(doc, /`builtCommit` \(none recorded: the\s+worktree's `git rev-parse HEAD`\) equals `\$TIP`; else\s+`noBefore: "head app unavailable \(stale build\)"`/, "stale head-app retake is refused");
  // A failure says what failed, and leaves no before crop the helper could pair.
  assert.match(doc, /When either fails:\s+`noBefore: "baseline boot failed \(<its error line>\)"`/, "a failed baseline boot is not a stale build");
  assert.match(doc, /When the restore\s+or boot fails: `noBefore: "head app boot failed \(<its error line>\)"`/, "a failed head-app boot is not a stale build");
  assert.match(doc, /When a replayed step fails on either app, that check gets\s+`noBefore: "replay failed at step N"`/, "a failed replay says where");
  assert.match(doc, /A retake that fails, a failed replay included,\s+publishes the preview's after crop alone/, "a failed retake keeps the preview's after crop");
  assert.match(doc, new RegExp(`A step with \`noBefore\` keeps no before shot: delete its \`${BEFORE_PREFIX}<after file>\` if one was saved`), "no orphaned before crop is paired");
  assert.match(doc, /Record `"afterSource": "local"` on each kept retake and,\s+when there is one, `environment\.afterLocal` = `\{ "baseUrl", "sha" \}`/, "only a kept retake records the local app");
  assert.match(doc, /Any other failure on the way to a pair \(a sign-in, the screenshot, an empty crop\) gets\s+`noBefore: "baseline unavailable \(<its error line>\)"`, or on the retake\s+`noBefore: "head app unavailable \(<its error line>\)"`/, "every other failure still has a reason");
  assert.match(doc, /`\*\*After \(local\):\*\* \{branch\} @ \{afterLocal sha \(short\)\}; \{afterLocal baseUrl\}` line, omitted\s+without `environment\.afterLocal`/, "report.md names the retake's app");
  assert.match(doc, /`\*\*Before:\*\* \{base\} @ \{merge-base sha \(short\)\}; \{baseline baseUrl\}`/, "report.md names the baseline");
  assert.match(doc, /`report\.json` keeps full SHAs/, "SHA length is stated");
  assert.match(read("FSH.md"), /where it records `builtCommit`,\s+the commit it stands for/, "FSH.md: the baseline commit check is conditional");
  assert.match(read("skills/om-auto-qa-pr/references/report-templates.md"), /Before shots and local after retakes add optional fields and lines: `references\/fsh-before-after\.md`/, "the template points to it");
  // The doc's stacking rule matches the helper, and the helper's usage says so (both copies).
  const { PAIR_COLUMN_MAX_WIDTH } = await import("../skills/om-setup-agent-pipeline/references/trackers/github-qa-evidence.mjs");
  assert.match(doc, new RegExp(`Before above After when either image is wider than ${PAIR_COLUMN_MAX_WIDTH} px or\\s+not a PNG`), "fsh-before-after.md: stacking threshold matches the helper");
  for (const path of ["skills/om-setup-agent-pipeline/references/trackers/github-qa-evidence.mjs", ".ai/trackers/github-qa-evidence.mjs"]) {
    const usage = read(path).match(/const USAGE = `([\s\S]*?)`/)?.[1];
    assert.ok(usage, `${path}: USAGE not found`);
    assert.match(usage, new RegExp(`the pair stacks \\(Before above After\\) when either image is wider than\\s+${PAIR_COLUMN_MAX_WIDTH} px or not a PNG`), `${path}: usage says wide pairs stack`);
    assert.match(read(path), new RegExp(`^// before-<file> pairs with <file>: [^\\n]*wider than ${PAIR_COLUMN_MAX_WIDTH} px\\n// or not a PNG\\.`, "m"), `${path}: header says when pairs stack`);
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

// --- Merge-flow ports: stacked-PR restack and an approval carried across landing work ---
// The docs name the commands; the scratch repo below proves each one does what the doc claims.
const approveSkill = read("skills/om-approve-merge-pr/SKILL.md");
for (const ref of ["references/fsh-stacked-prs.md", "references/fsh-approval-carry.md"]) {
  assert.match(approveSkill, new RegExp(ref.replace(/[.]/g, "\\.")), `om-approve-merge-pr: must point at ${ref}`);
}
assert.equal((approveSkill.match(/references\/fsh-stacked-prs\.md/g) ?? []).length, 2,
  "om-approve-merge-pr: restack before the merge (step 1) and after it (step 4)");
assert.match(approveSkill, /^\s+- \*\*FSH:\*\* before asking, check whether the user's merge approval carries/m,
  "om-approve-merge-pr: the carry check sits under the QA head check");
const stackedDoc = read("skills/om-approve-merge-pr/references/fsh-stacked-prs.md");
const carryDoc = read("skills/om-approve-merge-pr/references/fsh-approval-carry.md");
for (const [doc, text] of [
  [stackedDoc, "git rebase --onto origin/<base> <P headRefOid>"],
  [stackedDoc, "git range-diff <P headRefOid>..<C headRefOid> origin/<base>..HEAD"],
  [stackedDoc, "git push --force-with-lease=refs/heads/<headRefName>:<C headRefOid> origin HEAD:refs/heads/<headRefName>"],
  [stackedDoc, "land it first"],
  [carryDoc, "git range-diff origin/<base> <old head> <new head>"],
  [carryDoc, "git range-diff <parent head>..<old head> origin/<base>..<new head>"],
  [carryDoc, "git log --first-parent --merges --remerge-diff --format=%H <new head> ^<old head> ^origin/<base>"],
  [carryDoc, "Merge approval carried to: <new head>"],
]) assert.ok(doc.includes(text), `merge-flow docs: missing ${text}`);
assert.match(stackedDoc, /Write no `QA head:` line/, "a restack must not write a QA head");
assert.ok(approveSkill.indexOf("**Stacked on another PR**") < approveSkill.indexOf('`mergeable == "CONFLICTING"`'),
  "om-approve-merge-pr: the stacked check runs before the CONFLICTING route, which would merge the base");
assert.match(stackedDoc, /Restack only once step 2\s+has run up to the QA head check/, "a PR the skill would refuse is never rewritten");
assert.match(stackedDoc, /`C`'s base is `P`'s base, because the host retargeted `C`/, "a child the host retargeted after the parent's branch was deleted is still stacked");
assert.match(stackedDoc, /open\*\* PR's head branch, other than the configured `baseBranch` or a\s+long-lived branch/, "an open promotion PR on the base branch does not block every PR");
assert.match(stackedDoc, /Before calling \*\*merge-pr\*\*, list the open PRs/, "children are listed before GitHub retargets them");
assert.match(stackedDoc, /Skip a child that carries `qa-failed`, `do-not-merge`, `blocked`, an active\s+`qa`, `in-progress`/, "children under a hold or claim are not rewritten");
assert.match(stackedDoc, /must not\s+be the configured `baseBranch` or a long-lived branch/, "a long-lived base is not a stacked parent");
assert.match(carryDoc, /measured from the old head of step 1/, "new behaviour is measured from the QA head, not the approval time");
assert.match(carryDoc, /any resolution that keeps one side and drops the other's change/, "a keep-one-side resolution can drop behaviour, so it is not landing work");
assert.match(carryDoc, /Write no `QA head:` line/, "a carried approval must not write a QA head");
assert.match(carryDoc, /`qa-failed`, `do-not-merge`,\s+`blocked`, an active `qa`/, "the hard holds still apply at the new head");
for (const path of ["skills/om-setup-agent-pipeline/references/trackers/github.md", ".ai/trackers/github.md"]) {
  assert.match(read(path), /^gh api -X PATCH repos\/\{owner\}\/\{repo\}\/pulls\/\{prNumber\} -f base="<branch>"/m, `${path}: update-pr retargets the base`);
}
assert.match(read("skills/om-setup-agent-pipeline/references/trackers/TEMPLATE.md"), /\*\*update-pr\*\*[^\n]*Optionally a new base branch/,
  "TEMPLATE: update-pr documents the optional base");

{
  const repo = mkdtempSync(join(tmpdir(), "fsh-restack-"));
  const git = (...args) => {
    const result = spawnSync("git", args, { cwd: repo, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
    assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const commit = (file, text, message) => { writeFileSync(join(repo, file), text); git("add", file); git("commit", "-qm", message); return git("rev-parse", "HEAD"); };
  try {
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.com"); git("config", "user.name", "t");
    commit("base.txt", "base\n", "base");
    git("checkout", "-qb", "parent");
    commit("parent.txt", "p1\n", "parent 1");
    const parentHead = commit("parent.txt", "p1\np2\n", "parent 2");
    git("checkout", "-qb", "child");
    const childHead = commit("child.txt", "c1\n", "child 1");
    git("checkout", "-q", "main");
    git("merge", "--squash", "-q", "parent"); git("commit", "-qm", "parent (squash)");
    git("update-ref", "refs/remotes/origin/main", "main");
    // Restack: only the child's own commit is replayed, and the documented range-diff pairs it.
    git("checkout", "-q", "child");
    git("rebase", "-q", "--onto", "origin/main", parentHead);
    assert.equal(git("rev-list", "--count", "origin/main..HEAD"), "1", "restack replays only the child's commits");
    const restackDiff = git("range-diff", `${parentHead}..${childHead}`, "origin/main..HEAD");
    assert.match(restackDiff, /^1: +\w+ = 1: +\w+ child 1$/m, `restack range-diff pairs the child commit:\n${restackDiff}`);
    assert.doesNotMatch(restackDiff, /^\S+: +\S+ [<>!]/m, "nothing unpaired after a clean restack");
    // Without the parent's head as the start, the old range shows the parent's commits as dropped.
    assert.match(git("range-diff", "origin/main", childHead, "HEAD"), /^\d+: +\w+ < +-: +-+ parent 1$/m,
      "the plain form lists the squashed parent's commits as dropped, which the restack form avoids");
    // Carry: a base merge keeps the PR's own commits equal; a new commit shows up unpaired.
    const oldHead = git("rev-parse", "HEAD");
    git("checkout", "-q", "main"); commit("other.txt", "o\n", "base moves on"); git("update-ref", "refs/remotes/origin/main", "main");
    git("checkout", "-q", "child"); git("merge", "-q", "--no-edit", "origin/main");
    const mergeHead = git("rev-parse", "HEAD");
    const landing = git("range-diff", "origin/main", oldHead, mergeHead);
    assert.match(landing, /^1: +\w+ = 1: +\w+ child 1$/m, `a base merge is landing work:\n${landing}`);
    assert.doesNotMatch(landing, /^\S+: +\S+ [<>!]/m, "a base merge pairs every commit");
    const remerge = (from, to) => git("log", "--first-parent", "--merges", "--remerge-diff", "--format=%H", to, `^${from}`, "^origin/main");
    assert.equal(remerge(oldHead, mergeHead), mergeHead, "a clean base merge shows no resolution");
    // A conflicted merge resolved with new logic shows up in the documented remerge-diff log.
    git("checkout", "-q", "main"); commit("child.txt", "base edit\n", "base edits child.txt"); git("update-ref", "refs/remotes/origin/main", "main");
    git("checkout", "-q", "child");
    spawnSync("git", ["merge", "-q", "--no-edit", "origin/main"], { cwd: repo, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
    writeFileSync(join(repo, "child.txt"), "c1 and base edit, reconciled\n"); git("add", "child.txt"); git("commit", "-qm", "merge base");
    const conflicted = git("rev-parse", "HEAD");
    assert.match(remerge(mergeHead, conflicted), /^\+c1 and base edit, reconciled$/m, "remerge-diff shows how the conflict was resolved");
    git("reset", "-q", "--hard", mergeHead);
    const behaviour = commit("child.txt", "c1\nc2\n", "child 2");
    assert.match(git("range-diff", "origin/main", oldHead, behaviour), /^-: +-+ > 2: +\w+ child 2$/m,
      "a commit pushed after the approval shows as new");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

// --- om-spec-writing: How It Works diagrams; om-code-review: values the clock alone changes ---
const specSkill = read("skills/om-spec-writing/SKILL.md");
assert.match(specSkill, /## 📝 Architecture\n[^\n]*\n\n## 📝 How It Works\n\{Required when[^\n]*references\/fsh-how-it-works\.md`\.\}\n\n## 📝 Data Model/,
  "om-spec-writing: the template carries How It Works after Architecture");
assert.match(specSkill, /^11\. \*\*How It Works\*\* \(FSH\)/m, "om-spec-writing: review heuristic 11 checks the diagrams");
const howItWorks = read("skills/om-spec-writing/references/fsh-how-it-works.md");
for (const kind of ["`flowchart`", "`sequenceDiagram`", "`stateDiagram-v2`", "`alt`", "at most three", "Open Questions"]) {
  assert.ok(howItWorks.includes(kind), `fsh-how-it-works.md: missing ${kind}`);
}
assert.match(read("skills/om-code-review/SKILL.md"),
  /^11\. \*\*Values the clock alone changes\*\* \(FSH\):[^\n]*nothing scheduled to rewrite it[^\n]*\*\*major\*\*[^\n]*scheduled recompute/m,
  "om-code-review: heuristic 11 flags clock-driven stored values as major");

// --- om-prepare-test-env: entrypoint lessons; the detach snippet starts a group teardown can kill ---
// --- minors the PR creates are fixed after an approval too, never filed as follow-ups ---
assert.match(read("skills/om-auto-review-pr/references/review-report.md"), /\*\*Minors the PR creates, or opens to more people, are part of the PR\.\*\* On an approving verdict too/,
  "review-report.md: autofix covers the PR's own minors on an approval");
assert.doesNotMatch(read("skills/om-auto-review-pr/SKILL.md"), /When eligible: after posting a `changes_requested` review/,
  "om-auto-review-pr step 11: autofix is not limited to changes_requested");
assert.match(read("skills/om-auto-fix-pr/references/pr-finalize.md"), /So are minors the PR creates or opens to more people\./,
  "pr-finalize.md: the PR's own minors are not filed as follow-ups");

assert.match(read("skills/om-prepare-test-env/SKILL.md"), /\*\*FSH lessons\*\* — apply `references\/fsh-entrypoint-lessons\.md`/,
  "om-prepare-test-env: step 2 points at the lessons");
assert.match(read("skills/om-prepare-test-env/references/entrypoint-contract.md"), /references\/fsh-entrypoint-lessons\.md/,
  "entrypoint-contract.md: points at the lessons");
const lessons = read("skills/om-prepare-test-env/references/fsh-entrypoint-lessons.md");
assert.ok(lessons.includes('`( set -C; printf … > "$LOCK_DIR/owner.json" )`'), "fsh-entrypoint-lessons.md: noclobber stays inside a subshell, or later writes to existing files fail");
assert.match(lessons, /A group outlives its leader, so signal it even when the owner itself is gone/, "fsh-entrypoint-lessons.md: teardown signals the group before falling back to the port listener");
for (const text of ["--force-rebuild", "builtCommit", "$LOCK_DIR/owner.json", "git check-ignore", "executablePath",
  "waiting for container ports to be bound to the host", "networkidle", "use managed"]) {
  assert.ok(lessons.includes(text), `fsh-entrypoint-lessons.md: missing ${text}`);
}
assert.doesNotMatch(lessons, /\bOM_|yarn/i, "fsh-entrypoint-lessons.md: stays product-agnostic");
assert.match(lessons, /Signal only when a process in the group[\s\S]*runs the recorded launch command/,
  "fsh-entrypoint-lessons.md: teardown checks a recorded PID still names this environment's group before signalling it");
assert.match(stackedDoc, /git rev-list --reverse --no-merges <C headRefOid> \^<P headRefOid> \^origin\/<base>/,
  "fsh-stacked-prs.md: a child that merged the base into itself is restacked by picking only its own commits");
assert.match(stackedDoc, /skip a draft\s+child and one opened by someone other than this PR's author/,
  "fsh-stacked-prs.md: after merging, drafts and other authors' children are not force-pushed");
const detach = lessons.match(/```sh\n(# detach <command[\s\S]*?)```/)?.[1];
assert.ok(detach, "fsh-entrypoint-lessons.md: detach snippet not found");
const teardown = lessons.match(/```sh\n(kill -s TERM[\s\S]*?)```/)?.[1];
assert.ok(teardown, "fsh-entrypoint-lessons.md: teardown snippet not found");
// Test the TERM line on its own: the KILL escalation would otherwise mask a TERM line the shell rejects.
const termLine = teardown.split("\n")[0];
assert.match(teardown, /^kill -s KILL -- "-\$OWNER_PID"/m, "fsh-entrypoint-lessons.md: teardown escalates to KILL with kill -s");
const shells = ["sh", "dash", "bash"].filter((shell) => !spawnSync(shell, ["-c", "true"]).error);
for (const [variant, snippet, shell] of shells.flatMap((shell) => [["as written", detach, shell], ["perl fallback", detach.replace("command -v setsid", "false"), shell]])) {
  if (variant === "perl fallback" && spawnSync("perl", ["-e", "1"]).error) continue;
  const dir = mkdtempSync(join(tmpdir(), "fsh-detach-"));
  try {
    const result = spawnSync(shell, ["-c", `
set -eu
LOG="${dir}/boot.log"
${snippet}
detach sh -c 'sleep 30 & echo $! > "${dir}/child.pid"; wait' || { echo "owner does not lead its group"; exit 1; }
[ "$(ps -o pgid= -p "$OWNER_PID" | tr -d ' ')" = "$OWNER_PID" ] || { echo "owner does not lead its group"; exit 1; }
i=0; while [ ! -s "${dir}/child.pid" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i+1)); done
CHILD=$(cat "${dir}/child.pid")
${termLine}
i=0; while kill -0 "$CHILD" 2>/dev/null && [ $i -lt 50 ]; do sleep 0.1; i=$((i+1)); done
kill -0 "$CHILD" 2>/dev/null && { echo "group teardown left the child running"; exit 1; }
exit 0
`], { encoding: "utf8" });
    assert.equal(result.status, 0, `detach snippet (${variant}, ${shell}): ${result.stdout}${result.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// --- om-create-agents-md: the 32 KiB chain budget and its measuring function ---
assert.match(read("skills/om-create-agents-md/SKILL.md"), /\*\*Instruction budget\*\* \(FSH\)[\s\S]{0,200}references\/fsh-instruction-budget\.md/,
  "om-create-agents-md: Rules point at the budget");
assert.match(read("skills/om-create-agents-md/references/verification.md"), /references\/fsh-instruction-budget\.md/,
  "verification.md: step 6 checks the budget");
const budgetDoc = read("skills/om-create-agents-md/references/fsh-instruction-budget.md");
assert.match(budgetDoc, /32,768 bytes/, "fsh-instruction-budget.md: names the byte budget");
const chainFn = budgetDoc.match(/```sh\n([\s\S]*?)\nagents_chain_max packages/)?.[1];
assert.ok(chainFn, "fsh-instruction-budget.md: agents_chain_max not found");
{
  const repo = mkdtempSync(join(tmpdir(), "fsh-agents-chain-"));
  const put = (path, bytes) => { mkdirSync(join(repo, path, ".."), { recursive: true }); writeFileSync(join(repo, path), "x".repeat(bytes)); };
  try {
    spawnSync("git", ["init", "-q"], { cwd: repo });
    put("AGENTS.md", 100); put("pkg/a/AGENTS.md", 50); put("pkg/a/deep/AGENTS.md", 20); put("pkg/ab/AGENTS.md", 999); put("draft.md", 70);
    const chain = (target, draft = "draft.md") => spawnSync("sh", ["-c", `${chainFn}\nagents_chain_max ${target} ${draft}`], { cwd: repo, encoding: "utf8" }).stdout.trim();
    assert.equal(chain("pkg/a/AGENTS.md"), "190 pkg/a/deep/AGENTS.md", "the draft replaces the target; a sibling with a shared prefix is not in its chains");
    assert.equal(chain("AGENTS.md"), "1069 pkg/ab/AGENTS.md", "the root draft is measured against every chain");
    assert.equal(chain("pkg/new/AGENTS.md"), "170 pkg/new/AGENTS.md", "a new file's chain is its ancestors plus the draft");
    put("pkg/ab/AGENTS.override.md", 9); put("pkg/c/AGENTS.override.md", 3000);
    assert.equal(chain("AGENTS.md"), "3070 pkg/c/AGENTS.md", "AGENTS.override.md stands in for AGENTS.md, also in a directory with only an override");
    assert.equal(chain("pkg/a/AGENTS.md"), "190 pkg/a/deep/AGENTS.md", "an override elsewhere leaves the target's chains alone");
    assert.equal(chain("./pkg/a/AGENTS.md"), "190 pkg/a/deep/AGENTS.md", "a ./ prefix still lets the draft stand in for the target");
    assert.equal(chain("pkg/ab/AGENTS.md"), "109 pkg/ab/AGENTS.md", "a target shadowed by an override is measured as the override Codex reads");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

// --- Label roles: label names come from labels.roles, defaults keep today's names ---
{
  const rolesDoc = read("skills/om-auto-review-pr/references/fsh-label-roles.md");
  let copies = 0;
  for (const name of readdirSync(join(root, "skills"))) {
    const rulesPath = `skills/${name}/references/rules.md`;
    const docPath = `skills/${name}/references/fsh-label-roles.md`;
    const usesRules = existsSync(join(root, rulesPath)) && /^- \*\*Label discipline\.\*\*/m.test(read(rulesPath));
    if (usesRules) {
      assert.match(read(rulesPath), /^- \*\*Label discipline\.\*\*.*\n- \*\*Label roles \(FSH\)\.\*\*[^\n]*references\/fsh-label-roles\.md/m,
        `${rulesPath}: the label-roles rule must follow Label discipline`);
      assert.equal(read(docPath), rolesDoc, `${docPath}: must match om-auto-review-pr's copy`);
      copies++;
    }
    for (const path of filesUnder(`skills/${name}`)) {
      if (read(path).includes("references/fsh-label-roles.md")) {
        assert.ok(existsSync(join(root, docPath)), `${path}: points at fsh-label-roles.md, which ${name} does not carry`);
      }
    }
  }
  assert.ok(copies >= 69, `only ${copies} skills carry fsh-label-roles.md`);

  const resolve = rolesDoc.match(/```bash\n([\s\S]*?)```/)?.[1];
  assert.ok(resolve, "fsh-label-roles.md: resolution snippet not found");
  const dir = mkdtempSync(join(tmpdir(), "fsh-label-roles-"));
  const roles = (config) => {
    writeFileSync(join(dir, "c.json"), JSON.stringify(config));
    const result = spawnSync("bash", ["-c", `set -euo pipefail\nCONFIG="${dir}/c.json"\n${resolve}\nwhile IFS= read -r line; do key=\${line%%=*}; printf '%s=%s\\n' "$key" "\${!key}"; done <<< "$LABEL_ROLES"`], { encoding: "utf8" });
    return result.status === 0 ? Object.fromEntries(result.stdout.trim().split("\n").map((line) => line.split(/=(.*)/s).slice(0, 2))) : null;
  };
  try {
    const defaults = roles({ labels: { enabled: true } });
    assert.deepEqual(defaults, {
      HOLD_LABELS: "blocked do-not-merge qa-failed", LABEL_APPROVED: "merge-queue", LABEL_CHANGES_REQUESTED: "changes-requested",
      LABEL_CI_MONITORING: "ci-monitoring", LABEL_CLAIM: "in-progress", LABEL_CLAIM_RESET: "claim-reset", LABEL_ENQUEUE: "",
      LABEL_PRIORITY_EXTREME: "priority-extreme", LABEL_PRIORITY_HIGH: "priority-high", LABEL_PRIORITY_LOW: "priority-low",
      LABEL_PRIORITY_MEDIUM: "priority-medium", LABEL_QA_APPROVED: "qa-approved", LABEL_QA_FAILED: "qa-failed", LABEL_QA_GATE: "needs-qa",
      LABEL_QA_IN_PROGRESS: "qa", LABEL_QA_SELF_VERIFIED: "qa-self-verified", LABEL_QA_SKIP: "skip-qa", LABEL_REVIEW: "review",
      LABEL_RISK_HIGH: "risk-high", LABEL_RISK_LOW: "risk-low", LABEL_RISK_MEDIUM: "risk-medium",
      PIPELINE_LABELS: "review changes-requested qa qa-failed merge-queue do-not-merge blocked", QA_GATE_LABEL: "needs-qa",
    }, "no labels.roles: every role keeps today's name");
    assert.equal(roles({ labels: { pipeline: ["review", "custom"] }, qaGateLabel: "needs-human-qa" }).PIPELINE_LABELS, "review custom",
      "no labels.roles: a configured labels.pipeline still drives the pipeline group");
    assert.equal(roles({ qaGateLabel: "needs-human-qa" }).QA_GATE_LABEL, "needs-human-qa", "qaGateLabel still names the gate");
    const custom = roles({ labels: { roles: { approved: "approved", qaFailed: null, enqueue: "queue", priority: null, risk: { low: null }, claim: null, holds: ["do-not-merge"] } } });
    assert.equal(custom.LABEL_APPROVED, "approved");
    assert.equal(custom.LABEL_ENQUEUE, "queue");
    assert.equal(custom.LABEL_QA_FAILED, "do-not-merge", "a null qaFailed falls back to the first hold");
    assert.equal(custom.HOLD_LABELS, "do-not-merge");
    assert.equal(custom.PIPELINE_LABELS, "review changes-requested qa approved do-not-merge", "null roles leave the pipeline group");
    assert.equal(custom.LABEL_PRIORITY_HIGH, "", "a null priority role sets no priority");
    assert.equal(custom.LABEL_RISK_LOW, "", "a null level is unused");
    assert.equal(custom.LABEL_RISK_HIGH, "risk-high", "a missing level keeps its default name");
    assert.equal(custom.LABEL_CLAIM, "");
    assert.equal(roles({ labels: { roles: { qaGate: null } } }).QA_GATE_LABEL, "", "a null qaGate without qaGateLabel turns the gate off");
    for (const bad of [{ review: "two words" }, { holds: "blocked" }, { review: 3 }, "x"]) {
      assert.equal(roles({ labels: { roles: bad } }), null, `invalid labels.roles ${JSON.stringify(bad)} must stop`);
    }

    // ensure-label-taxonomy: one roles snippet in every shipped descriptor
    const descriptors = ["github", "gitlab", "forgejo"].map((name) => `skills/om-setup-agent-pipeline/references/trackers/${name}.md`);
    const taxonomies = descriptors.map((path) => read(path).match(/^fsh_role_taxonomy\(\) \{[\s\S]*?^\}$/m)?.[0]);
    taxonomies.forEach((fn, i) => assert.ok(fn, `${descriptors[i]}: fsh_role_taxonomy not found`));
    assert.ok(taxonomies.every((fn) => fn === taxonomies[0]), "fsh_role_taxonomy must be identical in every descriptor");
    assert.equal(read(".ai/trackers/github.md"), read(descriptors[0]), ".ai/trackers/github.md must match the shipped descriptor");
    const taxonomy = (config) => {
      writeFileSync(join(dir, "c.json"), JSON.stringify(config));
      const result = spawnSync("bash", ["-c", `set -euo pipefail\nCONFIG="${dir}/c.json"\n${taxonomies[0]}\nfsh_role_taxonomy`], { encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout.trim().split("\n").map((line) => line.split("|"));
    };
    const defaultSet = read(descriptors[0]).match(/Without `labels\.roles`, create the default set:\n```bash\n([\s\S]*?)```/)[1].split("\n")
      .map((line) => line.match(/^gh label create (\S+)/)?.[1]).filter((name) => name && !/^(do-not-close|"\$\{|automerge-)/.test(name));
    assert.deepEqual(taxonomy({ labels: { roles: {} } }).map(([name]) => name).sort(), [...defaultSet].sort(),
      "empty labels.roles: the same role and category labels as the default set");
    const names = taxonomy({ labels: { roles: { approved: "approved", qaFailed: null, priority: null, enqueue: "queue", holds: ["blocked"] },
      category: ["bug"], extra: ["automerge", { name: "x", color: "#123456", description: "d" }] } });
    const byName = Object.fromEntries(names.map(([name, color, description]) => [name, [color, description]]));
    for (const gone of ["merge-queue", "qa-failed", "priority-high", "do-not-merge", "feature", "do-not-close"]) {
      assert.ok(!(gone in byName), `taxonomy with roles must not create ${gone}`);
    }
    for (const kept of ["approved", "queue", "blocked", "bug", "automerge", "review", "needs-qa", "risk-high"]) {
      assert.ok(kept in byName, `taxonomy with roles must create ${kept}`);
    }
    assert.deepEqual(byName.x, ["#123456", "d"], "labels.extra keeps its color and description");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // Renamed roles reach the FSH gate snippets.
  const renamed = { LABEL_QA_FAILED: "qa-ko", HOLD_LABELS: "hold qa-ko", LABEL_QA_IN_PROGRESS: "", LABEL_APPROVED: "approved", LABEL_CHANGES_REQUESTED: "changes-requested" };
  const hold = (json) => spawnSync("bash", ["-c", `set -euo pipefail\n${holdCheck}\nprintf '%s' "$PIPELINE_HOLD"`],
    { encoding: "utf8", env: { ...process.env, ...renamed, PR_JSON: json } }).stdout;
  assert.equal(hold(labels("qa-ko", "hold")), "qa-ko", "renamed qaFailed is a hold and wins");
  assert.equal(hold(labels("hold")), "hold");
  assert.equal(hold(labels("qa-failed", "qa")), "none", "default names are not holds once renamed, nor is a null qaInProgress");
  const reviewed = (labelName) => spawnSync("bash", ["-c", `set -euo pipefail\n${gate}\nprintf '%s' "$FSH_REVIEWED"`],
    { encoding: "utf8", env: { ...process.env, ...renamed, PR_JSON: JSON.stringify(pr([], { labels: [{ name: labelName }] })), AUTHOR_PERMISSION: "" } }).stdout;
  assert.equal(reviewed("approved"), "true", "review gate: the renamed approved role counts as reviewed");
  assert.equal(reviewed("merge-queue"), "false", "review gate: the default name no longer counts once renamed");

  // Merging skills hand a merge to the queue label when one is configured.
  for (const path of ["skills/om-approve-merge-pr/SKILL.md", "skills/om-auto-merge-buddy/references/merge-summary.md", "skills/om-merge-buddy/SKILL.md"]) {
    assert.match(read(path), /LABEL_ENQUEUE[\s\S]{0,200}references\/fsh-label-roles\.md/, `${path}: must apply LABEL_ENQUEUE instead of merging`);
  }
}

// --- reviewBypassAuthors: listed authors merge without peer review (references/fsh-review-bypass.md) ---
{
  const skills = ["om-approve-merge-pr", "om-merge-buddy", "om-auto-merge-buddy"];
  const loaderOf = (path) => read(path).match(/^\s*(REVIEW_BYPASS_AUTHORS=\$\(jq .*?"\$CONFIG"\))/m)?.[1];
  const loaders = [...skills.map((name) => `skills/${name}/references/agentic-setup.md`), "skills/om-setup-agent-pipeline/references/config-capabilities.md"]
    .map((path) => [path, loaderOf(path)]);
  for (const [path, loader] of loaders) {
    assert.ok(loader, `${path}: REVIEW_BYPASS_AUTHORS loader not found`);
    assert.equal(loader, loaders[0][1], `${path}: loader must match om-approve-merge-pr's`);
  }
  const docs = skills.map((name) => read(`skills/${name}/references/fsh-review-bypass.md`));
  const shared = (doc) => doc.split(/^## /m)[0];
  docs.forEach((doc, i) => assert.equal(shared(doc), shared(docs[0]), `${skills[i]}: shared part of fsh-review-bypass.md must match`));
  for (const path of ["skills/om-approve-merge-pr/SKILL.md", "skills/om-merge-buddy/SKILL.md", "skills/om-auto-merge-buddy/references/independent-review.md"]) {
    assert.match(read(path), /reviewBypassAuthors[^\n]*references\/fsh-review-bypass\.md/, `${path}: must route bypass authors to fsh-review-bypass.md`);
  }
  const match = docs[0].match(/```bash\n([\s\S]*?)```/)?.[1];
  assert.ok(match, "fsh-review-bypass.md: match snippet not found");
  const dir = mkdtempSync(join(tmpdir(), "fsh-review-bypass-"));
  const bypass = (config, author) => {
    writeFileSync(join(dir, "c.json"), JSON.stringify(config));
    const result = spawnSync("bash", ["-c", `set -euo pipefail\nCONFIG="${dir}/c.json"\n${loaders[0][1]}\n${match}\nprintf '%s' "$REVIEW_BYPASS"`],
      { encoding: "utf8", env: { ...process.env, PR_AUTHOR: author } });
    return result.status === 0 ? result.stdout : null;
  };
  try {
    assert.equal(bypass({}, "owner"), "false", "no reviewBypassAuthors: every author needs review");
    assert.equal(bypass({ reviewBypassAuthors: ["Owner", "agent[bot]"] }, "owner"), "true", "logins compare case-insensitively");
    assert.equal(bypass({ reviewBypassAuthors: ["Owner", "agent[bot]"] }, "agent[bot]"), "true");
    assert.equal(bypass({ reviewBypassAuthors: ["Owner"] }, "someone"), "false");
    assert.equal(bypass({ reviewBypassAuthors: ["Owner"] }, ""), "false", "an unknown author never bypasses");
    for (const bad of ["owner", [""], ["two words"], [3], null]) {
      assert.equal(bypass({ reviewBypassAuthors: bad }, "owner"), null, `invalid reviewBypassAuthors ${JSON.stringify(bad)} must stop`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Consumers pin this repo and unpack its GitHub archive with installers that accept only regular
// files and directories: one symlink anywhere in the tree makes every pin of that commit fail.
{
  const tracked = spawnSync("git", ["ls-files", "-s"], { cwd: root, encoding: "utf8" });
  assert.equal(tracked.status, 0, "git ls-files failed");
  const links = tracked.stdout.split("\n").filter((line) => line.startsWith("120000 ")).map((line) => line.split("\t")[1]);
  assert.deepEqual(links, [], `no symlinks in the tree (consumer installers reject them): ${links.join(", ")}`);
}

console.log("FSH fixes OK.");

