/**
 * A new chat before its first prompt, drawn like the editor's empty-editor page: the lab's mark,
 * then a short list of things to start with, each a row with its glyph, its label and its keys as
 * separate keycaps; only the rows that apply, in a fixed order (ask about the focused file, fix
 * the workspace's problems, review its changes, add context, commands, the history, the chat in an
 * editor tab, and where no agent runs, adding one in Settings). The rows put what they need into the composer (`composer-handle.tsx`) and focus it;
 * ↑↓ move between them, Enter runs one. They fade out while the draft holds anything.
 */
import { StartList } from '../controls/start-list.tsx'
import type { ActiveEditor, DraftPart, WorkspaceView } from '@localix-code/contracts'
import { useEffect, useState } from 'react'

import type { Slot } from '../composer/composer-handle.tsx'
import { implicitRef } from '../composer/ref-face.ts'
import { listenTo } from '../composer/signals.ts'
import type { UiHost } from '../host.tsx'
import { useHost, usePlace } from '../host.tsx'
import { Codicon } from '../icons/icon.tsx'
import { keycaps } from '../lib/keycaps.ts'
import { onMac } from '../workspace/key-table.ts'
import { useAbilities, useBindings } from '../abilities.tsx'
import { useHistoryToggle } from './history.tsx'
import { askSettings } from './settings-at.ts'
import { startRows } from './start-rows.ts'
import type { StartRow } from './start-rows.ts'

export interface EmptyDraftProps {
  readonly workspace: WorkspaceView
  readonly slot: Slot
  /** The draft holds something: the rows step back. */
  readonly quiet: boolean
  /** An agent runs on the machine; with none, the last row adds one. */
  readonly agent: boolean
}

function useEditor(host: UiHost): ActiveEditor | null {
  const [editor, setEditor] = useState<ActiveEditor | null>(null)
  useEffect(() => listenTo(host, { editor: (signal) => setEditor(signal.editor) }), [host])
  return editor
}

export function EmptyDraft({ workspace, slot, quiet, agent }: EmptyDraftProps) {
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
    agent,
  })
  const run: { readonly [K in StartRow['action']]: (row: StartRow) => void } = {
    insert: (row) => insert(row.parts),
    fix: () => host.post({ type: 'problems.fix' }),
    review: () => host.post({ type: 'changes.review' }),
    mention: () => slot.current?.mention(),
    command: () => slot.current?.command(),
    history: () => history(),
    editor: () => host.post({ type: 'chat.pop' }),
    agents: () => askSettings('agents'),
  }
  return (
    <div className="lx-empty-draft">
      <span className="lx-empty-mark" aria-hidden="true" />
      <StartList
        label="Start with"
        quiet={quiet}
        starts={rows.map((row) => {
          const binding = row.binding ? bindings[row.binding] : undefined
          return {
            id: row.id,
            label: row.label,
            run: () => run[row.action](row),
            glyph: <Codicon name={row.glyph} size={16} className="lx-start-glyph" />,
            keys: binding ? keycaps(binding, mac) : row.keys,
          }
        })}
      />
    </div>
  )
}
