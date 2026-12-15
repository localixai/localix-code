/**
 * The catalogue's own screen (owner 2026-12-14: «сделай у каталогов группы… классифицируй… чтобы
 * удобно было работать»): every entry in its group down a resizable side, found by a filter; the
 * chosen one in the main part, in dark, in light, or both side by side, each a frame of its own
 * (`?<kind>=<name>&appearance=<look>`) drawn as every product draws it. A screen is shown at
 * several container widths. What is chosen and how it is looked at stay in the address
 * (`show`, `look`), so a link opens the same view.
 */
import { Pane, Segmented, Split } from '@localix-code/ui'
import { useState } from 'react'
import { createRoot } from 'react-dom/client'

import type { Entry } from './entries.ts'
import { ENTRIES, GROUPS } from './entries.ts'

const LOOKS = ['dark', 'light', 'both'] as const
type Look = (typeof LOOKS)[number]

/** The widths a screen is shown at: a phone, a side bar, a panel, a window. */
const WIDTHS = [320, 380, 720, 1024] as const
const HEIGHT = 640
const SIDE = 240

const lookOf = (value: string | null): Look => LOOKS.find((look) => look === value) ?? 'dark'

/** The appearances a look shows, each its own frame. */
const APPEARANCES: { readonly [L in Look]: readonly ('dark' | 'light')[] } = {
  dark: ['dark'],
  light: ['light'],
  both: ['dark', 'light'],
}

/** Keeps the chosen entry and the look in the address, without a new page. */
function remember(show: string, look: Look): void {
  const url = new URL(location.href)
  url.searchParams.set('show', show)
  url.searchParams.set('look', look)
  history.replaceState(null, '', url)
}

function Side(props: { readonly chosen: string; readonly choose: (id: string) => void }) {
  const [filter, setFilter] = useState('')
  const words = filter.trim().toLowerCase()
  const shown = (entry: Entry) =>
    words === '' || `${entry.group} ${entry.label}`.toLowerCase().includes(words)
  return (
    <Pane label="Catalogue" head={<h1 className="catalog-title">Catalogue</h1>}>
      <div className="catalog-side">
        <input
          className="lx-input catalog-filter"
          placeholder="Filter"
          aria-label="Filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
        />
        {GROUPS.map((group) => {
          const entries = ENTRIES.filter((entry) => entry.group === group && shown(entry))
          if (entries.length === 0) return null
          return (
            <section key={group} className="catalog-group" aria-label={group}>
              <h2 className="catalog-group-name">{group}</h2>
              {entries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="catalog-entry"
                  // The layout tests walk every frame by these (`tests/support/entries.ts`).
                  data-src={entry.src}
                  data-fit={entry.fit}
                  aria-current={entry.id === props.chosen}
                  onClick={() => props.choose(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </section>
          )
        })}
      </div>
    </Pane>
  )
}

/** One frame of `entry` in `appearance`, laid out by its fit. */
function Frame(props: { readonly entry: Entry; readonly appearance: 'dark' | 'light' }) {
  const { entry, appearance } = props
  const src = `${entry.src}&appearance=${appearance}`
  if (entry.fit !== 'widths')
    return (
      <iframe
        key={src}
        title={`${entry.label}, ${appearance}`}
        src={src}
        className="catalog-preview catalog-fill"
      />
    )
  return (
    <div className="catalog-widths">
      {WIDTHS.map((width) => (
        <figure key={width} className="catalog-at">
          <figcaption className="catalog-width">{width}</figcaption>
          <iframe
            title={`${entry.label} at ${width}, ${appearance}`}
            src={`${src}&width=${width}&height=${HEIGHT}`}
            width={width}
            height={HEIGHT}
            className="catalog-preview"
          />
        </figure>
      ))}
    </div>
  )
}

function Shown(props: {
  readonly entry: Entry
  readonly look: Look
  readonly setLook: (look: Look) => void
}) {
  const { entry, look } = props
  const looks = APPEARANCES[look]
  return (
    <Pane
      label={entry.label}
      head={
        <div className="catalog-head">
          <p className="catalog-crumb">
            <span>{entry.group}</span>
            <span className="catalog-title-main">{entry.label}</span>
          </p>
          <Segmented
            label="Look"
            choices={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
              { value: 'both', label: 'Both' },
            ]}
            value={look}
            pick={props.setLook}
          />
          <a className="catalog-alone" href={`${entry.src}&appearance=${looks[0] ?? 'dark'}`}>
            Alone
          </a>
        </div>
      }
    >
      <div
        className="catalog-frames"
        data-fit={entry.fit}
        data-both={looks.length > 1 ? '' : undefined}
      >
        {looks.map((appearance) => (
          <Frame key={appearance} entry={entry} appearance={appearance} />
        ))}
      </div>
    </Pane>
  )
}

function Catalogue(props: { readonly first: string; readonly look: Look }) {
  const [chosen, setChosen] = useState(props.first)
  const [look, setLook] = useState<Look>(props.look)
  const [side, setSide] = useState(SIDE)
  const entry = ENTRIES.find((each) => each.id === chosen) ?? ENTRIES[0]
  if (entry === undefined) return null
  const choose = (id: string) => {
    setChosen(id)
    remember(id, look)
  }
  const pickLook = (next: Look) => {
    setLook(next)
    remember(entry.id, next)
  }
  return (
    <Split
      width={side}
      side={<Side chosen={entry.id} choose={choose} />}
      main={<Shown entry={entry} look={look} setLook={pickLook} />}
      resize={{ label: 'Catalogue width', min: 200, max: 480, reset: SIDE, set: setSide }}
    />
  )
}

export function drawCatalogue(root: HTMLElement, query: URLSearchParams): void {
  root.className = 'lx-ground catalog-shell'
  const show = query.get('show') ?? ''
  // An old address named a story alone (`show=<story>`): it is that story's entry.
  const first = ENTRIES.some((entry) => entry.id === show) ? show : `story:${show}`
  createRoot(root).render(<Catalogue first={first} look={lookOf(query.get('look'))} />)
}
