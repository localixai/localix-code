//! Inline suggestions follow the caret: commands after a leading `/`, files and folders after an
//! `@`. At the top the `@` list is its Context group (the changes, the session's terminal, the
//! Commits level, `sources.ts`) and then the project's search; a folder's entries, or the commits,
//! are a level opened (`folder-levels.ts`), with the crumbs back over it; a reply to an older word
//! is dropped. What is picked becomes a chip of the draft, never words in it.
import React, { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { AvailableCommand } from '@localix-ai/localixd-sdk'
import { IconButton } from '../shared/button'
import { nth } from '../shared/nth'
import { FileGlyph } from './file-glyph'
import { COMMITS, crumbsOf, levelRows, marks, moveLevels, rowAction, rowOf, type FolderEntry, type PathRow } from './folder-levels'
import type { GlyphTable } from './glyph-table'
import type { Ref } from './prompt-blocks'
import { Icon } from './primitives'
import type { Chat } from './session'
import { commitRows, sourceRows, type SourceRow, type Sources } from './sources'

/** The word being typed after a mark: `/` a command, `@` a file; where its mark is. */
interface Word {
  readonly kind: '/' | '@'
  readonly query: string
  readonly start: number
}

/** A command the agent offers, as a row of the `/` list. */
interface CommandRow {
  readonly kind: 'command'
  readonly icon: string
  readonly name: string
  readonly about: string | null | undefined
  /** What it types into the draft. */
  readonly text: string
}

/** A row of the inline list: a command, a source of the Context group, or a file or folder. */
export type Row = CommandRow | SourceRow | PathRow

function token(input: HTMLTextAreaElement): Word | null {
  const before = input.value.slice(0, input.selectionStart)
  const match = before.match(/(^|\s)([/@])([^\s]*)$/)
  if (!match || (match[2] === '/' && before.length !== nth(match, 0).length - nth(match, 1).length)) return null
  const kind = match[2] === '/' ? '/' : '@'
  const query = nth(match, 3)
  return { kind, query, start: before.length - query.length - 1 }
}
function commands(query: string, known: readonly AvailableCommand[]): CommandRow[] {
  return known.filter((c) => c.name.toLowerCase().includes(query) || c.description?.toLowerCase().includes(query))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(query)) - Number(!b.name.toLowerCase().startsWith(query)))
    .slice(0, 50).map((c): CommandRow => ({ kind: 'command', icon: 'slash', name: `/${c.name}`, about: c.description, text: `/${c.name} ` }))
}

const searchDelay = 80

/** The `@` list's rows: at the top the sources then the search's for the word, in a level the
 *  folder's entries or the commits narrowed by it. */
/** What the inline list reads of the chat: the project's search and a folder's entries. */
type Lister = Pick<Chat, 'search' | 'list'>

interface FilesGiven {
  readonly word: Word | null
  /** The level open, none at the top. */
  readonly folder: string | null
  readonly enabled: boolean
  readonly chat: Lister
  readonly sources: Sources
}

function useFiles({ word, folder, enabled, chat, sources }: FilesGiven): (SourceRow | PathRow)[] | null {
  const [found, setFound] = useState<{ word: Word; items: PathRow[] } | null>(null)
  const [listed, setListed] = useState<{ folder: string; entries: readonly FolderEntry[] } | null>(null)
  useEffect(() => {
    if (word?.kind !== '@' || !enabled || folder !== null) return
    // A search waits for a pause in typing; a reply to an older word is dropped.
    let active = true
    const timer = setTimeout(() => chat.search(word.query).catch((): readonly { path: string; kind: string }[] => []).then((files) => {
      if (active) setFound({ word, items: files.map((f) => rowOf(f.path, f.kind)) })
    }), searchDelay)
    return () => { active = false; clearTimeout(timer) }
  }, [word, folder, enabled, chat])
  useEffect(() => {
    if (folder === null || folder === COMMITS || !enabled) return
    // A folder is listed once as it opens; what is typed then narrows it here.
    let active = true
    chat.list(folder).catch((): readonly FolderEntry[] => []).then((entries) => { if (active) setListed({ folder, entries }) })
    return () => { active = false }
  }, [folder, enabled, chat])
  if (word?.kind !== '@') return null
  if (folder === COMMITS) return commitRows(sources, word.query)
  if (folder !== null) return listed?.folder === folder ? levelRows(folder, listed.entries, word.query) : null
  return found && found.word === word ? [...sourceRows(sources, word.query), ...found.items] : null
}

interface SuggestionsGiven {
  readonly input: RefObject<HTMLTextAreaElement | null>
  /** Puts `text` in the draft, the caret at `caret`. */
  readonly replace: (text: string, caret: number) => void
  readonly chat: Lister
  readonly known: readonly AvailableCommand[]
  readonly enabled: boolean
  readonly attach: (ref: Ref) => void
  readonly sources: Sources
}

export function useSuggestions({ input, replace, chat, known, enabled, attach, sources }: SuggestionsGiven) {
  const [word, setWord] = useState<Word | null>(null)
  const [levels, setLevels] = useState<string[]>([])
  const [position, setPosition] = useState(0)
  const folder = word?.kind === '@' ? levels.at(-1) ?? null : null
  const files = useFiles({ word, folder, enabled, chat, sources })
  const items: Row[] | null = !enabled ? null : word?.kind === '/' ? commands(word.query.toLowerCase(), known) : files
  const at = items?.length ? Math.min(position, items.length - 1) : 0
  const refresh = () => {
    const next = enabled && input.current ? token(input.current) : null
    if (next?.kind === word?.kind && next?.query === word?.query && next?.start === word?.start) return
    // A new `@` begins at the top again; the same one typed on keeps its level.
    if (!next || next.start !== word?.start || next.kind !== word?.kind) setLevels([])
    setPosition(0)
    setWord(next)
  }
  const shut = () => { setWord(null); setLevels([]) }
  // The word typed after the mark, taken out of the draft (`keep` leaves the mark itself).
  const unword = (keep: boolean) => {
    const node = input.current
    if (!node || !word) return
    const cut = word.start + (keep ? 1 : 0)
    replace(node.value.slice(0, cut) + node.value.slice(node.selectionStart), cut)
  }
  const move = (next: string[]) => {
    setLevels(next)
    setPosition(0)
    unword(true)
    if (word) setWord({ ...word, query: '' })
  }
  const pick = (i: number, key = 'Enter') => {
    const item = items?.[i]
    if (!item || !word) return
    if (item.kind === 'command') {
      const node = input.current
      if (!node) return
      replace(node.value.slice(0, word.start) + item.text + node.value.slice(node.selectionStart),
        word.start + item.text.length)
      return shut()
    }
    const act = rowAction(item, key)
    if (act === 'open') move(moveLevels(levels, { type: 'open', path: item.kind === 'commits' ? COMMITS : 'path' in item ? item.path : '' }))
    else if (act === 'attach' && item.kind !== 'commits') {
      unword(false)
      attach(item.kind === 'source' ? item.ref : item.kind === 'dir' ? { kind: 'folder', path: item.path }
        : { kind: 'file', path: item.path })
      shut()
    }
  }
  function key(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!word || e.nativeEvent.isComposing) return false
    if (e.key === 'Escape') { shut(); return true }
    // Backspace with nothing typed after the `@` goes up a level rather than taking the mark.
    if (e.key === 'Backspace' && word.kind === '@' && !word.query && levels.length) {
      move(moveLevels(levels, { type: 'back' }))
      return true
    }
    if (!items?.length) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      setPosition((at + items.length + (e.key === 'ArrowDown' ? 1 : -1)) % items.length)
    } else if (e.key === 'Enter' || e.key === 'Tab') pick(at, e.key)
    else if (e.key === 'ArrowRight' && word.kind === '@' && rowAction(nth(items, at), e.key)) pick(at, e.key)
    else return false
    return true
  }
  const jump = (to: number) => move(moveLevels(levels, { type: 'jump', at: to }))
  return { refresh, shut, pick, key, items, at, setPosition, word, levels, jump }
}

/** The name with the letters the query matched in bold. */
export function Match({ name, query }: { name: string; query: string }) {
  return <span className="name">{marks(name, query).map(([text, bold], i) =>
    bold ? <b key={i}>{text}</b> : <React.Fragment key={i}>{text}</React.Fragment>)}</span>
}

/** The way back from a folder opened: Back, then `@` and each folder, the last the one shown. */
function Crumbs({ levels, jump }: { levels: readonly string[]; jump: (to: number) => void }) {
  const crumbs = crumbsOf(levels)
  // A press here keeps the field's focus and its caret.
  return <nav className="crumbs" aria-label="Folders" onMouseDown={(e) => e.preventDefault()}>
    <IconButton label="Back" title="Go up a level" onClick={() => jump(levels.length - 2)}>
      <Icon name="back" /></IconButton>
    <ol>{crumbs.map((crumb, i) => <li key={crumb.at}>
      {i > 0 && <Icon name="right" className="sep" />}
      <button type="button" className="crumb" aria-current={i === crumbs.length - 1 ? 'location' : undefined}
        onClick={() => jump(crumb.at)}>{crumb.label}</button>
    </li>)}</ol>
  </nav>
}

/** A row's picture: a command's or a source's line glyph, a file's or folder's own picture. */
function RowPicture({ item, glyphs }: { item: Row; glyphs: GlyphTable | null }) {
  if (item.kind === 'command') return <Icon name={item.icon} />
  if (item.kind === 'source' || item.kind === 'commits') return <Icon name={item.glyph} />
  return <FileGlyph table={glyphs} name={item.name} folder={item.kind === 'dir'} />
}

const context = (item: Row) => item.kind === 'source' || item.kind === 'commits'

/** The heading over a group of the `@` list's top, where it holds both groups. */
function groupOf(items: readonly Row[], i: number) {
  if (!items.some(context) || !items.some((item) => !context(item))) return null
  if (i === 0 && context(nth(items, 0))) return 'Context'
  return i > 0 && context(nth(items, i - 1)) && !context(nth(items, i)) ? 'Files' : null
}

/** The inline list's state and what it does, as `useSuggestions` gives them. */
export type Menu = ReturnType<typeof useSuggestions>

export function Suggestions({ menu, hasCommands, glyphs }: { menu: Menu; hasCommands: boolean; glyphs: GlyphTable | null }) {
  const row = useRef<HTMLDivElement>(null)
  const { items, at, word, levels } = menu
  useLayoutEffect(() => { row.current?.scrollIntoView({ block: 'nearest' }) }, [at, items?.length])
  const slash = word?.kind === '/'
  const deep = !slash && levels.length > 0
  const commits = deep && levels.at(-1) === COMMITS
  const label = slash ? 'Commands' : commits ? 'Commits' : items?.some(context) ? 'Context' : 'Files'
  return <div className="inline" id="inline" role="group" aria-label={label} hidden={!items}>
    {items && deep && <Crumbs levels={levels} jump={menu.jump} />}
    {items && <div className="items" id="inline-list" role="listbox" aria-label={label}>
      {items.map((item, i) => <React.Fragment key={'id' in item ? item.id : 'text' in item ? item.text : item.path}>
        {!deep && !slash && groupOf(items, i) && <div className="group" aria-hidden="true">{groupOf(items, i)}</div>}
        <div className="item" id={`opt${i}`} role="option"
          aria-selected={i === at} data-active={i === at ? '' : undefined} ref={i === at ? row : null}
          onMouseDown={(e) => { e.preventDefault(); menu.pick(i, 'click') }} onMouseMove={() => menu.setPosition(i)}>
          <RowPicture item={item} glyphs={glyphs} />
          <Match name={item.name} query={word?.query ?? ''} />
          {item.about && <span className="about" title={item.about}>{`‎${item.about}‎`}</span>}
          {(item.kind === 'dir' || item.kind === 'commits') && <Icon name="right" className="open" />}
        </div>
      </React.Fragment>)}
      {!items.length && <p className="none">{slash ? hasCommands ? 'No Matching Commands' : 'No Commands'
        : commits ? 'No Matching Commits' : deep && !word?.query ? 'Empty Folder' : 'No Matching Files'}</p>}
    </div>}
  </div>
}
