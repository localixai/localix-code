/**
 * The workspace's palette (⌘P, or the side's search button): one field over the page that finds a
 * chat, a file, a command or another project, as the desktop's window search does. It is a menu
 * with a filter in its parts (`lx-menu-panel`, `lx-menu-filter`, `OptionList`), standing at the
 * top of the page (`Popover spot`); the scopes narrow it, the arrows move, Return picks, Escape
 * closes. Files are asked of localixd as the person types; the last answer asked wins.
 */
import type { RefObject } from 'react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { FileIcon } from '../controls/file-icon.tsx'
import { listKey } from '../controls/list-keys.ts'
import type { ListEntry } from '../controls/option-list.tsx'
import { entryId, OptionList } from '../controls/option-list.tsx'
import { Popover } from '../controls/popover.tsx'
import { Segmented } from '../controls/segmented.tsx'
import { Icon } from '../icons/icon.tsx'
import type { PaletteEntry, PaletteScope, PaletteSources } from './palette-entries.ts'
import { fileEntries, PALETTE_SCOPES, paletteSections, syncEntries } from './palette-entries.ts'

export type Scope = PaletteScope | 'All'

const SCOPE_CHOICES = (['All', ...PALETTE_SCOPES] as const).map((value) => ({
  value,
  label: value,
}))

type Matches = readonly { readonly path: string; readonly folder: boolean }[]

export interface PaletteProps {
  readonly open: boolean
  readonly close: () => void
  /** What opened it: a press on it does not close the palette. */
  readonly anchor: RefObject<HTMLElement | null>
  readonly sources: PaletteSources
  /** The scope it opens on; All unless said. */
  readonly scope?: Scope
  /** localixd's files by name, for what is typed. */
  readonly search: (query: string) => Promise<{ readonly matches: Matches }>
}

/** localixd's files for `query`, asked again as it changes; an older answer never lands. */
function useMatches(search: PaletteProps['search'], query: string): Matches {
  const [matches, setMatches] = useState<Matches>([])
  const asked = useRef(0)
  useEffect(() => {
    const ask = asked.current + 1
    asked.current = ask
    const typed = query.trim()
    if (typed === '') {
      setMatches([])
      return
    }
    void search(typed)
      .then((found) => (asked.current === ask ? setMatches(found.matches) : undefined))
      .catch(() => (asked.current === ask ? setMatches([]) : undefined))
  }, [search, query])
  return matches
}

const leadOf = (entry: PaletteEntry) =>
  'file' in entry.look ? (
    <FileIcon path={entry.look.file} size={16} />
  ) : (
    <Icon name={entry.look.icon} />
  )

function listed(entry: PaletteEntry, group: string): ListEntry {
  const detail = [entry.detail, entry.keys].filter(Boolean).join('  ')
  return {
    id: entry.id,
    label: entry.title,
    lead: leadOf(entry),
    group,
    ...(detail === '' ? {} : { detail }),
  }
}

function Body(props: PaletteProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>(props.scope ?? 'All')
  const [active, setActive] = useState(0)
  const prefix = useId()
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus({ preventScroll: true }), [])
  const all = useMemo(() => syncEntries(props.sources), [props.sources])
  const files = fileEntries(props.sources, useMatches(props.search, query))
  const sections = paletteSections(all, files, query, scope)
  const picks = sections.flatMap((section) => section.entries)
  const shown = sections.flatMap((section) => section.entries.map((e) => listed(e, section.title)))
  const pick = (index: number) => {
    const entry = picks[index]
    if (entry === undefined) return
    props.close()
    entry.run()
  }
  const keys = { count: shown.length, active, setActive, pick, close: props.close }
  return (
    <div className="lx-menu-panel">
      <input
        ref={field}
        className="lx-menu-filter"
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-controls={`${prefix}-list`}
        aria-activedescendant={shown.length > 0 ? entryId(prefix, active) : undefined}
        aria-label="Search the project"
        placeholder="Search chats, files, commands"
        value={query}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value)
          setActive(0)
        }}
        onKeyDown={(event) => {
          if (shown.length === 0 && event.key !== 'Escape') return
          if (listKey(event, keys)) event.preventDefault()
        }}
      />
      <div className="px-2 pb-1">
        <Segmented
          label="Search in"
          choices={SCOPE_CHOICES}
          value={scope}
          pick={(next) => {
            setScope(next)
            setActive(0)
            field.current?.focus({ preventScroll: true })
          }}
        />
      </div>
      <div className="lx-menu-scroll" id={`${prefix}-list`}>
        <OptionList
          entries={shown}
          active={active}
          setActive={setActive}
          pick={pick}
          role="listbox"
          label="Found"
          idPrefix={prefix}
          empty={query.trim() === '' ? 'Nothing here yet' : 'Nothing matches'}
        />
      </div>
    </div>
  )
}

export function Palette(props: PaletteProps) {
  return (
    <Popover open={props.open} close={props.close} anchor={props.anchor} spot>
      {/* A new body each time it opens: the field starts empty, on All. */}
      {props.open ? <Body {...props} /> : null}
    </Popover>
  )
}
