#!/usr/bin/env node
// QA evidence pages for the GitHub tracker descriptor's attach-image-evidence operation.
//
// Images embedded directly in a PR comment only render in a public repository: GitHub serves
// raw.githubusercontent.com URLs of a private repository only with a token. This helper writes the
// images and a README.md that embeds them to a history-free `qa-evidence-pr-<n>` branch, then
// comments a link to that page. GitHub renders the page with the viewer's own login, so it works
// in private repositories too; in a public one the comment also embeds the images directly.
// For a PR it also creates a `Screenshots` deployment on the PR's head commit, so a tool that lists
// a PR's deployments (an inbox, the PR page) links the page without reading any comment.
// before-<file> pairs with <file>: side by side, or stacked when either image is wider than 800 px
// or not a PNG.
//
// Dependency-free (Node 20+ and the gh CLI). Installed next to the descriptor as
// .ai/trackers/github-qa-evidence.mjs. The pure helpers are exported for the tests.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

export const IMAGE_PATTERN = /\.(png|jpe?g|gif|webp)$/i
const INDEX_NAMES = ['README.md', 'index.md']
// The label may hold escaped brackets (`\]`), which altText writes for captions.
const LINK_PATTERN = /(!?)\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_DIVIDER = /^\s*\|[\s:|-]+\|\s*$/
const SLUG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

// ---------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------

export function isImagePath(filePath) {
  return IMAGE_PATTERN.test(filePath)
}

export function isMarkdownPath(filePath) {
  return /\.md$/i.test(filePath)
}

export function captionFromFilename(fileName) {
  const stem = path.posix.basename(fileName).replace(IMAGE_PATTERN, '')
  const words = stem.replace(/^(step-)?\d+[a-z]?[-_]/i, '').replace(/[-_]+/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : stem
}

// One page per PR; a slug names a page that belongs to no PR (an issue, a standalone report).
export function evidenceBranchName({ pr, slug } = {}) {
  if (pr !== undefined && pr !== null && pr !== '') {
    if (!/^[1-9][0-9]*$/.test(String(pr))) throw new Error(`invalid PR number: ${pr}`)
    return `qa-evidence-pr-${pr}`
  }
  if (slug && SLUG_PATTERN.test(slug)) return `qa-evidence-${slug}`
  throw new Error(`pass --pr <number> or a --slug matching ${SLUG_PATTERN}`)
}

// A page this helper wrote holds only README.md and images, at the root or under round-<n>/.
// Anything else means the branch is something else (an older evidence branch copied from the
// default branch, or an unrelated branch); publishing onto it would overwrite its README.md.
export function isEvidencePage(branchPaths) {
  return branchPaths.every((filePath) => filePath === 'README.md' || /^(round-\d+\/)?[^/]+$/.test(filePath) && isImagePath(filePath))
}

// A link target with a space, `#` or `?` in it does not render as an image: encode each segment.
// resolveLinkTarget decodes them again.
export function linkPath(filePath) {
  return filePath.split('/').map((segment) => encodeURIComponent(segment).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/')
}

export function altText(text) {
  return String(text).replace(/([[\]\\])/g, '\\$1')
}

function linkFromIndex(indexPath, filePath) {
  return linkPath(relativeFromIndex(indexPath, filePath))
}

// A before shot is named `before-<after file>` (before-step-03-list.png beside step-03-list.png).
// Each pair becomes one entry at the after shot's place, under its caption (a caption given for the
// before file is not used), so a sorted file list keeps step order. Every other image stays single.
export const BEFORE_PREFIX = 'before-'

export function pairImages(images) {
  const byFile = new Map(images.map((image) => [image.file, image]))
  const beforeOf = new Map()
  for (const image of images) {
    if (!image.file || image.file.startsWith(BEFORE_PREFIX)) continue
    const before = byFile.get(`${BEFORE_PREFIX}${image.file}`)
    if (before) beforeOf.set(image, before)
  }
  const paired = new Set(beforeOf.values())
  return images.filter((image) => !paired.has(image)).map((image) => {
    const before = beforeOf.get(image)
    return before ? { caption: image.caption, before, after: image } : { caption: image.caption, image }
  })
}

// A Before | After table holds two images side by side; up to 800 image pixels each (element crops
// captured at device scale 1) they stay readable there. A wider image (a full page) or one of unknown
// width (not a PNG) stacks Before above After instead, each at the page's full width.
export const PAIR_COLUMN_MAX_WIDTH = 800

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// Pixel width from a PNG's IHDR chunk (it always comes first); null for anything else.
export function pngWidth(buffer) {
  if (buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE) || buffer.toString('latin1', 12, 16) !== 'IHDR') return null
  return buffer.readUInt32BE(16)
}

function fitsColumn(image) {
  return Number.isInteger(image.width) && image.width <= PAIR_COLUMN_MAX_WIDTH
}

// The image part of an entry: one embed, a Before | After table, or Before above After.
export function entryImages(entry, src) {
  if (!entry.before) return [`![${altText(entry.caption)}](${src(entry.image)})`]
  const embed = (side, image) => `![${altText(`${side}: ${entry.caption}`)}](${src(image)})`
  if (!fitsColumn(entry.before) || !fitsColumn(entry.after)) {
    return ['**Before**', '', embed('Before', entry.before), '', '**After**', '', embed('After', entry.after)]
  }
  const cell = (side, image) => embed(side, image).replace(/\|/g, '\\|')
  return ['| Before | After |', '| --- | --- |', `| ${cell('Before', entry.before)} | ${cell('After', entry.after)} |`]
}

export function renderEvidencePage({ title, intro, images }) {
  const lines = [`# ${title}`]
  if (intro && intro.trim()) lines.push('', intro.trim())
  for (const entry of pairImages(images)) {
    lines.push('', `## ${entry.caption}`, '', ...entryImages(entry, (image) => `./${linkPath(image.file)}`))
  }
  return `${lines.join('\n')}\n`
}

export function nextRoundDir(branchPaths) {
  const rounds = branchPaths.map((filePath) => filePath.match(/^round-(\d+)\//)?.[1]).filter(Boolean).map(Number)
  return `round-${Math.max(1, ...rounds) + 1}`
}

export function appendEvidenceRound(page, { heading, intro, dir, images }) {
  const lines = [`## ${heading}`]
  if (intro && intro.trim()) lines.push('', intro.trim())
  for (const entry of pairImages(images)) {
    lines.push('', `### ${entry.caption}`, '', ...entryImages(entry, (image) => `./${dir}/${linkPath(image.file)}`))
  }
  return `${page.replace(/\s*$/, '')}\n\n${lines.join('\n')}\n`
}

export function renderComment({ body, pageUrl, inlineImages = [] }) {
  const parts = [body.trimEnd(), '', `**[Open the screenshots](${pageUrl})**`]
  for (const entry of pairImages(inlineImages)) parts.push('', ...entryImages(entry, (image) => image.url))
  return `${parts.join('\n')}\n`
}

export function resolveLinkTarget(target, indexPath, repoSlug) {
  let cleaned = target.split('#')[0].split('?')[0]
  const blob = repoSlug ? cleaned.match(new RegExp(`^https://github\\.com/${escapeRegExp(repoSlug)}/(?:blob|raw)/[^/]+/(.+)$`)) : null
  const raw = repoSlug ? cleaned.match(new RegExp(`^https://raw\\.githubusercontent\\.com/${escapeRegExp(repoSlug)}/[^/]+/(.+)$`)) : null
  if (!blob && !raw && (/^[a-z]+:/i.test(cleaned) || cleaned.startsWith('/'))) return null
  try {
    cleaned = decodeURIComponent(blob?.[1] ?? raw?.[1] ?? cleaned)
  } catch {
    return null
  }
  if (blob || raw) return cleaned
  return path.posix.normalize(path.posix.join(path.posix.dirname(indexPath), cleaned))
}

export function relativeFromIndex(indexPath, filePath) {
  const relative = path.posix.relative(path.posix.dirname(indexPath), filePath)
  return relative.startsWith('.') ? relative : `./${relative}`
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function splitRow(line) {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

function imageLinksIn(text, indexPath, repoSlug, imageSet) {
  const found = []
  for (const match of text.matchAll(LINK_PATTERN)) {
    const resolved = resolveLinkTarget(match[3], indexPath, repoSlug)
    if (resolved && imageSet.has(resolved)) found.push({ raw: match[0], embedded: match[1] === '!', label: match[2], file: resolved })
  }
  return found
}

export function embeddedImages(markdown, indexPath, repoSlug, imageSet) {
  const embedded = new Set()
  for (const match of markdown.matchAll(LINK_PATTERN)) {
    if (match[1] !== '!') continue
    const resolved = resolveLinkTarget(match[3], indexPath, repoSlug)
    if (resolved && imageSet.has(resolved)) embedded.add(resolved)
  }
  for (const match of markdown.matchAll(/<img[^>]*\ssrc=["']([^"']+)["']/gi)) {
    const resolved = resolveLinkTarget(match[1], indexPath, repoSlug)
    if (resolved && imageSet.has(resolved)) embedded.add(resolved)
  }
  return embedded
}

function linkLabelIsFilename(label, file) {
  const name = path.posix.basename(file)
  const labelName = path.posix.basename(label.trim().replace(/^`|`$/g, ''))
  return !labelName || labelName === name || labelName === name.replace(IMAGE_PATTERN, '')
}

function isOrdinal(cell) {
  return /^#?\d+[a-z]?\.?$/i.test(cell)
}

function convertTable(rows, indexPath, repoSlug, imageSet, level) {
  const [header, , ...body] = rows
  const headers = splitRow(header)
  const hashes = '#'.repeat(level)
  const parsed = body.map((row) => splitRow(row).map((cell, index) => ({ cell, header: headers[index] ?? '', links: imageLinksIn(cell, indexPath, repoSlug, imageSet) })))
  const imageColumns = new Set(parsed.flatMap((cells) => cells.flatMap(({ links }, index) => (links.length ? [index] : []))))
  const out = [...rows, '']
  for (const cells of parsed) {
    if (!cells.some(({ links }) => links.length)) continue
    const textCells = cells.filter(({ cell, links }, index) => cell && !links.length && !imageColumns.has(index))
    const ordinal = textCells.find(({ cell }) => isOrdinal(cell))
    const titleCell = textCells.find(({ cell }) => !isOrdinal(cell))
    const firstLink = cells.find(({ links }) => links.length).links[0]
    const title = titleCell?.cell ?? (linkLabelIsFilename(firstLink.label, firstLink.file) ? captionFromFilename(firstLink.file) : firstLink.label)
    out.push(`${hashes} ${ordinal ? `${ordinal.cell.replace(/^#|\.$/g, '')}. ` : ''}${title}`, '')
    for (const [index, { cell, header: name, links }] of cells.entries()) {
      if (!imageColumns.has(index)) continue
      const column = imageColumns.size > 1 ? name : ''
      if (!links.length) {
        if (column) out.push(`**${column}:** ${cell || '—'}`, '')
        continue
      }
      for (const link of links) {
        const named = linkLabelIsFilename(link.label, link.file) ? '' : link.label
        const label = [column && `**${column}**`, named].filter(Boolean).join(' — ')
        if (label) out.push(label, '')
        out.push(`![${altText(named || column || title)}](${linkFromIndex(indexPath, link.file)})`, '')
      }
    }
  }
  return out
}

function convertLine(line, indexPath, repoSlug, imageSet) {
  return line.replace(LINK_PATTERN, (whole, bang, label, target) => {
    if (bang) return whole
    const resolved = resolveLinkTarget(target, indexPath, repoSlug)
    if (!resolved || !imageSet.has(resolved)) return whole
    const alt = linkLabelIsFilename(label, resolved) ? captionFromFilename(resolved) : label
    const embed = `![${altText(alt)}](${linkFromIndex(indexPath, resolved)})`
    return linkLabelIsFilename(label, resolved) ? embed : `${label}\n\n${embed}\n`
  })
}

export function embedImageLinks(markdown, indexPath, repoSlug, imageSet) {
  const lines = markdown.split('\n')
  const out = []
  let index = 0
  let headingLevel = 1
  while (index < lines.length) {
    const heading = lines[index].match(/^(#{1,6})\s/)
    if (heading) headingLevel = heading[1].length
    if (TABLE_ROW.test(lines[index]) && TABLE_DIVIDER.test(lines[index + 1] ?? '')) {
      const rows = []
      while (index < lines.length && TABLE_ROW.test(lines[index])) rows.push(lines[index++])
      const hasImages = rows.some((row) => imageLinksIn(row, indexPath, repoSlug, imageSet).some((link) => !link.embedded))
      out.push(...(hasImages ? convertTable(rows, indexPath, repoSlug, imageSet, Math.min(Math.max(headingLevel + 1, 2), 6)) : rows))
      continue
    }
    out.push(convertLine(lines[index], indexPath, repoSlug, imageSet))
    index++
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

export function appendImages(markdown, indexPath, files) {
  if (!files.length) return markdown
  const sections = files.map((file) => `## ${captionFromFilename(file)}\n\n![${altText(captionFromFilename(file))}](${linkFromIndex(indexPath, file)})`)
  return `${markdown.replace(/\s*$/, '')}\n\n${sections.join('\n\n')}\n`
}

export function pickIndexPath(dir, markdownPaths) {
  for (const name of INDEX_NAMES) {
    const candidate = dir === '.' ? name : `${dir}/${name}`
    if (markdownPaths.includes(candidate)) return candidate
  }
  return dir === '.' ? 'README.md' : `${dir}/README.md`
}

// `branchPaths`: every file on the branch. An index name taken by a file that is not evidence (a
// README.md copied from the default branch) is never replaced: the section goes to EVIDENCE.md.
export function planRebuild({ images, markdown, repoSlug, title, branchPaths = [] }) {
  const imageSet = new Set(images)
  const updated = new Map()
  for (const [mdPath, content] of markdown) {
    const converted = embedImageLinks(content, mdPath, repoSlug, imageSet)
    if (converted !== content) updated.set(mdPath, converted)
  }
  const current = new Map([...markdown, ...updated])
  const embedded = new Set()
  for (const [mdPath, content] of current) for (const file of embeddedImages(content, mdPath, repoSlug, imageSet)) embedded.add(file)
  const orphansByDir = new Map()
  for (const file of images) {
    if (embedded.has(file)) continue
    const dir = path.posix.dirname(file)
    orphansByDir.set(dir, [...(orphansByDir.get(dir) ?? []), file])
  }
  for (const [dir, files] of orphansByDir) {
    let indexPath = pickIndexPath(dir, [...current.keys()])
    if (!current.has(indexPath) && branchPaths.includes(indexPath)) indexPath = dir === '.' ? 'EVIDENCE.md' : `${dir}/EVIDENCE.md`
    const base = current.get(indexPath) ?? `# ${title}\n`
    const next = appendImages(base, indexPath, [...files].sort((left, right) => left.localeCompare(right)))
    current.set(indexPath, next)
    updated.set(indexPath, next)
  }
  return updated
}

export function findUnembedded({ images, markdown, repoSlug }) {
  const imageSet = new Set(images)
  const embedded = new Set()
  for (const [mdPath, content] of markdown) for (const file of embeddedImages(content, mdPath, repoSlug, imageSet)) embedded.add(file)
  return images.filter((file) => !embedded.has(file))
}

// Which files of a branch are evidence: with history shared with the default branch, the files
// the branch added; without it, new paths plus pages beside new screenshots.
export function selectEvidencePaths({ branchPaths, addedPaths, defaultPaths }) {
  if (addedPaths) return branchPaths.filter((filePath) => addedPaths.has(filePath))
  const fresh = branchPaths.filter((filePath) => !defaultPaths.has(filePath))
  const imageDirs = new Set(fresh.filter(isImagePath).map((filePath) => path.posix.dirname(filePath)))
  return branchPaths.filter((filePath) => !defaultPaths.has(filePath) || (isMarkdownPath(filePath) && imageDirs.has(path.posix.dirname(filePath))))
}

// ---------------------------------------------------------------------------------------------
// GitHub access through the gh CLI
// ---------------------------------------------------------------------------------------------

const USAGE = `Usage (run from the repository root):
  node .ai/trackers/github-qa-evidence.mjs publish (--pr <n> | --slug <slug>) [--title <t>] [--intro-file <md>]
       [--captions <json file or inline JSON>] [--comment-file <md>] [--replace] <image...>
    Writes the images and an embedding README.md to the history-free branch qa-evidence-pr-<n>
    (or qa-evidence-<slug>). An existing page gains a dated round section; --replace starts it
    over. An image named before-<file> pairs with <file> at <file>'s place, under its caption, in a
    Before | After table; the pair stacks (Before above After) when either image is wider than
    800 px or not a PNG.
    With --pr, creates a "Screenshots" deployment (environment screenshots/pr-<n>) on the PR's head
    commit that links the page; a closed or merged PR gets none, and a failure there only warns.
    With --pr and --comment-file, comments the body plus a link to the page on the PR.
    Prints "page: <url>", then "comment: <url>" when it commented.
  node .ai/trackers/github-qa-evidence.mjs check (--pr <n> | --slug <slug> | --branch <b>)
    Exit 0 when every image on the branch is embedded inline.
  node .ai/trackers/github-qa-evidence.mjs rebuild (--pr <n> | --slug <slug> | --branch <b>) [--title <t>] [--dry-run]
    Turns an older evidence branch that only links its images into pages that embed them.
Options: --repo <owner/name> (default: the current repository)`

function gh(args, input) {
  const result = spawnSync('gh', args, { input, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (result.error) throw new Error(`could not run gh: ${result.error.message}`)
  if (result.status !== 0) throw new Error(`gh ${args.slice(0, 4).join(' ')} failed: ${result.stderr.trim()}`)
  return result.stdout
}

function api(endpoint, { method = 'GET', body } = {}) {
  const args = ['api', '-X', method, endpoint]
  if (body !== undefined) args.push('--input', '-')
  const out = gh(args, body === undefined ? undefined : JSON.stringify(body))
  return out.trim() ? JSON.parse(out) : null
}

// Only a 404 means "absent"; any other failure must not be mistaken for a missing branch.
function tryApi(endpoint) {
  try {
    return api(endpoint)
  } catch (error) {
    if (/\(HTTP 404\)/.test(error.message)) return null
    throw error
  }
}

function branchHead(repo, branch) {
  return tryApi(`repos/${repo}/git/ref/heads/${branch}`)?.object?.sha ?? null
}

function treeBlobs(repo, ref, { allowTruncated = false } = {}) {
  const tree = api(`repos/${repo}/git/trees/${ref}?recursive=1`)
  if (tree.truncated && allowTruncated) return null
  if (tree.truncated) throw new Error(`the tree of ${ref} is too large to read in one request`)
  return new Map(tree.tree.filter((entry) => entry.type === 'blob').map((entry) => [entry.path, entry.sha]))
}

function readBlob(repo, sha) {
  return Buffer.from(api(`repos/${repo}/git/blobs/${sha}`).content, 'base64').toString('utf8')
}

function createBlob(repo, buffer) {
  return api(`repos/${repo}/git/blobs`, { method: 'POST', body: { content: buffer.toString('base64'), encoding: 'base64' } }).sha
}

// Never force: a page only ever moves forward, and a new branch starts with a root commit.
function commitFiles({ repo, branch, files, baseTree, parent, message }) {
  const tree = api(`repos/${repo}/git/trees`, {
    method: 'POST',
    body: {
      ...(baseTree ? { base_tree: baseTree } : {}),
      tree: files.map(({ path: filePath, sha }) => ({ path: filePath, mode: '100644', type: 'blob', sha })),
    },
  }).sha
  const commit = api(`repos/${repo}/git/commits`, { method: 'POST', body: { message, tree, parents: parent ? [parent] : [] } }).sha
  if (parent) api(`repos/${repo}/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: commit, force: false } })
  else api(`repos/${repo}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: commit } })
  return commit
}

// The branch a page lives on. An older evidence branch under the same name that holds more than
// a page (a copy of the default branch, images in subfolders) is left alone: the page moves to
// `<name>-page`, so publishing never overwrites that branch's README.md.
function pageBranch(repo, branch) {
  for (const candidate of [branch, `${branch}-page`]) {
    if (!branchHead(repo, candidate)) return candidate
    // A tree too large to list in one request is never a page.
    const blobs = treeBlobs(repo, candidate, { allowTruncated: true })
    if (blobs && isEvidencePage([...blobs.keys()])) return candidate
  }
  throw new Error(`${branch} and ${branch}-page both hold more than an evidence page; run "rebuild --branch ${branch}" for their screenshots`)
}

function pageUrl(repo, branch, filePath) {
  return `https://github.com/${repo}/blob/${branch}/${filePath}`
}

function evidenceFiles(repo, branch) {
  const branchFiles = treeBlobs(repo, branch)
  const branchPaths = [...branchFiles.keys()]
  if (isEvidencePage(branchPaths)) return { ...splitEvidence(repo, [...branchFiles]), branchPaths }
  const defaultBranch = api(`repos/${repo}`).default_branch
  // Unrelated histories make compare fail (404); any failure here only means "read the default tree".
  let comparison = null
  if (branch !== defaultBranch) {
    try {
      comparison = api(`repos/${repo}/compare/${defaultBranch}...${encodeURIComponent(branch)}`)
    } catch {
      comparison = null
    }
  }
  const addedPaths = comparison?.files ? new Set(comparison.files.filter((file) => file.status !== 'removed').map((file) => file.filename)) : null
  const defaultPaths = addedPaths ? new Set() : new Set(treeBlobs(repo, defaultBranch).keys())
  const selected = new Set(selectEvidencePaths({ branchPaths: [...branchFiles.keys()], addedPaths, defaultPaths }))
  return { ...splitEvidence(repo, [...branchFiles].filter(([filePath]) => selected.has(filePath))), branchPaths }
}

function splitEvidence(repo, changed) {
  const images = changed.filter(([filePath]) => isImagePath(filePath)).map(([filePath]) => filePath).sort((left, right) => left.localeCompare(right))
  const markdown = new Map(changed.filter(([filePath]) => isMarkdownPath(filePath)).map(([filePath, sha]) => [filePath, readBlob(repo, sha)]))
  return { images, markdown }
}

// Two runs on one PR can read the same head; the loser's fast-forward fails with a 422. Re-read
// the page and build the round again on the new head.
function withRetry(attempt, tries = 3) {
  for (let left = tries; ; left--) {
    try {
      return attempt()
    } catch (error) {
      if (left <= 1 || !/\(HTTP 422\)/.test(error.message)) throw error
    }
  }
}

function publish(repo, options, imagePaths) {
  const named = evidenceBranchName(options)
  if (options['comment-file'] && !options.pr) throw new Error('--comment-file needs --pr')
  if (!imagePaths.length) throw new Error('publish needs at least one image')
  for (const imagePath of imagePaths) {
    if (!isImagePath(imagePath)) throw new Error(`not an image: ${imagePath}`)
    if (!fs.statSync(imagePath).size) throw new Error(`empty image: ${imagePath}`)
  }
  const names = imagePaths.map((imagePath) => path.basename(imagePath))
  const duplicate = names.find((name, index) => names.indexOf(name) !== index)
  if (duplicate) throw new Error(`two images share the file name ${duplicate}`)
  const captions = options.captions
    ? JSON.parse(options.captions.trim().startsWith('{') ? options.captions : fs.readFileSync(options.captions, 'utf8'))
    : {}
  const images = imagePaths.map((imagePath) => {
    const file = path.basename(imagePath)
    const buffer = fs.readFileSync(imagePath)
    return { file, caption: String(captions[file] ?? captionFromFilename(file)).replace(/\s+/g, ' ').trim(), width: pngWidth(buffer), sha: createBlob(repo, buffer) }
  })
  const intro = options['intro-file'] ? fs.readFileSync(options['intro-file'], 'utf8') : ''
  const label = options.pr ? `PR #${options.pr}` : options.slug
  const title = options.title ?? `${label} screenshots`
  const { branch, commit, placed } = withRetry(() => {
    const branch = pageBranch(repo, named)
    const parent = branchHead(repo, branch)
    const existing = parent ? treeBlobs(repo, parent) : new Map()
    if (!isEvidencePage([...existing.keys()])) throw new Error(`${branch} changed under this run and is no longer an evidence page`)
    let commit
    let placed
    if (!parent || options.replace) {
      const readme = renderEvidencePage({ title, intro, images })
      placed = images.map((image) => ({ ...image, path: image.file }))
      const files = [...placed.map(({ path: filePath, sha }) => ({ path: filePath, sha })), { path: 'README.md', sha: createBlob(repo, Buffer.from(readme)) }]
      commit = commitFiles({ repo, branch, files, parent, message: `evidence: ${label} screenshots` })
    } else {
      const dir = nextRoundDir([...existing.keys()])
      const date = new Date().toISOString().slice(0, 10)
      const heading = `${date}, ${dir.replace('-', ' ')}${options.title ? ` — ${options.title}` : ''}`
      const page = existing.has('README.md') ? readBlob(repo, existing.get('README.md')) : `# ${label} screenshots\n`
      const readme = appendEvidenceRound(page, { heading, intro, dir, images })
      placed = images.map((image) => ({ ...image, path: `${dir}/${image.file}` }))
      const files = [...placed.map(({ path: filePath, sha }) => ({ path: filePath, sha })), { path: 'README.md', sha: createBlob(repo, Buffer.from(readme)) }]
      const baseTree = api(`repos/${repo}/git/commits/${parent}`).tree.sha
      commit = commitFiles({ repo, branch, files, baseTree, parent, message: `evidence: ${label} screenshots, ${dir}` })
    }
    return { branch, commit, placed }
  })
  const url = pageUrl(repo, branch, 'README.md')
  console.log(`page: ${url}`)
  if (options.pr) deployScreenshots(repo, options.pr, url)
  if (options['comment-file']) {
    // A public repository serves raw files to anyone, so the comment can show the images too.
    // Pin them to this commit: a later round or --replace must not change what this comment shows.
    const isPrivate = api(`repos/${repo}`).private !== false
    const inlineImages = isPrivate ? [] : placed.map(({ file, caption, width, path: filePath }) => ({ file, caption, width, url: `https://raw.githubusercontent.com/${repo}/${commit}/${linkPath(filePath)}` }))
    const body = renderComment({ body: fs.readFileSync(options['comment-file'], 'utf8'), pageUrl: url, inlineImages })
    const commentUrl = gh(['pr', 'comment', String(options.pr), '--repo', repo, '--body-file', '-'], body).trim().split('\n').pop()
    console.log(`comment: ${commentUrl}`)
  }
}

// The deployment a page gets on its PR's head commit, in an environment of its own PR so PRs'
// links never mix. It is transient, so GitHub inactivates no earlier deployment, this PR's or any
// other's: a later round on the same head adds a second link to the same page, which a reader that
// keys links by URL shows once.
export function screenshotsDeployment({ pr, sha }) {
  return {
    ref: sha,
    environment: `screenshots/pr-${pr}`,
    description: 'Screenshots',
    transient_environment: true,
    production_environment: false,
    auto_merge: false,
    required_contexts: [],
  }
}

// A missing deployment costs a link, never the evidence: warn and go on. A closed PR gets none:
// it is no longer under review, and a tool that retires a PR's links when it closes has already
// run, so a link made now would stay live.
function deployScreenshots(repo, pr, url) {
  try {
    const pull = api(`repos/${repo}/pulls/${pr}`)
    if (pull.state !== 'open') {
      console.error(`warning: no Screenshots deployment for PR #${pr}: the PR is ${pull.merged ? 'merged' : 'closed'}`)
      return
    }
    const sha = pull.head.sha
    const deployment = api(`repos/${repo}/deployments`, { method: 'POST', body: screenshotsDeployment({ pr, sha }) })
    api(`repos/${repo}/deployments/${deployment.id}/statuses`, { method: 'POST', body: { state: 'success', environment_url: url } })
  } catch (error) {
    console.error(`warning: no Screenshots deployment for PR #${pr}: ${error instanceof Error ? error.message : error}`)
  }
}

function resolveBranch(repo, options, { legacy = false } = {}) {
  if (options.branch) {
    const name = options.branch
    if (!/^[A-Za-z0-9._/-]+$/.test(name) || /^[-/]|\/$|\.\.|\/\//.test(name)) throw new Error(`invalid branch name: ${name}`)
    return options.branch
  }
  const named = evidenceBranchName(options)
  return legacy ? named : pageBranch(repo, named)
}

function rebuild(repo, options) {
  const branch = resolveBranch(repo, options, { legacy: true })
  // Rebuild commits onto the branch: never let it touch a change's own branch.
  if (!branch.startsWith('qa-evidence-')) throw new Error(`rebuild only rewrites qa-evidence-* branches, not ${branch}`)
  const parent = branchHead(repo, branch)
  if (!parent) throw new Error(`branch ${branch} not found`)
  const { images, markdown, branchPaths } = evidenceFiles(repo, branch)
  if (!images.length) {
    console.log(`${branch}: no screenshots, nothing to rebuild`)
    return
  }
  const updated = planRebuild({ images, markdown, branchPaths, repoSlug: repo, title: options.title ?? `${branch} screenshots` })
  if (!updated.size) {
    console.log(`${branch}: already embeds every screenshot`)
    return
  }
  if (options['dry-run']) {
    for (const [filePath, content] of updated) console.log(`--- ${filePath}\n${content}`)
    return
  }
  const files = [...updated].map(([filePath, content]) => ({ path: filePath, sha: createBlob(repo, Buffer.from(content)) }))
  const baseTree = api(`repos/${repo}/git/commits/${parent}`).tree.sha
  commitFiles({ repo, branch, files, baseTree, parent, message: 'evidence: embed every screenshot inline' })
  for (const filePath of updated.keys()) console.log(pageUrl(repo, branch, filePath))
}

function check(repo, options) {
  let branch = resolveBranch(repo, options)
  // No page yet beside an older evidence branch: check that one, so the rebuild hint names it.
  if (!options.branch && !branchHead(repo, branch) && branchHead(repo, evidenceBranchName(options))) branch = evidenceBranchName(options)
  if (!branchHead(repo, branch)) throw new Error(`branch ${branch} not found`)
  const { images, markdown } = evidenceFiles(repo, branch)
  const missing = findUnembedded({ images, markdown, repoSlug: repo })
  if (!missing.length) {
    console.log(`${branch}: ok (${images.length} screenshots embedded)`)
    return 0
  }
  console.error(`${branch}: ${missing.length} of ${images.length} screenshots are not embedded inline:`)
  for (const file of missing) console.error(`  ${file}`)
  console.error(`Fix: node .ai/trackers/github-qa-evidence.mjs rebuild --branch ${branch}`)
  return 1
}

export function main(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      pr: { type: 'string' },
      slug: { type: 'string' },
      branch: { type: 'string' },
      repo: { type: 'string' },
      title: { type: 'string' },
      captions: { type: 'string' },
      'intro-file': { type: 'string' },
      'comment-file': { type: 'string' },
      'dry-run': { type: 'boolean' },
      replace: { type: 'boolean' },
      help: { type: 'boolean' },
    },
  })
  const [command, ...rest] = positionals
  if (values.help || !command) {
    console.log(USAGE)
    return 0
  }
  if (!['publish', 'rebuild', 'check'].includes(command)) {
    console.error(USAGE)
    return 2
  }
  const repo = values.repo ?? gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim()
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo)) throw new Error(`invalid repository: ${repo}`)
  if (command === 'publish') publish(repo, values, rest)
  else if (command === 'rebuild') rebuild(repo, values)
  else return check(repo, values)
  return 0
}

const invokedDirectly = (() => {
  try {
    return import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href
  } catch {
    return false
  }
})()

if (invokedDirectly) {
  try {
    process.exitCode = main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
