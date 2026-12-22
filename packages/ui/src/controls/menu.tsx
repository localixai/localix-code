/**
 * A trigger that opens a list to pick from: the session's overflow menu, the model and mode
 * pickers. The panel takes focus when it opens and the keys move through it; picking, Escape or
 * the window giving way to another closes it and gives focus back to the trigger, and Tab closes it
 * and goes on from there. A long list (a daemon's seventy models) gets a
 * filter field on top that keeps the focus: typing narrows, the arrows move, Enter picks, and
 * each value stays under its group's name. A place outside the trigger may open it (`openAsk`):
 * the composer's branch chip opens the Git view's branch menu so. Under a finger the panel is the
 * ui's one bottom sheet (`Drawer`: dragged down, the veil tapped or Back shuts it); a mouse keeps
 * the dropdown.
 */
import type { KeyboardEvent, ReactNode } from 'react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { listKey } from './list-keys.ts'
import type { ListEntry } from './option-list.tsx'
import { entryId, filterEntries, OptionList } from './option-list.tsx'
import { Drawer } from './drawer.tsx'
import type { Side } from './popover.tsx'
import { Popover } from './popover.tsx'
import { touchFirst } from '../lib/caret.ts'
import { useCoarse } from '../lib/screen.ts'

/** From this many entries a list that may be filtered shows its filter field. */
const FILTER_FROM = 10

export interface MenuProps {
  readonly label: string
  readonly entries: readonly ListEntry[]
  readonly pick: (entry: ListEntry) => void
  /** Draws the trigger; spread `props` on the button. */
  readonly trigger: (props: MenuTriggerProps) => ReactNode
  readonly role?: 'menu' | 'listbox'
  readonly side?: Side | undefined
  readonly align?: 'start' | 'end' | undefined
  readonly className?: string
  /** The filter field's placeholder, for a list long enough to need one. */
  readonly filter?: string
  /** The panel stands in the viewport by the trigger: for a trigger in a row that clips. */
  readonly fixed?: boolean
  /** An ask from elsewhere to open: the menu opens once for each, and says it took it. */
  readonly openAsk?: MenuAsk | null | undefined
  /** What the rows are about, over them (a link's address): no row of its own, keys skip it. */
  readonly head?: ReactNode
}

/** One ask to open a menu, a new object each time; `asked` tells the asker it was taken. */
export interface MenuAsk {
  readonly asked: () => void
}

interface MenuTriggerProps {
  readonly ref: (node: HTMLButtonElement | null) => void
  readonly 'aria-haspopup': 'menu' | 'listbox'
  readonly 'aria-expanded': boolean
  readonly onClick: () => void
}

const firstActive = (entries: readonly ListEntry[]): number => {
  const checked = entries.findIndex((entry) => entry.checked && !entry.disabled)
  if (checked >= 0) return checked
  const enabled = entries.findIndex((entry) => !entry.disabled)
  return enabled >= 0 ? enabled : 0
}

/** Typeahead window for short menus without a filter field, in milliseconds. */
const TYPEAHEAD_MS = 1000

function entryLabelText(entry: ListEntry): string {
  return (typeof entry.label === 'string' ? entry.label : entry.id).toLowerCase()
}

interface PanelProps {
  readonly props: MenuProps
  readonly choose: (entry: ListEntry) => void
  readonly shut: () => void
}

function useTypeahead(
  filtering: boolean,
  shown: readonly ListEntry[],
  setActive: (index: number) => void,
) {
  const typed = useRef({ text: '', at: 0 })
  return (event: KeyboardEvent) => {
    if (
      filtering ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.key.length !== 1 ||
      event.key.trim() === ''
    ) {
      return
    }
    const now = Date.now()
    const prefixText =
      now - typed.current.at <= TYPEAHEAD_MS
        ? typed.current.text + event.key.toLowerCase()
        : event.key.toLowerCase()
    typed.current = { text: prefixText, at: now }
    const match = shown.findIndex(
      (entry) => !entry.disabled && entryLabelText(entry).startsWith(prefixText),
    )
    if (match >= 0) setActive(match)
  }
}

/** The open panel: the optional filter field, then the list. */
function MenuPanel({ props, choose, shut }: PanelProps) {
  const { label, entries, role = 'menu', filter } = props
  const [query, setQuery] = useState('')
  const shown = useMemo(() => filterEntries(entries, query), [entries, query])
  const [active, setActive] = useState(() => firstActive(entries))
  // The row the keys are on shows once a key moves; under a finger nothing is lit before then.
  const [keyed, setKeyed] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const prefix = useId()
  const filtering = filter !== undefined && entries.length >= FILTER_FROM
  const typeahead = useTypeahead(filtering, shown, setActive)
  useEffect(() => {
    if (filtering && !touchFirst()) field.current?.focus({ preventScroll: true })
    else panel.current?.focus({ preventScroll: true })
  }, [filtering])
  const pickAt = (index: number) => {
    const entry = shown[index]
    if (entry && !entry.disabled) choose(entry)
  }
  const keys = {
    count: shown.length,
    active,
    setActive,
    pick: pickAt,
    close: shut,
    disabled: (index: number) => Boolean(shown[index]?.disabled),
  }
  const onKeyDown = (event: KeyboardEvent) => {
    // The focus goes back first, so the browser's own Tab steps from the trigger.
    if (event.key === 'Tab') return shut()
    setKeyed(true)
    if (listKey(event, keys)) event.preventDefault()
    else typeahead(event)
  }
  const activeId = shown.length > 0 ? entryId(prefix, active) : undefined
  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="lx-menu-panel"
      data-keyed={keyed || undefined}
      aria-activedescendant={filtering ? undefined : activeId}
      onKeyDown={filtering ? undefined : onKeyDown}
    >
      {props.head === undefined ? null : <div className="lx-menu-head">{props.head}</div>}
      {filtering ? (
        <input
          ref={field}
          className="lx-menu-filter"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls={`${prefix}-list`}
          aria-activedescendant={activeId}
          aria-label={`Filter ${label.toLowerCase()}`}
          placeholder={filter}
          value={query}
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
        />
      ) : null}
      <div className="lx-menu-scroll" id={`${prefix}-list`}>
        <OptionList
          entries={shown}
          active={active}
          setActive={setActive}
          pick={pickAt}
          role={role}
          label={label}
          idPrefix={prefix}
          empty="Nothing matches"
        />
      </div>
    </div>
  )
}

export function Menu(props: MenuProps) {
  const { trigger, role = 'menu', side, align, className, pick } = props
  const [open, setOpen] = useState(false)
  // Under a finger the list is a bottom sheet of rows a finger's size, as a phone's menus are.
  const sheet = useCoarse()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  const close = useCallback(() => setOpen(false), [])
  const shut = useCallback(() => {
    setOpen(false)
    button.current?.focus()
  }, [])
  useEffect(() => {
    if (!open || sheet) return undefined
    globalThis.addEventListener('blur', shut)
    return () => globalThis.removeEventListener('blur', shut)
  }, [open, sheet, shut])
  const choose = (entry: ListEntry) => {
    shut()
    pick(entry)
  }
  const { openAsk } = props
  useEffect(() => {
    if (!openAsk) return
    setOpen(true)
    openAsk.asked()
  }, [openAsk])
  return (
    <div ref={root} className={className ? `lx-menu ${className}` : 'lx-menu'}>
      {trigger({
        ref: (node) => {
          button.current = node
        },
        'aria-haspopup': role,
        'aria-expanded': open,
        onClick: () => setOpen((value) => !value),
      })}
      {open ? (
        sheet ? (
          <Drawer
            open={open}
            close={close}
            title={props.label}
            // A sheet of actions is its rows alone, as a phone's own; a picker keeps its name.
            {...(role === 'menu' ? {} : { head: {} })}
            fit
          >
            <MenuPanel props={props} choose={choose} shut={shut} />
          </Drawer>
        ) : (
          <Popover
            open={open}
            close={close}
            onEscape={shut}
            anchor={root}
            side={side}
            align={align}
            fixed={props.fixed}
          >
            <MenuPanel props={props} choose={choose} shut={shut} />
          </Popover>
        )
      ) : null}
    </div>
  )
}
