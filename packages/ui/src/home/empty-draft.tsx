/**
 * A new chat before its first prompt, drawn like the editor's empty-editor page: the lab's mark,
 * then a short list of things to start with, each a row with its glyph, its label and its keys as
 * separate keycaps; only the rows that apply, in a fixed order (ask about the focused file, fix
 * the workspace's problems, review its changes, add context, commands, the history, the chat in an
 * editor tab). The rows put what they need into the composer (`composer-handle.tsx`) and focus it;
 * ↑↓ move between them, Enter runs one. They fade out while the draft holds anything.
 */
import type { ActiveEditor, DraftPart, WorkspaceView } from '@localix-code/contracts'
import type { KeyboardEvent } from 'react'
import { useEffect, useState } from 'react'

import type { Slot } from '../composer/composer-handle.tsx'
import { implicitRef } from '../composer/ref-face.ts'
import { listenTo } from '../composer/signals.ts'
import type { UiHost } from '../host.tsx'
import { useHost, usePlace } from '../host.tsx'
import { Codicon } from '../icons/icon.tsx'
import { keycaps, onMac } from '../lib/keycaps.ts'
import { useAbilities, useBindings } from '../abilities.tsx'
import { useHistoryToggle } from './history.tsx'
import { startRows } from './start-rows.ts'
import type { StartRow } from './start-rows.ts'

export interface EmptyDraftProps {
  readonly workspace: WorkspaceView
  readonly slot: Slot
  /** The draft holds something: the rows step back. */
  readonly quiet: boolean
}

function useEditor(host: UiHost): ActiveEditor | null {
  const [editor, setEditor] = useState<ActiveEditor | null>(null)
  useEffect(() => listenTo(host, { editor: (signal) => setEditor(signal.editor) }), [host])
  return editor
}

function Keycaps({ keys }: { readonly keys: readonly string[] }) {
  return (
    <span className="lx-start-keys" aria-hidden="true">
      {keys.map((key) => (
        <kbd key={key} className="lx-keycap">
          {key}
        </kbd>
      ))}
    </span>
  )
}

const MOVES: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 }

/** ↑↓ move the focus between the rows; the browser's Enter presses the focused one. */
function onListKey(event: KeyboardEvent<HTMLUListElement>) {
  const move = MOVES[event.key]
  if (move === undefined) return
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')]
  const at = rows.findIndex((row) => row === document.activeElement)
  rows[Math.max(0, Math.min(rows.length - 1, at + move))]?.focus()
  event.preventDefault()
}

export function EmptyDraft({ workspace, slot, quiet }: EmptyDraftProps) {
  const host = useHost()
  const editor = useEditor(host)
  const history = useHistoryToggle()
  const mac = onMac()
  const bindings = useBindings()
  const insert = (parts: readonly DraftPart[]) => host.signal({ type: 'insert', parts })
  const rows = startRows({
    editor: editor ? implicitRef(editor) : null,
    label: editor?.label ?? null,
    workspace,
    inEditor: usePlace() === 'editor',
    can: useAbilities().intents,
  })
  const run: { readonly [K in StartRow['action']]: (row: StartRow) => void } = {
    insert: (row) => insert(row.parts),
    fix: () => host.post({ type: 'problems.fix' }),
    review: () => host.post({ type: 'changes.review' }),
    mention: () => slot.current?.mention(),
    command: () => slot.current?.command(),
    history: () => history(),
    editor: () => host.post({ type: 'chat.pop' }),
  }
  return (
    <div className="lx-empty-draft">
      <span className="lx-empty-mark" aria-hidden="true" />
      <ul
        className="lx-start"
        data-quiet={quiet ? '' : undefined}
        aria-label="Start with"
        onKeyDown={onListKey}
      >
        {rows.map((row) => {
          const binding = row.binding ? bindings[row.binding] : undefined
          const keys = binding ? keycaps(binding, mac) : row.keys
          return (
            <li key={row.id}>
              <button
                type="button"
                className="lx-start-row"
                title={row.label}
                aria-label={row.label}
                tabIndex={quiet ? -1 : 0}
                onClick={() => run[row.action](row)}
              >
                <Codicon name={row.glyph} size={16} className="lx-start-glyph" />
                <span className="lx-start-label">{row.label}</span>
                {keys.length > 0 ? <Keycaps keys={keys} /> : null}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
