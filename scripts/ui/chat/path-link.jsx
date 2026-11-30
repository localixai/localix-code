//! Paths in the agent's answer that open where they point: inline code that reads as a path, a
//! Markdown link to a path, a bare path in prose (`path-text.js`). Each is asked of the host
//! once its answer has settled (`exists`), and only a path the host found becomes a link; until
//! then it reads as written, so nothing flickers while words stream. A link shows the file's
//! picture, its name and its line (`app.jsx:12`), the path from the session's folder in its
//! tooltip, and opens the file at that line in the session's editor.
import React, { createContext, useContext, useEffect, useSyncExternalStore } from 'react'
import { defaultUrlTransform } from '@localix-ai/flowdown'
import { FileGlyph } from './file-glyph'
import { baseName, bareSpans, fileUri, isPathLike, lineSuffix, linkTarget, shownPath, splitLines } from './path-text'

/** What a link needs of the chat: `exists`, `reveal`, the pictures (`glyphs`) and the `folder`. */
export const Paths = createContext(null)
/** Whether the answer around is still being written: nothing in it is asked of the host yet. */
export const Live = createContext(false)

const unknown = () => undefined
const nothing = () => () => {}

/** The host's answer for a written path (undefined until it comes), asked once settled. */
function useHit(path) {
  const paths = useContext(Paths)
  const live = useContext(Live)
  const exists = paths?.exists
  const hit = useSyncExternalStore(exists ? exists.subscribe : nothing, exists ? () => exists.hit(path) : unknown)
  useEffect(() => { if (exists && !live && hit === undefined) exists.ask([path]) }, [exists, live, path, hit])
  return hit
}

/** A link to `path` (absolute, or as the host found it) at `lines`, drawn with its picture. */
export function FileLink({ path: written, folder = false, lines = null, col = null, code = false, bare = false, children }) {
  const paths = useContext(Paths)
  const root = (paths?.folder || '').replace(/\/+$/, '')
  const path = written.startsWith('/') || !root ? written : `${root}/${written}`
  const shown = shownPath(path, root)
  // A Markdown link's own words read as a link; a path reads as the file it names, a chip.
  const worded = children !== undefined
  return <a className="path-link" href={fileUri(path, lines)} title={`${shown}${lineSuffix(lines)}`}
    data-worded={worded ? '' : undefined} data-code={code ? '' : undefined} data-bare={bare ? '' : undefined}
    onClick={(event) => {
      event.preventDefault()
      paths?.reveal(path, lines?.start, col)
    }}>
    {worded ? children : <>
      <FileGlyph table={paths?.glyphs} name={baseName(path)} folder={folder} />
      <span className="path-name">{baseName(path)}</span>
      {lines && <span className="path-line">{lineSuffix(lines)}</span>}
    </>}
  </a>
}

/** A path where its row is itself a button (a tool's row): its picture, its folder's name and its
 *  own, the whole path in the tooltip. A click opens the file and does not fold the row. */
export function PathChip({ path: written }) {
  const paths = useContext(Paths)
  const root = (paths?.folder || '').replace(/\/+$/, '')
  const path = written.startsWith('/') || !root ? written : `${root}/${written}`
  const parts = shownPath(path, root).split('/').filter(Boolean)
  const name = parts.at(-1) || path
  const dir = parts.length > 1 ? parts.at(-2) : ''
  const open = (event) => {
    event.preventDefault()
    event.stopPropagation()
    paths?.reveal(path)
  }
  return <span className="path-link path-chip" role="link" tabIndex={0} title={shownPath(path, root)}
    onClick={open} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') open(event) }}>
    <FileGlyph table={paths?.glyphs} name={name} />
    {dir && <span className="path-dir">{dir}/</span>}
    <span className="path-name">{name}</span>
  </span>
}

/** `written` as a link once the host found it; `plain` (how it was written) until then. */
function Found({ written, plain, label, code = false }) {
  const { path, lines, col } = splitLines(written)
  const hit = useHit(path)
  if (!hit) return plain
  return <FileLink path={hit.path} folder={hit.kind === 'folder'} lines={lines} col={col} code={code}>{label}</FileLink>
}

const textOf = (children) => {
  const list = [children].flat()
  return list.every((child) => typeof child === 'string') ? list.join('') : null
}

/** Bare paths in a run of a block's words, each a link once found. */
function linked(children) {
  return [children].flat().map((child, at) => {
    if (typeof child !== 'string') return child
    const spans = bareSpans(child)
    if (!spans.length) return child
    const out = []
    let from = 0
    for (const span of spans) {
      out.push(child.slice(from, span.start))
      out.push(<Found key={`${at}:${span.start}`} written={span.text} plain={span.text} />)
      from = span.end
    }
    out.push(child.slice(from))
    return <React.Fragment key={at}>{out}</React.Fragment>
  })
}

function Code({ node, children, ...props }) {
  const text = node?.type === 'inlineCode' ? textOf(children) : null
  const plain = <code {...props}>{children}</code>
  return text && isPathLike(text) ? <Found written={text.trim()} plain={plain} code /> : plain
}

function Anchor({ node, href, children, ...props }) {
  const target = linkTarget(href)
  const plain = <a href={href} {...props}>{children}</a>
  if (!target) return plain
  // A link that names its target by the path keeps the link's look; other words stay its label.
  const label = textOf(children) === target ? undefined : <span className="path-name">{children}</span>
  return <Found written={target} plain={plain} label={label} />
}

const prose = (Tag) => function Prose({ node, children, ...props }) {
  return <Tag {...props}>{linked(children)}</Tag>
}

/** The answer's elements that may hold a path; flowdown draws the rest. */
export const pathComponents = { code: Code, a: Anchor, p: prose('p'), li: prose('li'), td: prose('td') }

/** A link's address kept when it is a file's; every other address as flowdown keeps it. */
export const keepFileUrls = (url) => /^file:/i.test(url) ? url : defaultUrlTransform(url)
