/**
 * The new chat's folder in the composer's toolbar, shown only when the workspace has several: its
 * name (its folder glyph alone in a narrow side bar), and a press opens the editor's own picker
 * of folders (`pick`), whose answer chooses.
 */
import { Icon } from '../icons/icon.tsx'
import { usePick } from './use-pick.ts'

/** The new chat's folder, shown only when the workspace has several to choose from. */
export interface FolderSlot {
  readonly name: string
  readonly choose: (path: string) => void
}

export function FolderButton({ name, choose }: FolderSlot) {
  const pick = usePick()
  return (
    <button
      type="button"
      className="lx-foot-chip lx-folder-chip"
      aria-label={`Folder: ${name}`}
      aria-haspopup="listbox"
      title={`Folder: ${name}`}
      onClick={() =>
        pick({
          what: 'folder',
          session: null,
          option: null,
          answer: (value) => (value === null ? undefined : choose(value)),
        })
      }
    >
      <Icon name="folder" size={14} className="lx-folder-glyph" />
      <span className="lx-foot-chip-text">{name}</span>
      <Icon name="chevron-down" size={12} className="lx-chooser-chevron" />
    </button>
  )
}
