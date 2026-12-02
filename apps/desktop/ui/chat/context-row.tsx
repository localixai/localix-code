//! The draft's context as chips over the field, and a sent message's parts the same way. One row
//! that scrolls sideways (`across`) and never wraps. A chip: the picture of its file or folder,
//! its name, the rest quieter (`:12-20`, a folder's slash), the path in its tooltip; a press opens
//! it. A source's chip (the changes, the terminal, a commit) has its line glyph and its detail
//! quieter after its name, and a press brings what it names in front (`show`). Pointed at or reached by the keyboard, its act takes the picture's place: Remove, or for
//! the editor's file (taken by default) Leave Out and Include. Left out, that chip shows the
//! crossed eye in its picture's place and its name in the quieter ink.
import React, { useLayoutEffect, useRef } from 'react'
import { FileGlyph } from './file-glyph'
import type { GlyphTable } from './glyph-table'
import { refFace, refKey, type Ref } from './prompt-blocks'
import { Icon } from './primitives'
import { shownPath } from './path-text'
import { sourceGlyph, type ContextRef } from './sources'

declare global {
  /** The pages' row that scrolls sideways (`src/page/across.ts`), when the page has it: it
   *  watches `row` and gives back how to stop. */
  interface Window { observeAcross?: (row: HTMLElement) => () => void }
}

/** The row made one that scrolls sideways (`src/page/across.ts`) while it is drawn. */
export function useAcross<T extends HTMLElement = HTMLDivElement>() {
  const row = useRef<T>(null)
  useLayoutEffect(() => {
    const node = row.current
    return node && typeof window.observeAcross === 'function' ? window.observeAcross(node) : undefined
  }, [])
  return row
}

/** Opens a file at a line in the session's editor, a folder in the side's Files. */
type Reveal = (path: string, line?: number | null) => unknown
/** Brings what a source's chip names in front. */
type Show = (ref: ContextRef) => unknown
/** A chip's pointed-at button: its name, its tip, its glyph, what it does. */
type Act = readonly [label: string, tip: string, glyph: string, run: () => unknown]

function Picture({ item, glyphs }: { item: Ref; glyphs?: GlyphTable | null | undefined }) {
  if (item.kind === 'context') return <Icon name={sourceGlyph(item.source)} />
  if (item.kind === 'image') return <FileGlyph table={glyphs} name={item.name || 'image.png'} />
  return <FileGlyph table={glyphs} name={item.path.slice(item.path.lastIndexOf('/') + 1)} folder={item.kind === 'folder'} />
}

/** What a source's chip says it does, pointed at. */
const sourceTips: Readonly<Record<ContextRef['source'], (item: ContextRef) => string>> = {
  changes: (item) => `Show the uncommitted changes of ${item.detail}`,
  terminal: (item) => `Show the terminal ${item.detail}`,
  commit: (item) => `Show Git for ${item.label} ${item.detail}`,
}

interface ChipProps {
  readonly item: Ref
  readonly glyphs: GlyphTable | null | undefined
  readonly folder: string | null | undefined
  readonly reveal: Reveal
  readonly show?: Show | undefined
  /** Its pointed-at button, or none. */
  readonly act?: Act | undefined
  readonly skipped?: boolean | undefined
  /** Where it came from, before its path in its tooltip. */
  readonly origin?: string | undefined
}

/** One chip. `act` is its pointed-at button (`[label, tip, glyph, run]`), or none. */
function Chip({ item, glyphs, folder, reveal, show, act, skipped, origin }: ChipProps) {
  const { name, rest } = refFace(item)
  if (item.kind === 'context') return <SourceChip item={item} name={name} rest={rest} show={show} act={act} />
  const path = item.kind === 'image' ? null : item.path
  const where = path ? shownPath(path, folder) + rest.replace(/^\/$/, '/') : name
  const tip = origin ? `${origin}: ${where}` : where
  const face = <><span className="ref-name">{name}</span>{rest && <span className="ref-rest">{rest}</span>}</>
  return <span className="ref" data-skipped={skipped ? '' : undefined} data-act={act ? '' : undefined}>
    <span className="ref-lead">
      {skipped ? <Icon name="eyeOff" /> : <Picture item={item} glyphs={glyphs} />}
      {act && <button type="button" className="btn plain ico ref-act" aria-label={act[0]} title={act[1]}
        onClick={act[3]}><Icon name={act[2]} /></button>}
    </span>
    {path ? <button type="button" className="ref-open" title={tip} aria-label={`Open ${name}${rest}`}
      onClick={() => reveal(path, item.kind === 'file' ? item.lines?.start : undefined)}>{face}</button>
      : <span className="ref-open" title={tip}>{face}</span>}
  </span>
}

interface SourceChipProps {
  readonly item: ContextRef
  readonly name: string
  readonly rest: string
  readonly show: Show | undefined
  readonly act: Act | undefined
}

/** A source's chip: its glyph, its name and detail; a press brings what it names in front. */
function SourceChip({ item, name, rest, show, act }: SourceChipProps) {
  return <span className="ref" data-act={act ? '' : undefined} data-source={item.source}>
    <span className="ref-lead">
      <Picture item={item} />
      {act && <button type="button" className="btn plain ico ref-act" aria-label={act[0]} title={act[1]}
        onClick={act[3]}><Icon name={act[2]} /></button>}
    </span>
    <button type="button" className="ref-open" title={sourceTips[item.source]?.(item) ?? name}
      aria-label={`Show ${name}${rest}`} onClick={() => show?.(item)}>
      <span className="ref-name">{name}</span>{rest && <span className="ref-rest">{rest}</span>}
    </button>
  </span>
}

/** The editor's file or selection the next prompt takes, and whether the person left it out. */
export interface Implicit {
  readonly ref: Ref
  readonly skipped: boolean
}

interface ContextRowProps {
  readonly refs: readonly Ref[]
  readonly implicit: Implicit | null
  readonly glyphs: GlyphTable | null
  readonly folder: string
  readonly reveal: Reveal
  readonly show: Show
  readonly detach: (key: string) => unknown
  readonly toggle: () => unknown
}

/** The composer's chips: the editor's file or selection first (unless attached already), then
 *  what the person attached. Nothing is drawn when there is neither. */
export function ContextRow({ refs, implicit, glyphs, folder, reveal, show, detach, toggle }: ContextRowProps) {
  const row = useAcross()
  const own = implicit && !refs.some((item) => refKey(item) === refKey(implicit.ref)) ? implicit : null
  return <div className="refs" ref={row} role="group" aria-label="Context" hidden={!own && !refs.length}>
    {own && <Chip item={own.ref} glyphs={glyphs} folder={folder} reveal={reveal} skipped={own.skipped}
      origin={own.skipped ? 'Left out of the message' : 'From the editor'}
      act={own.skipped ? ['Include', 'Send it with the message', 'eye', toggle]
        : ['Leave Out', 'Leave it out of the message', 'eyeOff', toggle]} />}
    {refs.map((item) => <Chip key={refKey(item)} item={item} glyphs={glyphs} folder={folder} reveal={reveal}
      show={show} act={['Remove', 'Remove from the message', 'cross', () => detach(refKey(item))]} />)}
  </div>
}

interface PartRowProps {
  readonly parts: readonly Ref[]
  readonly glyphs: GlyphTable | null | undefined
  readonly folder: string | null | undefined
  readonly reveal: Reveal
  readonly show?: Show | undefined
}

/** A sent message's parts, each a chip that opens what it names. */
export function PartRow({ parts, glyphs, folder, reveal, show }: PartRowProps) {
  const row = useAcross()
  return <div className="refs parts" ref={row} role="group" aria-label="Attached">
    {parts.map((item) => <Chip key={refKey(item)} item={item} glyphs={glyphs} folder={folder} reveal={reveal}
      show={show} />)}
  </div>
}
