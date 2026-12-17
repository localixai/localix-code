/**
 * The `@` and `/` list over the composer, drawn as the editor's own suggest widget: its colours,
 * the editor's font, 22px rows with an icon column, the typed letters highlighted in each name,
 * the detail right-aligned in a quieter colour (a path cut from its start so its end stays; the
 * focused row keeps its detail when the list is narrow), at most twelve rows before it scrolls.
 * `@` rows keep small, dim group names; `/` lists the agent's commands with their argument hint.
 * The field keeps the focus and names the focused row (`aria-activedescendant`).
 */
import type { CommandView, Suggestion, SuggestionGroup } from '@localix-code/contracts'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'

import { entryId } from '../controls/option-list.tsx'
import { Icon } from '../icons/icon.tsx'
import { matchMarks } from './match-marks.ts'
import { MentionCrumbs } from './mention-crumbs.tsx'
import { MentionIcon } from './mention-icon.tsx'
import { rowKey } from './use-mentions.ts'
import type { Suggestions } from './use-suggest.ts'

const GROUP_NAMES: { readonly [G in SuggestionGroup]: string } = {
  kinds: 'Browse',
  editors: 'Open editors',
  context: 'Context',
  files: 'Files',
  folders: 'Folders',
  symbols: 'Symbols',
  git: 'Git',
  sessions: 'Sessions',
  github: 'GitHub',
}

/** From this many commands, skills follow the commands. */
const SKILLS_LAST_FROM = 9

/** A group's name: files on an empty `@` are the recent ones. */
function groupName(group: SuggestionGroup, query: string): string {
  return group === 'files' && query === '' ? 'Recent' : GROUP_NAMES[group]
}

function orderCommands(commands: readonly CommandView[]): readonly CommandView[] {
  if (commands.length < SKILLS_LAST_FROM) return commands
  return [...commands.filter((c) => !c.skill), ...commands.filter((c) => c.skill)]
}

/** The rows in the order the list shows them, so an index picks the row it shows. */
export function shownItems(open: Suggestions): readonly (Suggestion | CommandView)[] {
  return 'waiting' in open ? open.items : orderCommands(open.items)
}

interface Row {
  readonly id: string
  readonly icon: ReactNode
  readonly label: ReactNode
  readonly qualifier: string | null
  readonly detail: string
  readonly path: boolean
  readonly group: string | null
  /** The row opens a level: a chevron at its end. */
  readonly drills: boolean
}

function Marked({ name, query }: { readonly name: string; readonly query: string }) {
  return (
    <>
      {matchMarks(name, query).map((part, index) =>
        part.hit ? (
          // oxlint-disable-next-line react/no-array-index-key
          <span key={index} className="lx-sw-hit">
            {part.text}
          </span>
        ) : (
          part.text
        ),
      )}
    </>
  )
}

/** Group names show only at the top, and only when the rows come from more than one group. */
function mentionRows(rows: readonly Suggestion[], query: string, top: boolean): Row[] {
  const grouped = top && new Set(rows.map((row) => row.group)).size > 1
  return rows.map((row, index) => ({
    id: `${rowKey(row)}#${index}`,
    icon: <MentionIcon row={row} />,
    label: <Marked name={row.label} query={query} />,
    qualifier: null,
    detail: row.detail,
    path: row.ref !== null && 'path' in row.ref,
    group: grouped ? groupName(row.group, query) : null,
    drills: row.scope !== null,
  }))
}

function commandRows(commands: readonly CommandView[], query: string): Row[] {
  return orderCommands(commands).map((command) => ({
    id: command.name,
    icon: <Icon name={command.skill ? 'sparkle' : 'slash'} />,
    label: (
      <>
        /<Marked name={command.name} query={query} />
      </>
    ),
    qualifier: command.hint,
    detail: command.description,
    path: false,
    group: null,
    drills: false,
  }))
}

function MentionNote({ open }: { readonly open: Extract<Suggestions, { kind: 'mention' }> }) {
  if (open.items.length === 0 && (open.waiting || open.fresh)) {
    return (
      <div className="lx-sw-note lx-suggest-wait" role="status">
        <span className="lx-spinner" aria-hidden="true" />
        Looking
      </div>
    )
  }
  return (
    <>
      {open.items.length === 0 ? <div className="lx-sw-note">Nothing matches</div> : null}
      {open.partial ? (
        <div className="lx-sw-note lx-sw-foot">Some results are still loading</div>
      ) : null}
    </>
  )
}

interface RowViewProps {
  readonly row: Row
  readonly id: string
  readonly focused: boolean
  readonly hover: () => void
  readonly press: () => void
}

function RowView({ row, id, focused, hover, press }: RowViewProps) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={focused}
      data-focused={focused ? '' : undefined}
      className="lx-sw-row"
      onMouseMove={focused ? undefined : hover}
      onClick={press}
    >
      <span className="lx-sw-icon">{row.icon}</span>
      <span className="lx-sw-label">{row.label}</span>
      {row.qualifier ? <span className="lx-sw-qualifier">{row.qualifier}</span> : null}
      {row.detail ? (
        <span className="lx-sw-detail" data-path={row.path ? '' : undefined} title={row.detail}>
          <bdi>{row.detail}</bdi>
        </span>
      ) : null}
      {row.drills ? <Icon name="chevron-right" size={12} className="lx-sw-chevron" /> : null}
    </div>
  )
}

export interface SuggestPopupProps {
  readonly open: Suggestions
  readonly active: number
  readonly setActive: (index: number) => void
  readonly pick: (index: number) => void
  /** Back to a crumb's level (null: the top). */
  readonly jump: (scope: string | null) => void
  readonly idPrefix: string
}

export function SuggestPopup(props: SuggestPopupProps) {
  const { open, active, setActive, pick, jump, idPrefix } = props
  const box = useRef<HTMLDivElement>(null)
  const mentions = 'waiting' in open
  const query = open.trigger.query
  const rows = mentions
    ? mentionRows(open.items, query, open.levels.length === 0)
    : commandRows(open.items, query)
  useEffect(() => {
    box.current?.querySelector('[data-focused]')?.scrollIntoView({ block: 'nearest' })
  }, [active, rows.length])
  return (
    <div className="lx-sw" onMouseDown={(event) => event.preventDefault()}>
      {mentions ? <MentionCrumbs crumbs={open.crumbs} jump={jump} /> : null}
      <div
        ref={box}
        className="lx-sw-list"
        role="listbox"
        aria-label={mentions ? 'Context' : 'Commands'}
      >
        {rows.map((row, index) => (
          <div key={row.id} role="presentation">
            {row.group && row.group !== rows[index - 1]?.group ? (
              <div className="lx-sw-group" role="presentation">
                {row.group}
              </div>
            ) : null}
            <RowView
              row={row}
              id={entryId(idPrefix, index)}
              focused={index === active}
              hover={() => setActive(index)}
              press={() => pick(index)}
            />
          </div>
        ))}
        {!mentions && rows.length === 0 ? (
          <div className="lx-sw-note">{open.known ? 'No such command' : 'No commands yet'}</div>
        ) : null}
      </div>
      {mentions ? <MentionNote open={open} /> : null}
    </div>
  )
}
