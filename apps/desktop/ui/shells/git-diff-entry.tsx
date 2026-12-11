//! The diff tab of one path: its header and tools, and its sections, told again whenever Git changes;
//! or a turn's changes the chat showed, one section a file, titled by its path, with no Git action.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { blockMessage, parse, type Parsed } from './diff-lines'
import { Section, read, type Read, type SectionId } from './diff-view'
import { Glyph, type GlyphName } from './git-glyphs'
import { nth } from '../shared/nth'

type Model = {
  path?: string
  title?: string
  picture?: string | null
  drawing?: string | null
  added?: number | null
  removed?: number | null
  sections?: { id: SectionId; title?: string; patch: string; binary?: boolean }[]
  error?: string | null
}

// A section's patch is read once while it stays the same text.
const known = new Map<string, Parsed>()
function parsed(patch: string) {
  let found = known.get(patch)
  if (!found) {
    if (known.size > 8) known.clear()
    known.set(patch, (found = parse(patch)))
  }
  return found
}

// Side by side, unless the person chose Inline; the choice is kept for every comparison after.
const CHOICE = 'diff-wide'
const chosen = () => {
  try {
    const kept = localStorage.getItem(CHOICE)
    return kept === null ? null : kept === '1'
  } catch {
    return null
  }
}
const choose = (wide: boolean) => {
  try {
    localStorage.setItem(CHOICE, wide ? '1' : '0')
  } catch {
    /* kept in memory */
  }
}

// The folder's text cut in its middle to the width it has (its whole text is the tooltip).
function middle(text: string, room: number, measure: (text: string) => number) {
  if (measure(text) <= room) return text
  let low = 0,
    high = text.length
  while (low < high) {
    const keep = Math.ceil((low + high) / 2)
    const cut =
      text.slice(0, Math.ceil(keep / 2)) + '…' + text.slice(text.length - Math.floor(keep / 2))
    if (measure(cut) <= room) low = keep
    else high = keep - 1
  }
  return text.slice(0, Math.ceil(low / 2)) + '…' + text.slice(text.length - Math.floor(low / 2))
}

function Folder({ folder, path, count }: { folder: string; path: string; count: string }) {
  const where = useRef<HTMLSpanElement>(null),
    [shown, setShown] = useState(folder)
  useLayoutEffect(() => {
    const box = where.current,
      context = document.createElement('canvas').getContext?.('2d')
    if (!box || !context) return
    const fit = () => {
      const words = box.firstElementChild as HTMLElement,
        tally = box.lastElementChild as HTMLElement
      context.font = getComputedStyle(words).font
      setShown(
        middle(
          folder,
          box.clientWidth - tally.offsetWidth - 8,
          (text) => context.measureText(text).width,
        ),
      )
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(box)
    return () => watch.disconnect()
  }, [folder])
  return (
    <span className="diff-where" ref={where}>
      <span className="diff-folder" title={path}>
        {shown}
      </span>
      <span className="diff-count">{count}</span>
    </span>
  )
}

// The picture of the file's kind, read from its drawing as data, never as markup.
function Picture({ drawing }: { drawing?: string | null }) {
  const holder = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const svg = drawing && new DOMParser().parseFromString(drawing, 'image/svg+xml').documentElement
    holder.current?.replaceChildren(
      ...(svg && svg.nodeName === 'svg' ? [document.importNode(svg, true)] : []),
    )
  }, [drawing])
  return drawing ? (
    <span className="fi" ref={holder} />
  ) : (
    <span className="fi">
      <Glyph name="open" />
    </span>
  )
}

const Tool = ({
  name,
  glyph,
  run,
  off,
}: {
  name: string
  glyph: GlyphName
  run: () => void
  off?: boolean
}) => (
  <button
    type="button"
    className="btn plain ico"
    aria-label={name}
    title={name}
    disabled={off}
    onClick={run}
  >
    <Glyph name={glyph} />
  </button>
)

function Diff({ initial }: { initial: Model | null }) {
  const [model, setModel] = useState(initial)
  const [wide, setWide] = useState(() => chosen() ?? true)
  const [open, setOpen] = useState(() => new Map<string, Set<number>>())
  const [pick, setPick] = useState(-1)
  useLayoutEffect(() => {
    told = setModel
    if (waiting) setModel(waiting)
    waiting = null
  }, [])
  const sections = useMemo(
    () =>
      (model?.sections ?? []).map((section) => ({
        id: section.id,
        title: section.title,
        all: read(parsed(section.patch)),
        binary: section.binary,
      })),
    [model],
  )
  // Every block of every section, in reading order, for Previous and Next Change.
  const blocks = useMemo(
    () => sections.flatMap(({ id, all }) => all.blocks.map((_, index) => ({ id, index }))),
    [sections],
  )
  const go = (step: number) => {
    if (!blocks.length) return
    const next =
      pick < 0 ? (step > 0 ? 0 : blocks.length - 1) : (pick + step + blocks.length) % blocks.length
    setPick(next)
    const { id, index } = nth(blocks, next)
    document
      .querySelector(`.db[data-section="${id}"][data-block="${index}"]`)
      ?.scrollIntoView?.({ block: 'center' })
  }
  useEffect(() => {
    const keyed = (event: KeyboardEvent) => {
      const down =
        (event.altKey && event.key === 'ArrowDown') || (event.key === 'F7' && !event.shiftKey)
      const up = (event.altKey && event.key === 'ArrowUp') || (event.key === 'F7' && event.shiftKey)
      if (!down && !up) return
      event.preventDefault()
      go(down ? 1 : -1)
    }
    addEventListener('keydown', keyed)
    return () => removeEventListener('keydown', keyed)
  })
  function clicked(event: React.MouseEvent) {
    const target = event.target as HTMLElement
    const unfold = target.closest<HTMLElement>('[data-unfold]')
    if (unfold) {
      const id = target.closest<HTMLElement>('.dsec')?.dataset.id ?? ''
      const next = new Map(open),
        keys = new Set(next.get(id))
      keys.add(Number(unfold.dataset.unfold))
      return setOpen(next.set(id, keys))
    }
    const block = target.closest<HTMLElement>('.db'),
      button = target.closest<HTMLElement>('[data-hunk]')
    if (!block) return
    const id = block.dataset.section as SectionId,
      index = Number(block.dataset.block)
    setPick(blocks.findIndex((one) => one.id === id && one.index === index))
    const one = sections.find((section) => section.id === id)?.all.blocks[index]
    if (button && one)
      act({ op: 'hunk', action: button.dataset.hunk, section: id, block: blockMessage(one) })
  }
  const path = model?.path ?? '',
    cut = path.lastIndexOf('/')
  const has = (id: SectionId) => sections.some((one) => one.id === id)
  const working = has('changes') || has('untracked')
  const file = (action: string) => act({ op: 'file', action, path })
  const picked = pick >= 0 ? blocks[pick] : null
  return (
    <>
      <header className="diff-head pane-seam">
        <Picture
          drawing={
            model?.drawing ??
            (model?.picture?.trimStart().startsWith('<svg') ? model.picture : null)
          }
        />
        <strong className="diff-name">{path.slice(cut + 1) || model?.title || 'Git Diff'}</strong>
        <Folder
          folder={path.slice(0, Math.max(cut, 0))}
          path={path}
          count={
            model?.added == null && model?.removed == null
              ? ''
              : `+${model?.added ?? 0} −${model?.removed ?? 0}`
          }
        />
        <div className="diff-tools">
          <Tool name="Previous Change" glyph="up" run={() => go(-1)} off={!blocks.length} />
          <Tool name="Next Change" glyph="down" run={() => go(1)} off={!blocks.length} />
          <Tool
            name={wide ? 'Inline' : 'Side by Side'}
            glyph={wide ? 'inline' : 'split'}
            run={() => {
              choose(!wide)
              setWide(!wide)
            }}
          />
          {path &&
            (working ? (
              <Tool name="Stage File" glyph="plus" run={() => file('stage')} />
            ) : (
              has('staged') && (
                <Tool name="Unstage File" glyph="minus" run={() => file('unstage')} />
              )
            ))}
          {path && working && (
            <Tool name="Discard File" glyph="discard" run={() => file('discard')} />
          )}
          {path && <Tool name="Open File" glyph="open" run={() => file('open')} />}
        </div>
      </header>
      <main
        className={`diff-body${wide ? ' wide' : ''}`}
        aria-label="File comparison"
        onClick={clicked}
      >
        {sections.length ? (
          sections.map(({ id, title, all }) => (
            <Section
              key={id}
              id={id}
              title={title}
              all={all as Read}
              open={open.get(id) ?? NONE}
              wide={wide}
              pick={picked?.id === id ? picked.index : -1}
            />
          ))
        ) : (
          <p className="diff-empty">
            {model?.error ??
              (path ? 'No changes in this file.' : 'Pick a changed file in the Git sidebar.')}
          </p>
        )}
        {!!sections.length && model?.error && <p className="diff-empty">{model.error}</p>}
      </main>
    </>
  )
}

const NONE: ReadonlySet<number> = new Set()

// The host tells the page each new comparison (`Diff(model)`); one told before the page drew is
// kept for it.
let told: ((model: Model) => void) | null = null,
  waiting: Model | null = null
Object.assign(window, { Diff: (model: Model) => (told ? told(model) : (waiting = model)) })

const root = document.getElementById('git-diff')
if (root) {
  const initial: Model | null = JSON.parse(root.dataset.model ?? 'null')
  createRoot(root).render(<Diff initial={initial} />)
}
