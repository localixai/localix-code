//! The window's search: the field in the centre of the bar takes what is typed in place (⌘P, or a
//! click), and its list drops under it, one frame with the field on the window's own ground, as
//! the chat's composer and its suggestions are. A slim row of scopes counts what each type holds while something is typed
//! (⌥← ⌥→ change it); ↑ ↓ move the pick, ↵ opens it, Escape clears and then closes, a press
//! outside closes. The list is the strip's open menu (`search`, `unmenu`), so the window under it
//! takes no click while it is up.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { animate, AnimatePresence, m, useReducedMotion } from 'motion/react'
import { counts, entries, type Entry, search, SCOPES, type Scope, type Told } from './entries'
import { Count, Glyph, type Pictures, POP, SOFT } from './parts'
import { sections } from './sections'
import { List, type Listing } from './view'

export interface Host extends Pictures {
  post(text: string): void
  /** The window's glyph per kind of tab, by name. */
  kinds: Record<string, string>
}

const WIDE = 480

/** Where the list drops: under the field, centred on it, kept inside the window. */
function useUnder(field: React.RefObject<HTMLElement | null>, open: boolean) {
  const [place, setPlace] = useState({ left: 0, top: 0, width: WIDE })
  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      const box = field.current?.getBoundingClientRect()
      if (!box) return
      // Under the field and as wide: the two are one frame, the field its top, the list the rest.
      setPlace({ left: box.left, top: box.bottom - 1, width: box.width })
    }
    measure()
    // The field grows to the list's width as it opens: the list follows it frame by frame.
    const watch = new ResizeObserver(measure)
    if (field.current) watch.observe(field.current)
    addEventListener('resize', measure)
    return () => {
      watch.disconnect()
      removeEventListener('resize', measure)
    }
  }, [field, open])
  return place
}

function useHeight(open: boolean) {
  const body = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState<number | 'auto'>('auto')
  useLayoutEffect(() => {
    const node = body.current
    if (!node) return
    setHeight(node.offsetHeight)
    const watch = new ResizeObserver(() => setHeight(node.offsetHeight))
    watch.observe(node)
    return () => watch.disconnect()
  }, [open])
  return { body, height }
}

/** The scopes in a slim row; the chosen one's fill slides to it, moved to its measured place. */
function Scopes({
  scopes,
  scope,
  choose,
  counted,
  still,
}: {
  scopes: readonly (Scope | 'All')[]
  scope: Scope | 'All'
  choose: (scope: Scope | 'All') => void
  counted: Record<string, number> | null
  still: boolean
}) {
  const row = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ x: number; width: number } | null>(null)
  const moved = useRef(false)
  useLayoutEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>(`[data-scope="${scope}"]`)
    if (tab) setPlace({ x: tab.offsetLeft, width: tab.offsetWidth })
  }, [scope, scopes, counted])
  // The pages' sideways row: a narrow window scrolls the scopes, the chosen one kept in view.
  useEffect(
    () => (row.current ? observeAcross(row.current, '[aria-selected="true"]') : undefined),
    [],
  )
  useEffect(() => {
    if (row.current) rowInView(row.current, row.current.querySelector('[aria-selected="true"]'))
  }, [scope])
  const first = !moved.current
  if (place) moved.current = true
  return (
    <div ref={row} className="sx-scopes across" role="tablist" aria-label="Search in">
      {place && (
        <m.span
          className="sx-scope-on"
          aria-hidden="true"
          initial={false}
          animate={place}
          transition={still || first ? { duration: 0 } : POP}
        />
      )}
      {scopes.map((one) => (
        <button
          key={one}
          type="button"
          role="tab"
          aria-selected={one === scope}
          className="sx-scope"
          data-scope={one}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(one)}
        >
          <span>{one}</span>
          {counted && (
            <span className={counted[one] ? 'sx-count' : 'sx-count none'}>
              <Count value={counted[one] ?? 0} />
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

export function Search({
  told,
  open,
  host,
  setOpen,
}: {
  told: Told
  open: boolean
  host: Host
  setOpen: (open: boolean) => void
}) {
  const still = useReducedMotion() ?? false
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope | 'All'>('All')
  const [at, setAt] = useState(0)
  // Whether the pick last moved under the pointer: it then stands where pointed at once and
  // scrolls nothing, as a menu's does; a key moves it with a glide and keeps it in view.
  const pointed = useRef(false)
  const field = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const all = useMemo(() => entries(told, host.kinds), [told, host.kinds])
  const typed = query.trim()
  const found = useMemo(() => (typed ? search(all, typed) : []), [all, typed])
  const counted = useMemo(() => counts(found), [found])
  const scopes = useMemo(
    () =>
      (['All', ...SCOPES] as const).filter(
        (one) => one === 'All' || all.some((entry) => entry.scope === one),
      ),
    [all],
  )
  const laid = useMemo(() => sections(all, found, typed, scope), [all, found, typed, scope])
  const choosable: readonly Entry[] = useMemo(
    () => laid.flatMap((section) => section.entries),
    [laid],
  )
  const active = choosable.length ? Math.min(at, choosable.length - 1) : -1
  const place = useUnder(field, open)
  const { body, height } = useHeight(open)
  useEffect(() => {
    pointed.current = false
    setAt(0)
  }, [typed, scope])
  useEffect(() => {
    if (!open) {
      setQuery('')
      setScope('All')
      input.current?.blur()
      return
    }
    requestAnimationFrame(() => input.current?.focus())
  }, [open])
  // A small head-shake as a query stops finding anything.
  const had = useRef(found.length)
  useEffect(() => {
    if (open && typed && found.length === 0 && had.current !== 0 && !still && field.current) {
      void animate(
        field.current,
        { x: [0, -5, 5, -3, 3, -1, 0] },
        { duration: 0.36, ease: 'easeOut' },
      )
    }
    had.current = found.length
  }, [found.length, open, typed, still])
  // A press anywhere but on the field or the list closes it, and does nothing else.
  useEffect(() => {
    if (!open) return
    const away = (event: PointerEvent) => {
      const target = event.target as Node
      if (field.current?.contains(target) || list.current?.contains(target)) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    document.addEventListener('pointerdown', away, true)
    return () => document.removeEventListener('pointerdown', away, true)
  }, [open, setOpen])
  const choose = useCallback(
    (entry: Entry | undefined) => {
      if (!entry) return
      setOpen(false)
      host.post(entry.does)
    },
    [host, setOpen],
  )
  const point = useCallback((index: number) => {
    pointed.current = true
    setAt(index)
  }, [])
  const listing: Listing = useMemo(
    () => ({ at: active, point, choose, pictures: host, pointed: () => pointed.current }),
    [active, point, choose, host],
  )
  function keyed(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    const step = (by: number) => {
      event.preventDefault()
      pointed.current = false
      if (choosable.length) setAt((active + by + choosable.length) % choosable.length)
    }
    if (event.key === 'ArrowDown') step(1)
    else if (event.key === 'ArrowUp') step(-1)
    else if (event.altKey && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      event.preventDefault()
      const index = scopes.indexOf(scope)
      setScope(
        scopes[(index + (event.key === 'ArrowRight' ? 1 : scopes.length - 1)) % scopes.length]!,
      )
    } else if (event.key === 'Enter') {
      event.preventDefault()
      choose(choosable[active])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      if (query) setQuery('')
      else setOpen(false)
    }
  }
  return (
    <>
      <div
        ref={field}
        className={open ? 'sx-field open' : 'sx-field'}
        onClick={() => {
          if (!open) setOpen(true)
        }}
      >
        <Glyph look={{ glyph: 'search' }} pictures={host} />
        {open ? (
          <input
            ref={input}
            className="sx-input"
            value={query}
            spellCheck={false}
            autoComplete="off"
            placeholder="Search"
            role="combobox"
            aria-expanded="true"
            aria-controls="sx-list"
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `sx-${active}` : undefined}
            aria-label="Search sessions, commands and projects"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={keyed}
          />
        ) : (
          <button
            type="button"
            className="sx-words"
            aria-haspopup="listbox"
            aria-label="Search"
            title="Search"
          >
            Search
          </button>
        )}
        <AnimatePresence mode="popLayout" initial={false}>
          {open && query ? (
            <m.button
              key="clear"
              type="button"
              className="sx-clear"
              aria-label="Clear"
              onClick={() => {
                setQuery('')
                input.current?.focus()
              }}
              initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.6, rotate: -90 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.6, rotate: 90 }}
              transition={POP}
            >
              <Glyph look={{ glyph: 'close' }} pictures={host} />
            </m.button>
          ) : (
            <m.span
              key="keys"
              className="sx-keys"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {open ? 'esc' : '⌘P'}
            </m.span>
          )}
        </AnimatePresence>
      </div>
      <AnimatePresence>
        {open && (
          <m.div
            key="list"
            ref={list}
            className="sx-drop"
            role="dialog"
            aria-label="Search"
            style={{ left: place.left, top: place.top, width: place.width }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: still ? 0 : 0.14, ease: 'easeOut' }}
          >
            {scopes.length > 2 && (
              <Scopes
                scopes={scopes}
                scope={scope}
                choose={setScope}
                counted={typed ? counted : null}
                still={still}
              />
            )}
            <m.div
              className="sx-body"
              animate={{ height }}
              transition={still ? { duration: 0 } : SOFT}
            >
              <div ref={body} id="sx-list" role="listbox" aria-label="Results" className="sx-list">
                {laid.length ? (
                  <List laid={laid} listing={listing} />
                ) : (
                  <div className="sx-none">
                    {typed ? (
                      <>
                        No results for “{typed}”
                        {scope !== 'All' && counted.All ? (
                          <>
                            {' '}
                            ·{' '}
                            <button type="button" onClick={() => setScope('All')}>
                              Search everything ({counted.All})
                            </button>
                          </>
                        ) : null}
                      </>
                    ) : (
                      'Nothing here yet'
                    )}
                  </div>
                )}
              </div>
            </m.div>
            <span className="sx-sr" role="status" aria-live="polite">
              {typed ? `${found.length} results` : ''}
            </span>
          </m.div>
        )}
      </AnimatePresence>
    </>
  )
}
