//! A file's or a folder's picture in the chat: the host's drawing of its kind (`icons`, read as
//! data with the DOM's parser, never as script), kept once out of sight and pointed at by every
//! place that shows it, as the side's tree keeps its own; until the host's table comes, the
//! chat's line glyph of a file or a folder.
import React from 'react'
import { glyphKey, type GlyphTable } from './glyph-table'
import { Icon } from './primitives'

const ns = 'http://www.w3.org/2000/svg'
const kept = new Map<string, string | null>()
let shelf: SVGSVGElement | null = null

/** The id of the kept drawing `key`, made the first time it is named; null when it is no SVG. */
function placed(table: GlyphTable, key: string): string | null {
  const known = kept.get(key)
  if (known !== undefined) return known
  const drawing = new DOMParser().parseFromString(table.svgs?.[key] || '', 'image/svg+xml').documentElement
  if (drawing?.nodeName !== 'svg') { kept.set(key, null); return null }
  if (!shelf) {
    shelf = document.createElementNS(ns, 'svg')
    shelf.setAttribute('class', 'glyph-shelf')
    shelf.setAttribute('aria-hidden', 'true')
    document.body.append(shelf)
  }
  const symbol = document.createElementNS(ns, 'symbol')
  const id = `cfg-${key.replace(/[^\w-]/g, '_')}`
  symbol.id = id
  symbol.setAttribute('viewBox', drawing.getAttribute('viewBox') || '0 0 32 32')
  symbol.append(...[...drawing.childNodes].map((node) => document.importNode(node, true)))
  shelf.append(symbol)
  kept.set(key, id)
  return id
}

interface FileGlyphProps {
  readonly table: GlyphTable | null | undefined
  readonly name: string
  readonly folder?: boolean
}

/** The picture of the entry called `name` (a folder when `folder`), in the host's colours. */
export function FileGlyph({ table, name, folder = false }: FileGlyphProps) {
  const key = glyphKey(table, name, folder)
  const id = key && table ? placed(table, key) : null
  if (!id) return <Icon name={folder ? 'folder' : 'file'} />
  return <svg className="file-glyph" viewBox="0 0 16 16" aria-hidden="true"><use href={`#${id}`} /></svg>
}
