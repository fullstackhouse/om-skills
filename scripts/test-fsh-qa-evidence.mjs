// FSH fork: tests for skills/om-setup-agent-pipeline/references/trackers/github-qa-evidence.mjs,
// the helper behind the GitHub descriptor's attach-image-evidence. Pure page logic first, then the
// CLI end to end against a fake `gh` that keeps a tiny Git object store in a JSON file.

import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, lstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  appendEvidenceRound,
  captionFromFilename,
  embedImageLinks,
  evidenceBranchName,
  findUnembedded,
  altText,
  isEvidencePage,
  linkPath,
  nextRoundDir,
  pairImages,
  pngWidth,
  planRebuild,
  renderComment,
  renderEvidencePage,
  resolveLinkTarget,
  screenshotsDeployment,
  selectEvidencePaths,
} from '../skills/om-setup-agent-pipeline/references/trackers/github-qa-evidence.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const SCRIPT = join(root, 'skills/om-setup-agent-pipeline/references/trackers/github-qa-evidence.mjs')
const REPO = 'owner/app'
// The first 24 bytes of a PNG: signature, then the IHDR chunk's length, type and width.
const png = (width) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]), Buffer.from('IHDR'), Buffer.from([width >>> 24, (width >>> 16) & 255, (width >>> 8) & 255, width & 255]), Buffer.alloc(8)])

test('captions come from file names without step prefixes', () => {
  assert.equal(captionFromFilename('step-03-sourcing-filter-applied.png'), 'Sourcing filter applied')
  assert.equal(captionFromFilename('01-challenge.png'), 'Challenge')
  assert.equal(captionFromFilename('profile_security_empty.jpg'), 'Profile security empty')
})

test('one page per PR; a slug only names pages that belong to no PR', () => {
  assert.equal(evidenceBranchName({ pr: '12' }), 'qa-evidence-pr-12')
  assert.equal(evidenceBranchName({ pr: '12', slug: 'checkpoint-3' }), 'qa-evidence-pr-12')
  assert.equal(evidenceBranchName({ slug: 'issue-draft-7' }), 'qa-evidence-issue-draft-7')
  for (const bad of [{ pr: '0' }, { pr: '1; rm' }, { slug: '../x' }, { slug: 'a/b' }, {}]) {
    assert.throws(() => evidenceBranchName(bad), undefined, JSON.stringify(bad))
  }
})

test('only README.md and images at the root or in round-N/ make an evidence page', () => {
  assert.ok(isEvidencePage(['README.md', '01-a.png', 'round-2/01-a.png']))
  assert.ok(!isEvidencePage(['README.md', 'package.json']))
  assert.ok(!isEvidencePage(['README.md', 'pr-5/a.png']))
  assert.ok(!isEvidencePage(['README.md', 'src/app.ts', 'a.png']))
})

test('a published page embeds every image under its caption', () => {
  const page = renderEvidencePage({
    title: 'PR #1 screenshots',
    intro: 'Captured by Playwright.',
    images: [{ file: 'a.png', caption: 'Login' }, { file: 'b.png', caption: 'Locked' }],
  })
  assert.equal(page, '# PR #1 screenshots\n\nCaptured by Playwright.\n\n## Login\n\n![Login](./a.png)\n\n## Locked\n\n![Locked](./b.png)\n')
  assert.deepEqual(findUnembedded({ images: ['a.png', 'b.png'], markdown: new Map([['README.md', page]]), repoSlug: REPO }), [])
})

test('the comment links the page and embeds images only when given', () => {
  assert.equal(renderComment({ body: 'QA passed.\n\n', pageUrl: 'https://x/p' }), 'QA passed.\n\n**[Open the screenshots](https://x/p)**\n')
  assert.match(renderComment({ body: 'b', pageUrl: 'u', inlineImages: [{ caption: 'Login', url: 'https://raw/x.png' }] }), /\n\n!\[Login\]\(https:\/\/raw\/x\.png\)\n$/)
})

test('a before-<file> shot pairs with <file> as a Before | After table; the rest stay single', () => {
  const images = [
    { file: 'before-01-list.png', caption: 'List', width: 640 },
    { file: '01-list.png', caption: 'Order | list', width: 640 },
    { file: '02-new-tab.png', caption: 'New tab' },
    { file: 'before-03-gone.png', caption: 'Gone' },
  ]
  assert.deepEqual(pairImages(images).map((entry) => entry.before ? [entry.caption, entry.before.file, entry.after.file] : [entry.caption, entry.image.file]), [
    ['Order | list', 'before-01-list.png', '01-list.png'],
    ['New tab', '02-new-tab.png'],
    ['Gone', 'before-03-gone.png'],
  ])
  const page = renderEvidencePage({ title: 'PR #1 screenshots', intro: '', images })
  assert.equal(page, [
    '# PR #1 screenshots', '', '## Order | list', '',
    '| Before | After |', '| --- | --- |',
    '| ![Before: Order \\| list](./before-01-list.png) | ![After: Order \\| list](./01-list.png) |', '',
    '## New tab', '', '![New tab](./02-new-tab.png)', '', '## Gone', '', '![Gone](./before-03-gone.png)', '',
  ].join('\n'))
  const files = images.map((image) => image.file)
  assert.deepEqual(findUnembedded({ images: files, markdown: new Map([['README.md', page]]), repoSlug: REPO }), [], 'paired cells count as embedded')
  assert.match(appendEvidenceRound(page, { heading: 'r2', dir: 'round-2', images: images.slice(0, 2) }), /### Order \| list\n\n\| Before \| After \|\n\| --- \| --- \|\n\| !\[Before: Order \\\| list\]\(\.\/round-2\/before-01-list\.png\) \| !\[After: Order \\\| list\]\(\.\/round-2\/01-list\.png\) \|\n$/)
  assert.match(renderComment({ body: 'b', pageUrl: 'u', inlineImages: [{ file: '01-a.png', caption: 'A', width: 400, url: 'https://raw/a' }, { file: 'before-01-a.png', caption: 'x', width: 400, url: 'https://raw/b' }] }), /\| !\[Before: A\]\(https:\/\/raw\/b\) \| !\[After: A\]\(https:\/\/raw\/a\) \|\n$/)
})

test('a sorted file list keeps step order: each pair sits at its after shot', () => {
  const shot = (file) => ({ file, caption: file })
  const order = (files) => pairImages(files.map(shot)).map((entry) => entry.before ? `${entry.before.file}+${entry.after.file}` : entry.image.file)
  assert.deepEqual(order(['before-step-01-a.png', 'before-step-03-c.png', 'step-01-a.png', 'step-02-b.png', 'step-03-c.png']),
    ['before-step-01-a.png+step-01-a.png', 'step-02-b.png', 'before-step-03-c.png+step-03-c.png'])
  assert.deepEqual(order(['before-before-x.png', 'before-x.png', 'x.png']), ['before-before-x.png', 'before-x.png+x.png'], 'a chained name never drops an image')
  assert.deepEqual(order(['before-only.png']), ['before-only.png'])
})

test('a pair wider than a table column, or of unknown width, stacks Before above After', () => {
  assert.equal(pngWidth(png(1280)), 1280)
  assert.equal(pngWidth(Buffer.from('not a png at all, just some bytes')), null)
  assert.equal(pngWidth(png(1280).subarray(0, 20)), null, 'a truncated header has no width')
  const pair = (before, after) => renderEvidencePage({ title: 't', intro: '', images: [{ file: 'before-a.png', caption: 'A', width: before }, { file: 'a.png', caption: 'A', width: after }] })
  assert.match(pair(800, 800), /\| Before \| After \|/, 'up to 800 px sits side by side')
  const stacked = '## A\n\n**Before**\n\n![Before: A](./before-a.png)\n\n**After**\n\n![After: A](./a.png)\n'
  assert.ok(pair(801, 400).endsWith(stacked), 'a wide before stacks')
  assert.ok(pair(400, 1280).endsWith(stacked), 'a wide after stacks')
  assert.ok(pair(null, 400).endsWith(stacked), 'an unknown width stacks')
  assert.deepEqual(findUnembedded({ images: ['before-a.png', 'a.png'], markdown: new Map([['README.md', pair(1280, 1280)]]), repoSlug: REPO }), [])
  const notIhdr = png(640); notIhdr.write('IDAT', 12, 'latin1')
  assert.equal(pngWidth(notIhdr), null, 'a PNG whose first chunk is not IHDR has no width')
  const wide = [{ file: 'before-b.png', caption: 'B', width: 1280 }, { file: 'b.png', caption: 'B', width: 1280 }]
  assert.ok(appendEvidenceRound('# t\n', { heading: 'r2', dir: 'round-2', images: wide }).endsWith('### B\n\n**Before**\n\n![Before: B](./round-2/before-b.png)\n\n**After**\n\n![After: B](./round-2/b.png)\n'), 'rounds stack too')
  assert.ok(renderComment({ body: 'b', pageUrl: 'u', inlineImages: wide.map((image) => ({ ...image, url: `https://raw/${image.file}` })) }).endsWith('**Before**\n\n![Before: B](https://raw/before-b.png)\n\n**After**\n\n![After: B](https://raw/b.png)\n'), 'the public-repo comment stacks too')
})

test('link targets resolve relative paths and links into the same repo', () => {
  assert.equal(resolveLinkTarget('./shots/a.png?raw=true', 'pr-1/README.md', REPO), 'pr-1/shots/a.png')
  assert.equal(resolveLinkTarget('https://github.com/owner/app/blob/qa-evidence-pr-1/pr-1/a.png?raw=true', 'README.md', REPO), 'pr-1/a.png')
  assert.equal(resolveLinkTarget('https://raw.githubusercontent.com/owner/app/qa-evidence-pr-1/a.png', 'README.md', REPO), 'a.png')
  assert.equal(resolveLinkTarget('https://example.com/a.png', 'README.md', REPO), null)
  assert.equal(resolveLinkTarget('%E0%A4%A.png', 'README.md', REPO), null)
})

test('a table of image links is kept verbatim and followed by one embedded section per row', () => {
  const table = [
    '| Screen | Result | File |',
    '|---|---|---|',
    '| Login challenge | pass | [login.png](login.png) |',
    '| Locked | pass | [locked.png](./locked.png) |',
  ]
  const markdown = ['# Evidence', '', 'Intro stays.', '', ...table, '', 'Footer stays.'].join('\n')
  const imageSet = new Set(['login.png', 'locked.png'])
  const converted = embedImageLinks(markdown, 'README.md', REPO, imageSet)
  assert.ok(converted.includes(table.join('\n')))
  assert.match(converted, /Intro stays\./)
  assert.match(converted, /Footer stays\./)
  assert.match(converted, /## Login challenge\n\n!\[Login challenge\]\(\.\/login\.png\)/)
  assert.match(converted, /## Locked\n\n!\[Locked\]\(\.\/locked\.png\)/)
  assert.deepEqual(findUnembedded({ images: [...imageSet], markdown: new Map([['README.md', converted]]), repoSlug: REPO }), [])
})

test('inline links with a description keep the text and embed the image after it', () => {
  const converted = embedImageLinks('- [Empty state](shots/empty.png)\n- [shots/full.png](shots/full.png)', 'README.md', REPO, new Set(['shots/empty.png', 'shots/full.png']))
  assert.match(converted, /Empty state\n\n!\[Empty state\]\(\.\/shots\/empty\.png\)/)
  assert.match(converted, /!\[Full\]\(\.\/shots\/full\.png\)/)
})

test('tables without image links and non-image links are left alone', () => {
  const markdown = '| a | b |\n|---|---|\n| [doc](notes.md) | 1 |\n\nSee [spec](https://example.com).'
  assert.equal(embedImageLinks(markdown, 'README.md', REPO, new Set(['x.png'])), markdown)
})

test('rebuild converts links and writes an index for screenshots no page mentions', () => {
  const updated = planRebuild({
    images: ['pr-2/a.png', 'pr-2/b.png', 'loose/c.png'],
    markdown: new Map([['pr-2/README.md', '# PR 2\n\n- [a.png](a.png)\n']]),
    repoSlug: REPO,
    title: 'qa-evidence-pr-2 screenshots',
  })
  assert.deepEqual([...updated.keys()].sort(), ['loose/README.md', 'pr-2/README.md'])
  assert.match(updated.get('pr-2/README.md'), /!\[A\]\(\.\/a\.png\)/)
  assert.match(updated.get('pr-2/README.md'), /## B\n\n!\[B\]\(\.\/b\.png\)/)
  assert.match(updated.get('loose/README.md'), /^# qa-evidence-pr-2 screenshots\n\n## C\n\n!\[C\]\(\.\/c\.png\)/)
})

test('rebuild of a conforming page changes nothing', () => {
  const page = renderEvidencePage({ title: 't', intro: '', images: [{ file: 'a.png', caption: 'A' }] })
  assert.equal(planRebuild({ images: ['a.png'], markdown: new Map([['README.md', page]]), repoSlug: REPO, title: 't' }).size, 0)
})

test('the detector reports images that are only linked or not mentioned', () => {
  const markdown = new Map([['README.md', '[a.png](a.png)\n\n<img src="./b.png" width="400">']])
  assert.deepEqual(findUnembedded({ images: ['a.png', 'b.png', 'c.png'], markdown, repoSlug: REPO }), ['a.png', 'c.png'])
})

test('step numbers prefix the section and image columns label each image, including empty ones', () => {
  const markdown = [
    '## Scenario',
    '',
    '| # | Step | Before | After |',
    '|---|---|---|---|',
    '| 1 | Open Products | [01.png](before/01.png) | [filtered empty](after/01.png); undo → [all back](after/01b.png) |',
    '| 2 | Search | — | [02.png](after/02.png) |',
  ].join('\n')
  const converted = embedImageLinks(markdown, 'pr-1/README.md', REPO, new Set(['pr-1/before/01.png', 'pr-1/after/01.png', 'pr-1/after/01b.png', 'pr-1/after/02.png']))
  assert.match(converted, /\| 2 \| Search \| — \|/)
  assert.match(converted, /### 1\. Open Products\n\n\*\*Before\*\*\n\n!\[Before\]\(\.\/before\/01\.png\)\n\n\*\*After\*\* — filtered empty\n\n!\[filtered empty\]\(\.\/after\/01\.png\)\n\n\*\*After\*\* — all back\n\n!\[all back\]\(\.\/after\/01b\.png\)/)
  assert.match(converted, /### 2\. Search\n\n\*\*Before:\*\* —\n\n\*\*After\*\*\n\n!\[After\]\(\.\/after\/02\.png\)/)
})

test('with shared history only the files the branch added are evidence', () => {
  const selected = selectEvidencePaths({ branchPaths: ['README.md', 'pr-1/a.png', 'pr-1/README.md'], addedPaths: new Set(['pr-1/a.png', 'pr-1/README.md']), defaultPaths: new Set() })
  assert.deepEqual(selected, ['pr-1/a.png', 'pr-1/README.md'])
})

test('without shared history a repo copy yields only new paths and pages beside new screenshots', () => {
  const defaultPaths = new Set(['README.md', 'docs/guide.md', 'docs/shot.png', 'package.json'])
  const copy = selectEvidencePaths({ branchPaths: ['README.md', 'docs/guide.md', 'docs/shot.png', 'package.json', 'qa/pr-1.png'], addedPaths: null, defaultPaths })
  assert.deepEqual(copy, ['qa/pr-1.png'])
  const pure = selectEvidencePaths({ branchPaths: ['README.md', 'a.png'], addedPaths: null, defaultPaths })
  assert.deepEqual(pure, ['README.md', 'a.png'])
})

test('a second QA round appends a dated section and keeps the first round embedded', () => {
  const first = renderEvidencePage({ title: 'PR #1 screenshots', intro: '', images: [{ file: '01-list.png', caption: 'List' }] })
  const dir = nextRoundDir(['README.md', '01-list.png'])
  assert.equal(dir, 'round-2')
  const page = appendEvidenceRound(first, { heading: '2026-11-30, round 2', intro: 'After review fixes.', dir, images: [{ file: '01-list.png', caption: 'List again' }] })
  assert.ok(page.startsWith(first.trimEnd()))
  assert.match(page, /\n\n## 2026-11-30, round 2\n\nAfter review fixes\.\n\n### List again\n\n!\[List again\]\(\.\/round-2\/01-list\.png\)\n$/)
  const markdown = new Map([['README.md', page]])
  assert.deepEqual(findUnembedded({ images: ['01-list.png', 'round-2/01-list.png'], markdown, repoSlug: REPO }), [])
  assert.equal(planRebuild({ images: ['01-list.png', 'round-2/01-list.png'], markdown, repoSlug: REPO, title: 't' }).size, 0)
})

test('round directories count up past the existing ones', () => {
  assert.equal(nextRoundDir(['README.md', 'a.png', 'round-2/a.png', 'round-3/a.png']), 'round-4')
})

// --- The CLI end to end, against a fake gh ---------------------------------------------------

const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs')
const crypto = require('node:crypto')
const file = process.env.FAKE_GH_STATE
const s = JSON.parse(fs.readFileSync(file, 'utf8'))
const save = () => fs.writeFileSync(file, JSON.stringify(s))
const args = process.argv.slice(2)
const input = () => fs.readFileSync(0, 'utf8')
const out = (value) => { process.stdout.write(JSON.stringify(value)); save() }
const fail = (message) => { process.stderr.write(message); save(); process.exit(1) }
const id = (value) => crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex')
s.calls.push(args.slice(0, 4).join(' '))
if (args[0] === 'pr' && args[1] === 'comment') {
  s.comments.push({ pr: args[2], body: input() })
  process.stdout.write('https://github.com/' + s.repo + '/pull/' + args[2] + '#issuecomment-' + s.comments.length + '\\n')
  save()
} else if (args[0] === 'api') {
  const method = args[2]
  const [endpoint, query] = args[3].split('?')
  const base = 'repos/' + s.repo
  if (!endpoint.startsWith(base)) fail('wrong repo ' + endpoint)
  const rest = endpoint.slice(base.length)
  const body = args.includes('--input') ? JSON.parse(input()) : undefined
  let m
  if (rest === '' && method === 'GET') out({ default_branch: 'main', private: s.private })
  else if ((m = rest.match(/^\\/git\\/ref\\/heads\\/(.+)$/)) && method === 'GET') s.refs[m[1]] ? out({ object: { sha: s.refs[m[1]] } }) : fail('gh: Not Found (HTTP 404)')
  else if ((m = rest.match(/^\\/git\\/trees\\/(.+)$/)) && method === 'GET') {
    const commit = s.commits[s.refs[m[1]] ?? m[1]]
    const tree = s.trees[commit ? commit.tree : m[1]]
    tree ? out({ truncated: (s.truncated || []).includes(m[1]), tree: Object.entries(tree).map(([path, sha]) => ({ path, sha, type: 'blob' })) }) : fail('gh: Not Found (HTTP 404)')
  } else if ((m = rest.match(/^\\/git\\/blobs\\/(.+)$/)) && method === 'GET') out({ content: s.blobs[m[1]], encoding: 'base64' })
  else if (rest === '/git/blobs' && method === 'POST') { const sha = id(body.content); s.blobs[sha] = body.content; out({ sha }) }
  else if (rest === '/git/trees' && method === 'POST') {
    const tree = { ...(body.base_tree ? s.trees[body.base_tree] : {}) }
    for (const entry of body.tree) tree[entry.path] = entry.sha
    const sha = id(tree); s.trees[sha] = tree; out({ sha })
  } else if (rest === '/git/commits' && method === 'POST') { const sha = id(body); s.commits[sha] = body; out({ sha }) }
  else if ((m = rest.match(/^\\/git\\/commits\\/(.+)$/)) && method === 'GET') out({ tree: { sha: s.commits[m[1]].tree } })
  else if (s.race && rest.startsWith('/git/refs') && method !== 'GET') {
    // Another run wins the race: it lands its own page first, and this write is rejected.
    s.race = false
    const name = rest === '/git/refs' ? body.ref.replace('refs/heads/', '') : rest.replace('/git/refs/heads/', '')
    s.blobs.br = Buffer.from('# other run\\n').toString('base64'); s.blobs.bo = 'eA=='
    const tree = { 'README.md': 'br', 'other.png': 'bo' }
    s.trees.tr = tree; s.commits.cr = { tree: 'tr', parents: s.refs[name] ? [s.refs[name]] : [] }; s.refs[name] = 'cr'
    fail('gh: Reference update failed (HTTP 422)')
  } else if (rest === '/git/refs' && method === 'POST') {
    const name = body.ref.replace('refs/heads/', '')
    if (s.refs[name]) fail('gh: Reference already exists (HTTP 422)')
    s.refs[name] = body.sha; out({})
  } else if ((m = rest.match(/^\\/git\\/refs\\/heads\\/(.+)$/)) && method === 'PATCH') {
    if (body.force !== false) fail('force must be false')
    if (!s.commits[body.sha].parents.includes(s.refs[m[1]])) fail('gh: Update is not a fast forward (HTTP 422)')
    s.refs[m[1]] = body.sha; out({})
  } else if ((m = rest.match(/^\\/pulls\\/(\\d+)$/)) && method === 'GET') {
    if (s.prState === 'unreadable') fail('gh: Bad credentials (HTTP 401)')
    out({ number: Number(m[1]), state: s.prState === 'open' ? 'open' : 'closed', merged: s.prState === 'merged', head: { sha: 'head' + m[1] } })
  }
  else if (rest === '/deployments' && method === 'POST') {
    if (s.deployFails) fail('gh: Resource not accessible by integration (HTTP 403)')
    s.deployments.push({ ...body, statuses: [] }); out({ id: s.deployments.length })
  } else if ((m = rest.match(/^\\/deployments\\/(\\d+)\\/statuses$/)) && method === 'POST') { s.deployments[Number(m[1]) - 1].statuses.push(body); out({}) }
  else if (rest.startsWith('/compare/')) fail('gh: No common ancestor between main and the branch (HTTP 404)')
  else fail('unhandled ' + method + ' ' + endpoint)
} else fail('unhandled ' + args.join(' '))
`

function sandbox({ isPrivate = true, deployFails = false, prState = 'open' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'fsh-qa-evidence-'))
  writeFileSync(join(dir, 'gh'), FAKE_GH)
  chmodSync(join(dir, 'gh'), 0o755)
  const state = join(dir, 'state.json')
  const mainTree = { 'README.md': 'cmVwbw==', 'src/app.js': 'eA==' }
  writeFileSync(state, JSON.stringify({
    repo: REPO, private: isPrivate, deployFails, prState, calls: [], comments: [], deployments: [], blobs: {},
    trees: { t0: mainTree }, commits: { c0: { tree: 't0', parents: [] } }, refs: { main: 'c0' },
  }))
  for (const name of ['01-login.png', '02-locked.png', 'Screenshot 1 at 10.15 (2).png']) writeFileSync(join(dir, name), Buffer.concat([png(600), Buffer.from(name)]))
  writeFileSync(join(dir, 'comment.md'), '🤖 `om-auto-qa-pr` — evidence\n\nQA passed.\n')
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, '--repo', REPO, ...args], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_GH_STATE: state },
  })
  const read = () => JSON.parse(readFileSync(state, 'utf8'))
  const tree = (branch) => { const s = read(); return s.trees[s.commits[s.refs[branch]].tree] }
  const text = (branch, path) => Buffer.from(read().blobs[tree(branch)[path]], 'base64').toString('utf8')
  return { dir, run, read, tree, text, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('publish writes a history-free page, comments a link, and appends later rounds', () => {
  const box = sandbox()
  try {
    const first = box.run('publish', '--pr', '7', '--comment-file', 'comment.md', '01-login.png', '02-locked.png')
    assert.equal(first.status, 0, first.stderr)
    assert.equal(first.stdout, 'page: https://github.com/owner/app/blob/qa-evidence-pr-7/README.md\ncomment: https://github.com/owner/app/pull/7#issuecomment-1\n')
    let state = box.read()
    assert.deepEqual(state.commits[state.refs['qa-evidence-pr-7']].parents, [], 'the page starts with a root commit, not a copy of the repo')
    assert.deepEqual(Object.keys(box.tree('qa-evidence-pr-7')).sort(), ['01-login.png', '02-locked.png', 'README.md'])
    assert.equal(box.text('qa-evidence-pr-7', 'README.md'), '# PR #7 screenshots\n\n## Login\n\n![Login](./01-login.png)\n\n## Locked\n\n![Locked](./02-locked.png)\n')
    assert.equal(state.comments[0].pr, '7')
    assert.match(state.comments[0].body, /QA passed\.\n\n\*\*\[Open the screenshots\]\(https:\/\/github\.com\/owner\/app\/blob\/qa-evidence-pr-7\/README\.md\)\*\*\n$/)
    assert.doesNotMatch(state.comments[0].body, /raw\.githubusercontent/, 'a private repo gets no raw image URLs')

    const second = box.run('publish', '--pr', '7', '--title', 'after fixes', '01-login.png')
    assert.equal(second.status, 0, second.stderr)
    state = box.read()
    const head = state.refs['qa-evidence-pr-7']
    assert.equal(state.commits[head].parents.length, 1, 'a later round moves the page forward, never force-pushes')
    assert.ok(box.tree('qa-evidence-pr-7')['round-2/01-login.png'], 'round 2 lands in its own directory')
    assert.match(box.text('qa-evidence-pr-7', 'README.md'), /^# PR #7 screenshots\n[\s\S]*\n## \d{4}-\d{2}-\d{2}, round 2 — after fixes\n\n### Login\n\n!\[Login\]\(\.\/round-2\/01-login\.png\)\n$/)
    assert.equal(state.comments.length, 1, 'no comment without --comment-file')

    const check = box.run('check', '--pr', '7')
    assert.equal(check.status, 0, check.stderr)
    assert.match(check.stdout, /qa-evidence-pr-7: ok \(3 screenshots embedded\)/)

    const replaced = box.run('publish', '--pr', '7', '--replace', '02-locked.png')
    assert.equal(replaced.status, 0, replaced.stderr)
    assert.deepEqual(Object.keys(box.tree('qa-evidence-pr-7')).sort(), ['02-locked.png', 'README.md'])
    assert.deepEqual(box.read().commits[box.read().refs['qa-evidence-pr-7']].parents, [head], '--replace starts the page over on top of the old one')
  } finally {
    box.done()
  }
})

test('a PR page gets a Screenshots deployment on the head commit, one environment per PR', () => {
  assert.deepEqual(screenshotsDeployment({ pr: '7', sha: 'abc' }), {
    ref: 'abc', environment: 'screenshots/pr-7', description: 'Screenshots',
    transient_environment: true, production_environment: false, auto_merge: false, required_contexts: [],
  })
  const box = sandbox()
  try {
    const result = box.run('publish', '--pr', '7', '01-login.png')
    assert.equal(result.status, 0, result.stderr)
    const [deployment] = box.read().deployments
    assert.equal(deployment.ref, 'head7', 'deployed on the PR head')
    assert.equal(deployment.environment, 'screenshots/pr-7')
    assert.deepEqual(deployment.statuses, [{ state: 'success', environment_url: 'https://github.com/owner/app/blob/qa-evidence-pr-7/README.md' }])
    assert.equal(box.run('publish', '--slug', 'draft-1', '01-login.png').status, 0)
    assert.equal(box.read().deployments.length, 1, 'a page for no PR gets no deployment')
  } finally {
    box.done()
  }
})

test('a failed deployment warns and the page and comment still publish', () => {
  const box = sandbox({ deployFails: true })
  try {
    const result = box.run('publish', '--pr', '7', '--comment-file', 'comment.md', '01-login.png')
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stderr, /^warning: no Screenshots deployment for PR #7: .*HTTP 403/m)
    assert.match(result.stdout, /^page: .*\ncomment: .*#issuecomment-1\n$/)
    assert.equal(box.read().deployments.length, 0)
  } finally {
    box.done()
  }
})

for (const [prState, why] of [['closed', /the PR is closed$/m], ['merged', /the PR is merged$/m], ['unreadable', /HTTP 401/]]) {
  test(`${prState === "unreadable" ? "an unreadable" : `a ${prState}`} PR gets no Screenshots deployment, and the page and comment still publish`, () => {
    const box = sandbox({ prState })
    try {
      const result = box.run('publish', '--pr', '7', '--comment-file', 'comment.md', '01-login.png')
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stderr, /^warning: no Screenshots deployment for PR #7: /m)
      assert.match(result.stderr, why)
      assert.match(result.stdout, /^page: .*\ncomment: .*#issuecomment-1\n$/)
      assert.equal(box.read().deployments.length, 0)
      assert.equal(box.read().comments.length, 1)
    } finally {
      box.done()
    }
  })
}

test('a public repo also embeds the images in the comment, pinned to the commit', () => {
  const box = sandbox({ isPrivate: false })
  try {
    const result = box.run('publish', '--pr', '3', '--comment-file', 'comment.md', '01-login.png')
    assert.equal(result.status, 0, result.stderr)
    const state = box.read()
    const commit = state.refs['qa-evidence-pr-3']
    assert.match(state.comments[0].body, new RegExp(`!\\[Login\\]\\(https://raw\\.githubusercontent\\.com/owner/app/${commit}/01-login\\.png\\)`))
    writeFileSync(join(box.dir, 'before-02-locked.png'), png(600))
    const paired = box.run('publish', '--pr', '3', '--comment-file', 'comment.md', 'before-02-locked.png', '02-locked.png')
    assert.equal(paired.status, 0, paired.stderr)
    const next = box.read()
    const head = next.refs['qa-evidence-pr-3']
    const raw = `https://raw.githubusercontent.com/owner/app/${head}/round-2`
    assert.ok(next.comments[1].body.endsWith(`| Before | After |\n| --- | --- |\n| ![Before: Locked](${raw}/before-02-locked.png) | ![After: Locked](${raw}/02-locked.png) |\n`), next.comments[1].body)
  } finally {
    box.done()
  }
})

test('publish pairs a before shot with its after shot and the page passes check', () => {
  const box = sandbox()
  try {
    writeFileSync(join(box.dir, 'before-01-login.png'), png(600))
    const result = box.run('publish', '--slug', 'pair-test', 'before-01-login.png', '01-login.png', '02-locked.png')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(box.text('qa-evidence-pair-test', 'README.md'), '# pair-test screenshots\n\n## Login\n\n| Before | After |\n| --- | --- |\n| ![Before: Login](./before-01-login.png) | ![After: Login](./01-login.png) |\n\n## Locked\n\n![Locked](./02-locked.png)\n')
    const check = box.run('check', '--slug', 'pair-test')
    assert.equal(check.status, 0, check.stderr)
    assert.match(check.stdout, /ok \(3 screenshots embedded\)/)
  } finally {
    box.done()
  }
})

test('publish reads each PNG width: narrow crops pair in a table, full-page shots stack', () => {
  const box = sandbox()
  try {
    writeFileSync(join(box.dir, 'before-03-list.png'), png(720))
    writeFileSync(join(box.dir, '03-list.png'), png(720))
    writeFileSync(join(box.dir, 'before-04-page.png'), png(1280))
    writeFileSync(join(box.dir, '04-page.png'), png(1280))
    const result = box.run('publish', '--slug', 'widths', 'before-03-list.png', '03-list.png', 'before-04-page.png', '04-page.png')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(box.text('qa-evidence-widths', 'README.md'), '# widths screenshots\n\n## List\n\n| Before | After |\n| --- | --- |\n| ![Before: List](./before-03-list.png) | ![After: List](./03-list.png) |\n\n## Page\n\n**Before**\n\n![Before: Page](./before-04-page.png)\n\n**After**\n\n![After: Page](./04-page.png)\n')
  } finally {
    box.done()
  }
})

test('an older branch that is more than a page is left alone; the page moves to <name>-page', () => {
  const box = sandbox()
  try {
    const state = box.read()
    state.trees.t1 = { 'README.md': 'cmVwbw==', 'src/app.js': 'eA==', 'pr-9/a.png': 'eA==' }
    state.commits.c1 = { tree: 't1', parents: ['c0'] }
    state.refs['qa-evidence-pr-9'] = 'c1'
    writeFileSync(join(box.dir, 'state.json'), JSON.stringify(state))
    const legacy = box.run('check', '--branch', 'qa-evidence-pr-9')
    assert.equal(legacy.status, 1, 'an old branch that only stores the image fails the check')
    assert.match(legacy.stderr, /1 of 1 screenshots are not embedded inline:\n {2}pr-9\/a\.png\nFix: node \.ai\/trackers\/github-qa-evidence\.mjs rebuild --branch qa-evidence-pr-9/)
    const result = box.run('publish', '--pr', '9', '01-login.png')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, 'page: https://github.com/owner/app/blob/qa-evidence-pr-9-page/README.md\n')
    assert.equal(box.read().refs['qa-evidence-pr-9'], 'c1', 'the old branch is not touched')
    assert.deepEqual(Object.keys(box.tree('qa-evidence-pr-9-page')).sort(), ['01-login.png', 'README.md'])
    assert.equal(box.run('publish', '--pr', '9', '02-locked.png').status, 0)
    assert.ok(box.tree('qa-evidence-pr-9-page')['round-2/02-locked.png'], 'the next round finds the -page branch again')
    const check = box.run('check', '--pr', '9')
    assert.equal(check.status, 0, check.stderr)
    assert.match(check.stdout, /qa-evidence-pr-9-page: ok \(2 screenshots embedded\)/)
  } finally {
    box.done()
  }
})

test('a slug publishes a page for no PR, and bad input never reaches gh', () => {
  const box = sandbox()
  try {
    const result = box.run('publish', '--slug', 'issue-draft', '01-login.png')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, 'page: https://github.com/owner/app/blob/qa-evidence-issue-draft/README.md\n')
    const before = box.read().calls.length
    for (const args of [
      ['publish', '--slug', '../x', '01-login.png'],
      ['publish', '--pr', '7'],
      ['publish', '--pr', '7', 'comment.md'],
      ['publish', '--slug', 'x', '--comment-file', 'comment.md', '01-login.png'],
    ]) {
      const bad = box.run(...args)
      assert.equal(bad.status, 1, `${args.join(' ')} must fail`)
    }
    assert.ok(box.read().calls.slice(before).every((call) => !/POST|PATCH/.test(call)), 'rejected input writes nothing')
  } finally {
    box.done()
  }
})

test('file names with spaces and parentheses render: link targets are encoded, alt text escaped', () => {
  assert.equal(linkPath('round-2/Screenshot 1 at 10.15 (2).png'), 'round-2/Screenshot%201%20at%2010.15%20%282%29.png')
  assert.equal(altText('a [b] c'), 'a \\[b\\] c')
  const box = sandbox({ isPrivate: false })
  try {
    const result = box.run('publish', '--pr', '5', '--comment-file', 'comment.md', 'Screenshot 1 at 10.15 (2).png')
    assert.equal(result.status, 0, result.stderr)
    assert.match(box.text('qa-evidence-pr-5', 'README.md'), /\]\(\.\/Screenshot%201%20at%2010\.15%20%282%29\.png\)\n$/)
    assert.match(box.read().comments[0].body, /\/Screenshot%201%20at%2010\.15%20%282%29\.png\)/, 'the raw URL is encoded too')
    assert.equal(box.run('publish', '--pr', '5', 'Screenshot 1 at 10.15 (2).png').status, 0)
    assert.match(box.text('qa-evidence-pr-5', 'README.md'), /\(\.\/round-2\/Screenshot%201%20at%2010\.15%20%282%29\.png\)\n$/)
    const check = box.run('check', '--pr', '5')
    assert.equal(check.status, 0, check.stderr)
    assert.match(check.stdout, /ok \(2 screenshots embedded\)/)
  } finally {
    box.done()
  }
})

test('a legacy branch too large to list is not a page; a page check never reads the default branch', () => {
  const box = sandbox()
  try {
    const state = box.read()
    state.trees.t1 = { 'README.md': 'cmVwbw==', 'src/app.js': 'eA==' }
    state.commits.c1 = { tree: 't1', parents: ['c0'] }
    state.refs['qa-evidence-pr-4'] = 'c1'
    state.truncated = ['qa-evidence-pr-4', 'main']
    writeFileSync(join(box.dir, 'state.json'), JSON.stringify(state))
    const result = box.run('publish', '--pr', '4', '01-login.png')
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, 'page: https://github.com/owner/app/blob/qa-evidence-pr-4-page/README.md\n')
    const check = box.run('check', '--pr', '4')
    assert.equal(check.status, 0, `a page is judged from its own tree, not the (truncated) default branch: ${check.stderr}`)
  } finally {
    box.done()
  }
})

test('a run that loses a race to another writer re-reads the page and appends its round', () => {
  const box = sandbox()
  try {
    const state = box.read()
    state.race = true
    writeFileSync(join(box.dir, 'state.json'), JSON.stringify(state))
    const result = box.run('publish', '--pr', '6', '01-login.png')
    assert.equal(result.status, 0, result.stderr)
    const tree = box.tree('qa-evidence-pr-6')
    assert.ok(tree['other.png'] && tree['round-2/01-login.png'], `the other run's page is kept and this round lands after it: ${Object.keys(tree)}`)
    assert.match(box.text('qa-evidence-pr-6', 'README.md'), /^# other run\n[\s\S]*round-2\/01-login\.png\)\n$/)
  } finally {
    box.done()
  }
})

test('captions come inline or from a file; bracketed captions still pass check', () => {
  const box = sandbox()
  try {
    writeFileSync(join(box.dir, 'captions.json'), JSON.stringify({ '02-locked.png': 'Locked [after 3 tries]' }))
    assert.equal(box.run('publish', '--pr', '8', '--captions', '{"01-login.png": "Signed in"}', '01-login.png').status, 0)
    const second = box.run('publish', '--pr', '8', '--captions', 'captions.json', '02-locked.png')
    assert.equal(second.status, 0, second.stderr)
    const page = box.text('qa-evidence-pr-8', 'README.md')
    assert.match(page, /!\[Signed in\]\(\.\/01-login\.png\)/)
    assert.match(page, /!\[Locked \\\[after 3 tries\\\]\]\(\.\/round-2\/02-locked\.png\)/)
    const check = box.run('check', '--pr', '8')
    assert.equal(check.status, 0, check.stderr)
  } finally {
    box.done()
  }
})

test('links into the repo are decoded like relative ones', () => {
  assert.equal(resolveLinkTarget('https://github.com/owner/app/blob/b/round-2/a%20b.png', 'README.md', 'owner/app'), 'round-2/a b.png')
  assert.equal(resolveLinkTarget('https://raw.githubusercontent.com/owner/app/abc/a%20b.png', 'README.md', 'owner/app'), 'a b.png')
})

test('rebuild only rewrites evidence branches; check --pr finds an older evidence branch', () => {
  const box = sandbox()
  try {
    const state = box.read()
    state.trees.t1 = { 'README.md': 'cmVwbw==', 'src/app.js': 'eA==', 'pr-9/a.png': 'eA==' }
    state.commits.c1 = { tree: 't1', parents: ['c0'] }
    state.refs['qa-evidence-pr-9'] = 'c1'
    state.refs['feature/x'] = 'c1'
    writeFileSync(join(box.dir, 'state.json'), JSON.stringify(state))
    const refused = box.run('rebuild', '--branch', 'feature/x')
    assert.equal(refused.status, 1)
    assert.match(refused.stderr, /rebuild only rewrites qa-evidence-\* branches/)
    assert.equal(box.read().refs['feature/x'], 'c1', "a change's own branch is never rewritten")
    const check = box.run('check', '--pr', '9')
    assert.equal(check.status, 1)
    assert.match(check.stderr, /rebuild --branch qa-evidence-pr-9\n/, 'the hint names the older branch')
  } finally {
    box.done()
  }
})

test('a race on an existing page retries the fast-forward on the new head', () => {
  const box = sandbox()
  try {
    assert.equal(box.run('publish', '--pr', '6', '01-login.png').status, 0)
    const state = box.read()
    state.race = true
    writeFileSync(join(box.dir, 'state.json'), JSON.stringify(state))
    const result = box.run('publish', '--pr', '6', '02-locked.png')
    assert.equal(result.status, 0, result.stderr)
    assert.ok(box.tree('qa-evidence-pr-6')['round-2/02-locked.png'] && box.tree('qa-evidence-pr-6')['other.png'], 'the retry lands on top of the winner')
  } finally {
    box.done()
  }
})

test('rebuild never replaces a README.md that is not evidence; links with titles count; captions stay on one line', () => {
  const plan = planRebuild({ images: ['shot.png'], markdown: new Map(), branchPaths: ['README.md', 'src/app.js', 'shot.png'], repoSlug: 'owner/app', title: 't' })
  assert.deepEqual([...plan.keys()], ['EVIDENCE.md'])
  assert.deepEqual(findUnembedded({ images: ['a.png'], markdown: new Map([['README.md', '![a](./a.png "A")']]), repoSlug: 'owner/app' }), [])
  const box = sandbox()
  try {
    assert.equal(box.run('publish', '--pr', '2', '--captions', '{"01-login.png": "two\\nlines"}', '01-login.png').status, 0)
    assert.match(box.text('qa-evidence-pr-2', 'README.md'), /\n## two lines\n/)
  } finally {
    box.done()
  }
})

test('--branch rejects names that would escape the ref path', () => {
  const box = sandbox()
  try {
    for (const name of ['../main', '-x', '/x', 'a//b', 'x/']) {
      const bad = box.run('check', `--branch=${name}`)
      assert.equal(bad.status, 1, `${name} must be rejected`)
      assert.match(bad.stderr, /invalid branch name/)
    }
  } finally {
    box.done()
  }
})

test('the GitHub descriptors run the helper and the installers ship it', () => {
  const read = (path) => readFileSync(join(root, path), 'utf8')
  for (const path of ['skills/om-setup-agent-pipeline/references/trackers/github.md', '.ai/trackers/github.md']) {
    const section = read(path).match(/#### attach-image-evidence\n[\s\S]*?(?=\n#### )/)?.[0]
    assert.ok(section, `${path}: attach-image-evidence not found`)
    assert.match(section, /^node \.ai\/trackers\/github-qa-evidence\.mjs publish --repo "\$\(tracker_repo\)" --pr \{prNumber\}/m, `${path}: publishes through the helper`)
    assert.doesNotMatch(section, /raw\.githubusercontent\.com\/\$\{OWNER_REPO\}|inline rendering is unavailable/, `${path}: the private-repo fallback is gone`)
  }
  // A regular-file copy, not a symlink: installers that unpack this repo's archive reject symlink entries.
  const ownCopy = join(root, '.ai/trackers/github-qa-evidence.mjs')
  assert.ok(lstatSync(ownCopy).isFile(), "this repo's own helper copy is a regular file")
  assert.equal(readFileSync(ownCopy, 'utf8'), readFileSync(SCRIPT, 'utf8'), "this repo's own descriptor runs the shipped helper, byte for byte")
  assert.match(read('skills/om-setup-agent-pipeline/SKILL.md'), /shipped `<tracker>\.md` and `<tracker>-\*\.mjs` helpers \(a companion's too\) from this skill's `references\/trackers\/` to `\.ai\/trackers\/`/, 'setup installs the helper with the descriptor')
  assert.match(read('skills/om-apply-upgrade-notes/SKILL.md'), /\*\*Helper scripts\*\* shipped beside a descriptor/, 'upgrades install the helper')
  assert.match(read('UPGRADE_NOTES.md'), /\| `\.ai\/trackers\/github-qa-evidence\.mjs`/, 'UPGRADE_NOTES lists the helper as an installed artifact')
  assert.doesNotMatch(readFileSync(SCRIPT, 'utf8'), /\byarn\b|\bnpm (run|exec)\b|from ['"](?!node:|\.)/, 'the helper runs with node alone')
})
