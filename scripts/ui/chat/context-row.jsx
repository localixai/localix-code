//! The draft's context as chips over the field, and a sent message's parts the same way. One row
//! that scrolls sideways (`across`) and never wraps. A chip: the picture of its file or folder,
//! its name, the rest quieter (`:12-20`, a folder's slash), the path in its tooltip; a press opens
//! it. A source's chip (the changes, the terminal, a commit) has its line glyph and its detail
//! quieter after its name, and a press brings what it names in front (`show`). Pointed at or reached by the keyboard, its act takes the picture's place: Remove, or for
//! the editor's file (taken by default) Leave Out and Include. Left out, that chip shows the
//! crossed eye in its picture's place and its name in the quieter ink.
import React, { useLayoutEffect, useRef } from 'react'
import { FileGlyph } from './file-glyph'
import { refFace, refKey } from './prompt-blocks'
import { Icon } from './primitives'
import { shownPath } from './path-text'
import { sourceGlyph } from './sources'

/** The row made one that scrolls sideways (`src/page/across.js`) while it is drawn. */
export function useAcross() {
  const row = useRef(null)
  useLayoutEffect(() => {
    const node = row.current
    return node && typeof window.observeAcross === 'function' ? window.observeAcross(node) : undefined
  }, [])
  return row
}

function Picture({ item, glyphs }) {
  if (item.kind === 'context') return <Icon name={sourceGlyph(item.source)} />
  if (item.kind === 'image') return <FileGlyph table={glyphs} name={item.name || 'image.png'} />
  return <FileGlyph table={glyphs} name={item.path.split('/').at(-1)} folder={item.kind === 'folder'} />
}

/** What a source's chip says it does, pointed at. */
const sourceTips = {
  changes: (item) => `Show the uncommitted changes of ${item.detail}`,
  terminal: (item) => `Show the terminal ${item.detail}`,
  commit: (item) => `Show Git for ${item.label} ${item.detail}`,
}

/** One chip. `act` is its pointed-at button (`[label, tip, glyph, run]`), or none. */
function Chip({ item, glyphs, folder, reveal, show, act, skipped, origin }) {
  const { name, rest } = refFace(item)
  if (item.kind === 'context') return <SourceChip item={item} name={name} rest={rest} show={show} act={act} />
  const where = item.path ? shownPath(item.path, folder) + rest.replace(/^\/$/, '/') : name
  const tip = origin ? `${origin}: ${where}` : where
  const face = <><span className="ref-name">{name}</span>{rest && <span className="ref-rest">{rest}</span>}</>
  return <span className="ref" data-skipped={skipped ? '' : undefined} data-act={act ? '' : undefined}>
    <span className="ref-lead">
      {skipped ? <Icon name="eyeOff" /> : <Picture item={item} glyphs={glyphs} />}
      {act && <button type="button" className="btn plain ico ref-act" aria-label={act[0]} title={act[1]}
        onClick={act[3]}><Icon name={act[2]} /></button>}
    </span>
    {item.path ? <button type="button" className="ref-open" title={tip} aria-label={`Open ${name}${rest}`}
      onClick={() => reveal(item.path, item.lines?.start)}>{face}</button>
      : <span className="ref-open" title={tip}>{face}</span>}
  </span>
}

/** A source's chip: its glyph, its name and detail; a press brings what it names in front. */
function SourceChip({ item, name, rest, show, act }) {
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

/** The composer's chips: the editor's file or selection first (unless attached already), then
 *  what the person attached. Nothing is drawn when there is neither. */
export function ContextRow({ refs, implicit, glyphs, folder, reveal, show, detach, toggle }) {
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

/** A sent message's parts, each a chip that opens what it names. */
export function PartRow({ parts, glyphs, folder, reveal, show }) {
  const row = useAcross()
  return <div className="refs parts" ref={row} role="group" aria-label="Attached">
    {parts.map((item) => <Chip key={refKey(item)} item={item} glyphs={glyphs} folder={folder} reveal={reveal}
      show={show} />)}
  </div>
}
