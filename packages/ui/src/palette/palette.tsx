/**
 * The workspace's palette (⌘P, or the title bar's search field): it finds a chat, a file, a command
 * or another project. The title bar's field takes the typing in place: the palette's frame stands
 * over it (`Popover over`), its first row a field lying exactly where the title bar's was, its list
 * dropped under it in the same frame (a menu's parts: `lx-menu-panel`, `OptionList`). The scopes
 * narrow it, counting what each holds while something is typed (⌥← ⌥→ move along them); ↑ ↓ move, ↵
 * opens, Escape clears and then closes, the focus going back to what had it, a press outside closes. Files are asked of localixd as the
 * person types; the last answer asked wins.
 */
import type { KeyboardEvent, RefObject } from 'react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

import { IconButton } from '../controls/button.tsx'
import { FileIcon } from '../controls/file-icon.tsx'
import { listKey } from '../controls/list-keys.ts'
import type { ListEntry } from '../controls/option-list.tsx'
import { entryId, OptionList } from '../controls/option-list.tsx'
import { Popover } from '../controls/popover.tsx'
import { Segmented } from '../controls/segmented.tsx'
import { SessionMark } from '../controls/session-mark.tsx'
import { Icon } from '../icons/icon.tsx'
import { giveBack } from '../lib/caret.ts'
import { useCoarse } from '../lib/screen.ts'
import type { PaletteEntry, PaletteScope, PaletteSources } from './palette-entries.ts'
import { fileEntries, PALETTE_SCOPES, paletteList, syncEntries } from './palette-entries.ts'
import type { PaletteKey } from './palette-keys.ts'
import { paletteKeyOf, stepScope } from './palette-keys.ts'

export type Scope = PaletteScope | 'All'

const SCOPES: readonly Scope[] = ['All', ...PALETTE_SCOPES]

/** The least width of the open frame: the title bar's field grows to it, centred where it was. */
const WIDE = 480

type Matches = readonly { readonly path: string; readonly folder: boolean }[]

export interface PaletteProps {
  readonly close: () => void
  /** The title bar's search field: the palette opens over it, in its place. */
  readonly anchor: RefObject<HTMLElement | null>
  readonly sources: PaletteSources
  /** The scope it opens on. */
  readonly scope: Scope
  /** localixd's files by name, for what is typed. */
  readonly search: (query: string) => Promise<{ readonly matches: Matches }>
}

/** What the empty list says of an ask for files: nothing is said to match before its answer. */
type Asked = 'answered' | 'waiting' | 'failed'
const NONE_SAID: { readonly [A in Asked]: string } = {
  answered: 'Nothing matches',
  waiting: 'Looking',
  failed: 'Files could not be searched',
}

/** localixd's files for `query`, asked again as it changes; an older answer never lands. */
function useMatches(search: PaletteProps['search'], query: string) {
  const [matches, setMatches] = useState<Matches>([])
  const [at, setAt] = useState<Asked>('answered')
  const asked = useRef(0)
  useEffect(() => {
    const ask = asked.current + 1
    asked.current = ask
    const typed = query.trim()
    if (typed === '') {
      setMatches([])
      setAt('answered')
      return
    }
    setAt('waiting')
    const land = (found: Matches, how: Asked) => {
      if (asked.current !== ask) return
      setMatches(found)
      setAt(how)
    }
    void search(typed).then(
      (found) => land(found.matches, 'answered'),
      () => land([], 'failed'),
    )
  }, [search, query])
  return { matches, at }
}

function leadOf({ look }: PaletteEntry) {
  if ('file' in look) return <FileIcon path={look.file} size={16} />
  if ('agent' in look)
    return <SessionMark harness={look.agent} svg={look.agent?.svg ?? null} size={16} />
  return <Icon name={look.icon} />
}

function listed(entry: PaletteEntry, group: string): ListEntry {
  return {
    id: entry.id,
    label: entry.title,
    lead: leadOf(entry),
    group,
    ...(entry.detail === '' ? {} : { detail: entry.detail }),
    ...(entry.keys === undefined ? {} : { keys: entry.keys }),
  }
}

/** What the palette's own keys do (`palette-keys.ts`). */
interface KeyHands {
  readonly scopeBy: (by: 1 | -1) => void
  readonly clear: () => void
  readonly close: () => void
}

const KEY_DOES: Readonly<Record<PaletteKey, (hands: KeyHands) => void>> = {
  'next-scope': (hands) => hands.scopeBy(1),
  'last-scope': (hands) => hands.scopeBy(-1),
  clear: (hands) => hands.clear(),
  close: (hands) => hands.close(),
}

const pressOf = (event: KeyboardEvent) => ({
  key: event.key,
  altKey: event.altKey,
  metaKey: event.metaKey,
  ctrlKey: event.ctrlKey,
  shiftKey: event.shiftKey,
  isComposing: event.nativeEvent.isComposing,
})

/** The open field: the title bar's, in its place, taking what is typed and the keys. */
function Field(props: {
  readonly field: RefObject<HTMLInputElement | null>
  readonly query: string
  readonly type: (query: string) => void
  /** The list's id, and its active entry's while it has one. */
  readonly list: string
  readonly active: string | undefined
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}) {
  return (
    <div className="lx-palette-field">
      <Icon name="search" />
      <input
        ref={props.field}
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-controls={props.list}
        aria-activedescendant={props.active}
        aria-label="Search the project"
        placeholder="Search sessions, files, commands"
        value={props.query}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        onChange={(event) => props.type(event.target.value)}
        onKeyDown={props.onKeyDown}
      />
      {/* Clear button while typed; Esc hint on desktop when empty. */}
      {props.query !== '' ? (
        <IconButton
          icon="cross"
          size="sm"
          label="Clear search"
          onClick={() => {
            props.type('')
            props.field.current?.focus({ preventScroll: true })
          }}
        />
      ) : useCoarse() ? null : (
        <kbd>esc</kbd>
      )}
    </div>
  )
}

function usePaletteList(props: PaletteProps, query: string, scope: Scope) {
  const all = useMemo(() => syncEntries(props.sources), [props.sources])
  const { matches, at } = useMatches(props.search, query)
  // Found once for what is typed: moving along the list finds nothing again.
  return useMemo(() => {
    const files = fileEntries(props.sources, matches)
    const { sections, counts } = paletteList(all, files, query, scope)
    const picks = sections.flatMap((section) => section.entries)
    const shown = sections.flatMap((section) =>
      section.entries.map((e) => listed(e, section.title)),
    )
    return { counts, picks, shown, at }
  }, [all, props.sources, matches, at, query, scope])
}

/** Shuts the palette by its key, the focus back to what had it; a pick moves it on its own. */
function useLeave(close: () => void): () => void {
  // Read as it is first drawn: by its effect the field has the focus.
  const [before] = useState(() => document.activeElement)
  return () => {
    close()
    giveBack(before)
  }
}

function Body(props: PaletteProps) {
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>(props.scope)
  const [active, setActive] = useState(0)
  const [shaking, setShaking] = useState(false)
  const prefix = useId()
  const field = useRef<HTMLInputElement>(null)
  const leave = useLeave(props.close)
  useEffect(() => field.current?.focus({ preventScroll: true }), [])
  const { counts, picks, shown, at } = usePaletteList(props, query, scope)
  const pick = (index: number) => {
    const entry = picks[index]
    if (entry === undefined) {
      if (query.trim() !== '') setShaking(true)
      return
    }
    props.close()
    entry.run()
  }
  const choose = (next: Scope) => {
    setScope(next)
    setActive(0)
    field.current?.focus({ preventScroll: true })
  }
  const hands: KeyHands = {
    scopeBy: (by) => choose(stepScope(SCOPES, scope, by)),
    clear: () => (setQuery(''), setActive(0)),
    close: leave,
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const own = paletteKeyOf(pressOf(event), query !== '')
    if (own !== null) KEY_DOES[own](hands)
    else if (event.key === 'Enter' && shown.length === 0 && query.trim() !== '') {
      event.preventDefault()
      setShaking(true)
      return
    }
    if (
      own !== null ||
      listKey(event, { count: shown.length, active, setActive, pick, close: leave })
    )
      event.preventDefault()
  }
  return (
    <div
      className={shaking ? 'lx-menu-panel lx-shake' : 'lx-menu-panel'}
      onAnimationEnd={() => setShaking(false)}
    >
      <Field
        field={field}
        query={query}
        type={(next) => (setQuery(next), setActive(0))}
        list={`${prefix}-list`}
        active={shown.length > 0 ? entryId(prefix, active) : undefined}
        onKeyDown={onKeyDown}
      />
      <div className="lx-palette-scopes">
        <Segmented
          label="Search in"
          role="tablist"
          choices={SCOPES.map((value) => ({ value, label: value, count: counts?.[value] }))}
          value={scope}
          pick={choose}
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
          empty={query.trim() === '' ? 'Nothing here yet' : NONE_SAID[at]}
        />
      </div>
    </div>
  )
}

/** Drawn while it is open: the field starts empty each time. */
export function Palette(props: PaletteProps) {
  return (
    <Popover
      open
      close={props.close}
      anchor={props.anchor}
      className="lx-palette"
      over={WIDE}
      escape={false}
    >
      <Body {...props} />
    </Popover>
  )
}
