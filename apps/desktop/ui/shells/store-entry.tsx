//! The Store's keyed listings; the WebView adapter still owns native search and pagination.
import React, { memo } from 'react'
import type { CustomStyle } from '../shared/style'
import { createRoot, type Root } from 'react-dom/client'
import { flushSync } from 'react-dom'

type What = 'plugin' | 'skill' | 'server'

/** One listing as the Store tells it (catalog/kind.rs): what it is, who keeps it, and its stand. */
export interface Listing {
  id: string
  what: What
  name: string
  title: string
  author?: string | null
  summary?: string | null
  category?: string | null
  /** 3 and more: kept by its vendor; 2: the community's. */
  trust: number
  has?: boolean
  update?: boolean
  busy?: boolean
}

/** What changed of one listing's stand. */
export type Stand = Pick<Listing, 'id'> & Partial<Pick<Listing, 'has' | 'update' | 'busy'>>

type Initials = (title: string) => string
type Hue = (key: string) => number

interface Grid {
  root: Root
  listings: readonly Listing[]
  mixed: boolean
  selected: string | null
  initials: Initials
  hue: Hue
}

declare global {
  interface Window { storeCards: typeof storeCards }
}

const labels: Record<What, string> = { plugin: 'Plugin', skill: 'Skill', server: 'MCP Server' }

// A listing's tile takes its colour from its name; the sheet reads it as `--hue`.
const tint = (hue: number): CustomStyle => ({ '--hue': String(hue) })

function Mark({ d }: { d: string }) {
  return <svg viewBox="0 0 16 16" aria-hidden="true"><path d={d} /></svg>
}

function Action({ title, busy, update, has }: Listing) {
  if (busy) return <span className="doing" role="progressbar" aria-label={`Working on ${title}`}><i /></span>
  if (has && !update) return <span className="has"><Mark d="M3.5 8.5l3 3 6-7" /><span>Installed</span></span>
  const label = update ? 'Update' : 'Get'
  return <button type="button" className="btn" tabIndex={-1} data-get aria-label={`${label} ${title}`}>{label}</button>
}

const Card = memo(function Card({ listing, mixed, selected, initials, hue }: {
  listing: Listing; mixed: boolean; selected: boolean; initials: Initials; hue: Hue
}) {
  const { id, title, author, what, category, trust, summary, name } = listing
  const meta = [author, mixed && labels[what], category, trust === 2 && 'Community'].filter(Boolean).join(' · ')
  return <div className="card" role="option" aria-selected={selected} data-id={id}>
    <span className="tile" aria-hidden="true" style={tint(hue(`${what}/${id}`))}>{initials(title)}</span>
    <div className="w tw:min-w-0">
      <div className="name"><span>{title}</span>
        {trust >= 3 && <span className="sure" title="Kept by its vendor" role="img" aria-label="Official">
          <Mark d="M8 2.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM5.6 8.2l1.7 1.7 3.1-3.6" />
        </span>}
      </div>
      <div className="u">{summary || name}</div>
      <div className="m">{meta}</div>
    </div>
    <Action {...listing} />
  </div>
})

const grids = new WeakMap<Element, Grid>()

function paint({ root, listings, mixed, selected, initials, hue }: Grid) {
  flushSync(() => root.render(listings.map((listing) => <Card key={listing.id} listing={listing}
    mixed={mixed} selected={selected === listing.id} initials={initials} hue={hue} />)))
}

const storeCards = {
  mount(node: Element, listings: readonly Listing[], mixed: boolean, selected: string | null, initials: Initials, hue: Hue) {
    const grid = { root: createRoot(node), listings, mixed, selected, initials, hue }
    grids.set(node, grid)
    paint(grid)
  },
  append(node: Element, listings: readonly Listing[]) {
    const grid = grids.get(node)
    if (!grid) return
    grid.listings = [...grid.listings, ...listings]
    paint(grid)
  },
  select(node: Element, id: string | null) {
    const grid = grids.get(node)
    if (!grid || grid.selected === id) return
    grid.selected = id
    paint(grid)
  },
  patch(node: Element, change: Stand) {
    const grid = grids.get(node)
    const at = grid?.listings.findIndex(({ id }) => id === change.id) ?? -1
    if (!grid || at < 0) return
    grid.listings = grid.listings.map((listing, index) => index === at ? { ...listing, ...change } : listing)
    paint(grid)
  },
  clear(container: ParentNode) {
    for (const node of container.querySelectorAll('.grid')) {
      const grid = grids.get(node)
      if (grid) grid.root.unmount()
      grids.delete(node)
    }
  },
}

window.storeCards = storeCards
