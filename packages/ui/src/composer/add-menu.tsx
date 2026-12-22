/**
 * The composer's "+": only what to add to the message (how the agent works is in the model's chip,
 * `model/model-chip.tsx`). Add Context… is the host's own picker (files, symbols, problems)
 * where the host has one, else an `@` at the caret with its list; Attach Files or Photos… where
 * the host attaches from disk; Use a Command writes `/` at the start and opens the commands.
 */
import { memo, useState } from 'react'

import { useCan } from '../abilities.tsx'
import { Menu } from '../controls/menu.tsx'
import { useHost } from '../host.tsx'
import { Codicon, Icon } from '../icons/icon.tsx'
import { useCoarse } from '../lib/screen.ts'
import { AddSheet } from './add-sheet.tsx'

/** The menu's rows; one that only works where the host does it names what it needs (`needs`). */
const ENTRIES = [
  { id: 'context', glyph: 'mention', label: 'Add Context…', detail: '@' },
  { id: 'attach', glyph: 'file-media', label: 'Attach Files or Photos…', needs: 'attach' },
  { id: 'command', glyph: 'terminal', label: 'Use a Command', detail: '/' },
] as const

export interface AddMenuProps {
  /** Writes `@` at the caret and opens its list. */
  readonly mention: () => void
  /** Writes `/` at the start and opens the commands. */
  readonly command: () => void
}

export const AddMenu = memo(function AddMenu({ mention, command }: AddMenuProps) {
  const host = useHost()
  const picks = useCan('context.pick')
  const attach = useCan('attach')
  const coarse = useCoarse()
  const [sheetOpen, setSheetOpen] = useState(false)
  const onContext = picks ? () => host.post({ type: 'context.pick' }) : mention

  if (coarse) {
    return (
      <>
        <button
          type="button"
          className="lx-foot-icon"
          aria-label="Add to the message"
          title="Add context, files or a command"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
        >
          <Icon name="plus" size={15} />
        </button>
        <AddSheet
          open={sheetOpen}
          close={() => setSheetOpen(false)}
          canAttach={attach}
          onAttach={(kind) => host.post({ type: 'attach', kind })}
          onContext={onContext}
          onCommand={command}
        />
      </>
    )
  }

  const can = (entry: (typeof ENTRIES)[number]): boolean => !('needs' in entry) || attach
  const actions: Readonly<Record<string, () => void>> = {
    context: onContext,
    attach: () => host.post({ type: 'attach' }),
    command,
  }
  return (
    <Menu
      label="Add to the message"
      side="top"
      align="start"
      entries={ENTRIES.filter(can).map((entry) => ({
        id: entry.id,
        label: entry.label,
        detail: 'detail' in entry ? entry.detail : undefined,
        lead: <Codicon name={entry.glyph} size={14} />,
      }))}
      pick={(entry) => actions[entry.id]?.()}
      trigger={(trigger) => (
        <button
          type="button"
          className="lx-foot-icon"
          aria-label="Add to the message"
          title="Add context, files or a command"
          {...trigger}
        >
          <Icon name="plus" size={15} />
        </button>
      )}
    />
  )
})
