/**
 * The composer's "+": add context through the editor's own picker (files, symbols, problems,
 * terminals), attach files and images from disk, start an `@` mention, or start a `/` command.
 */
import { Menu } from '../controls/menu.tsx'
import { useHost } from '../host.tsx'
import { Codicon, Icon } from '../icons/icon.tsx'

const ENTRIES = [
  { id: 'context', glyph: 'add', label: 'Add context…', detail: 'Files, symbols, problems' },
  { id: 'attach', glyph: 'file-media', label: 'Attach files or images…' },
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
      entries={ENTRIES.map((entry) => ({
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
