/**
 * The composer's "+": add context through the host's own picker (files, symbols, problems,
 * terminals) and attach files and images from disk, where the host does those, start an `@`
 * mention, or start a `/` command.
 */
import { Menu } from '../controls/menu.tsx'
import { useCan } from '../abilities.tsx'
import { useHost } from '../host.tsx'
import { Codicon, Icon } from '../icons/icon.tsx'

/** The menu's rows; one that posts an intent the host may not answer names it (`needs`). */
const ENTRIES = [
  {
    id: 'context',
    glyph: 'add',
    label: 'Add context…',
    detail: 'Files, symbols, problems',
    needs: 'context.pick',
  },
  { id: 'attach', glyph: 'file-media', label: 'Attach files or images…', needs: 'attach' },
  { id: 'mention', glyph: 'mention', label: 'Mention', detail: '@' },
  { id: 'command', glyph: 'terminal', label: 'Run a command', detail: '/' },
] as const

export interface AddMenuProps {
  /** Writes `@` at the caret and opens its list. */
  readonly mention: () => void
  /** Writes `/` at the start and opens the commands. */
  readonly command: () => void
}

export function AddMenu({ mention, command }: AddMenuProps) {
  const host = useHost()
  const pick = useCan('context.pick')
  const attach = useCan('attach')
  const can = (entry: (typeof ENTRIES)[number]): boolean =>
    !('needs' in entry) || (entry.needs === 'attach' ? attach : pick)
  const actions: Readonly<Record<string, () => void>> = {
    context: () => host.post({ type: 'context.pick' }),
    attach: () => host.post({ type: 'attach' }),
    mention,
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
          title="Add context, files, a mention or a command"
          {...trigger}
        >
          <Icon name="plus" size={15} />
        </button>
      )}
    />
  )
}
