/**
 * What a person does to the project's files in its tree: an entry's menu (`entry-menu.ts`) from its
 * "…" button, a right click or a long press; a new file or folder named, or an entry named anew, in
 * a field in its row (Return or leaving the field keeps the name, Escape lets it go); F2 renames
 * and ⌘⌫ moves to the trash. A refusal is said in one line over the tree until the next act.
 */
import type { KeyboardEvent } from 'react'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { IconButton } from '../controls/button.tsx'
import { Menu } from '../controls/menu.tsx'
import { useDrawerActs } from '../drawer/drawer-acts.ts'
import { cn } from '../kit/cn.ts'
import { ICON_BUTTON } from '../kit/classes.ts'
import { Icon } from '../icons/icon.tsx'
import { FileIcon } from '../controls/file-icon.tsx'
import { askText } from '../editor/go-to.ts'
import { showToast } from '../toast/store.ts'
import type { EntryAct, HostAct } from './entry-menu.ts'
import { entryMenu, MENU_WORDS } from './entry-menu.ts'
import type { FilesPort } from './files-port.ts'
import type { EditRow, TreeEdit } from './tree-rows.ts'

/** What a host gives a tree it lets the person change. */
export interface TreeManage {
  readonly files: FilesPort
  readonly copy: (text: string) => void
  /** An entry was renamed: its documents and drafts follow it. */
  readonly renamed: (from: string, to: string) => void
  /** What only some hosts do with an entry; each is offered only where given. */
  readonly ways?: TreeWays
}

/** The host's own ways with an entry, each given its absolute path (except `download`: project path). */
export interface TreeWays {
  readonly openProject?: (path: string) => void
  readonly newTerminal?: (path: string) => void
  readonly reveal?: (path: string) => void
  readonly openOutside?: (path: string) => void
  /** Downloads a remote file to this device; given the entry's path in the project. */
  readonly download?: (path: string) => void
  /** Types the path at the terminal in sight; null while none is (its item is greyed). */
  readonly give?: ((path: string) => void) | null
}

const WAYS: { readonly [A in HostAct]: keyof TreeWays } = {
  'open-project': 'openProject',
  'new-terminal': 'newTerminal',
  reveal: 'reveal',
  'open-outside': 'openOutside',
  download: 'download',
  give: 'give',
}

/** The acts the host gives. */
const hostActs = (ways: TreeWays | undefined): ReadonlySet<HostAct> =>
  new Set((Object.keys(WAYS) as HostAct[]).filter((act) => ways !== undefined && WAYS[act] in ways))

const parentOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
const join = (dir: string, name: string): string => (dir === '' ? name : `${dir}/${name}`)

/** The host's acts, each with the entry's absolute path; one the host does not give does nothing. */
function hostWays(
  ways: TreeWays | undefined,
  whole: (path: string) => string,
): { readonly [A in HostAct]: (path: string) => void } {
  const run = (act: HostAct) => (path: string) => ways?.[WAYS[act]]?.(whole(path))
  return {
    'open-project': run('open-project'),
    'new-terminal': run('new-terminal'),
    reveal: run('reveal'),
    'open-outside': run('open-outside'),
    download: (path) => ways?.download?.(path),
    give: run('give'),
  }
}

export interface TreeHands {
  /** The acts the host gives, and whether a path can be typed into a terminal now. */
  readonly ways: ReadonlySet<HostAct>
  readonly canGive: boolean
  readonly edit: TreeEdit | null
  readonly act: (act: EntryAct, path: string, folder: boolean) => void
  /** The field's name kept (`keep`) or let go. */
  readonly wrote: (name: string | null) => void
  /** The keys of an entry's row: F2 and ⌘⌫. */
  readonly keys: (event: KeyboardEvent, path: string, folder: boolean) => void
}

export function useTreeHands(
  manage: TreeManage | undefined,
  tree: {
    readonly open: (dir: string) => void
    readonly reread: (dir: string) => void
    readonly pick: (path: string) => void
  },
): TreeHands | null {
  const [edit, setEditState] = useState<TreeEdit | null>(null)
  // The field open now, read by its Return and by the blur its closing then makes: one is kept.
  const open = useRef<TreeEdit | null>(null)
  const setEdit = (next: TreeEdit | null) => {
    open.current = next
    setEditState(next)
  }
  if (manage === undefined) return null
  const { files } = manage
  const whole = (path: string) => join(files.root.replace(/\/$/, ''), path)
  // What did not happen is said as the page's toast, never a line in the tree.
  const after = (dir: string, why: string | null, then?: () => void) => {
    if (why !== null) return showToast(why, 'error')
    tree.reread(dir)
    then?.()
  }
  const acts: Readonly<Record<EntryAct, (path: string, folder: boolean) => void>> = {
    'new-file': (path) => (tree.open(path), setEdit({ dir: path, folder: false })),
    'new-folder': (path) => (tree.open(path), setEdit({ dir: path, folder: true })),
    open: (path) => tree.pick(path),
    'open-text': (path) => (askText(path), tree.pick(path)),
    rename: (path, folder) => setEdit({ dir: parentOf(path), folder, from: path }),
    trash: (path) => void files.remove(path).then((why) => after(parentOf(path), why)),
    'copy-path': (path) => manage.copy(whole(path)),
    'copy-relative': (path) => manage.copy(path),
    ...hostWays(manage.ways, whole),
  }
  return {
    ways: hostActs(manage.ways),
    canGive: manage.ways?.give !== null,
    edit,
    act: (act, path, folder) => acts[act](path, folder),
    wrote: (name) => {
      const was = open.current
      setEdit(null)
      const kept = name?.trim() ?? ''
      if (was === null || kept === '' || (was.from !== undefined && kept === nameOf(was.from)))
        return
      const path = join(was.dir, kept)
      if (was.from === undefined) {
        void files
          .create(path, was.folder ? 'folder' : 'file')
          .then((why) => after(was.dir, why, was.folder ? undefined : () => tree.pick(path)))
        return
      }
      const from = was.from
      void files
        .rename(from, path)
        .then((why) => after(was.dir, why, () => manage.renamed(from, path)))
    },
    keys: (event, path, folder) => {
      if (event.key === 'F2') acts.rename(path, folder)
      else if (event.key === 'Backspace' && (event.metaKey || event.ctrlKey))
        acts.trash(path, folder)
      else return
      event.preventDefault()
    },
  }
}

/** An entry's "…": the menu of what it can do. */
export function EntryMenu(props: {
  readonly path: string
  readonly folder: boolean
  readonly hands: TreeHands
  readonly className?: string
}) {
  const { path, folder, hands } = props
  const entries = entryMenu(path, folder, hands.ways).flatMap((group) =>
    group.map((act, index) => ({
      id: act,
      label: MENU_WORDS[act],
      divided: index === 0,
      danger: act === 'trash',
      disabled: act === 'give' && !hands.canGive,
    })),
  )
  return (
    <Menu
      label={`Actions for ${nameOf(path) || 'the project'}`}
      entries={entries}
      pick={(entry) => hands.act(entry.id as EntryAct, path, folder)}
      align="end"
      fixed
      trigger={(trigger) => (
        <button
          type="button"
          data-entry-menu
          aria-label={`Actions for ${nameOf(path) || 'the project'}`}
          {...trigger}
          onClick={(event) => {
            event.stopPropagation()
            trigger.onClick()
          }}
          className={cn(ICON_BUTTON.look, 'size-6 [&_.lx-icon]:size-3.5', props.className)}
        >
          <Icon name="dots" />
        </button>
      )}
    />
  )
}

/** The field a new entry or a new name is written in, in the entry's own row. */
export function TreeEditRow(props: { readonly row: EditRow; readonly hands: TreeHands }) {
  const { row, hands } = props
  const { edit } = row
  const from = edit.from === undefined ? '' : nameOf(edit.from)
  const label =
    edit.from !== undefined
      ? `New name of ${from}`
      : edit.folder
        ? 'Name of the new folder'
        : 'Name of the new file'
  return (
    <div
      className="mx-1 flex h-(--tree-row) items-center gap-1.5 pr-1"
      style={{ paddingLeft: row.depth * 12 + 8 + (edit.folder ? 0 : 18) }}
    >
      <FileIcon path={edit.from ?? 'new'} folder={edit.folder} open={false} size={16} />
      <input
        // A field the person asked for takes the keys at once.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        aria-label={label}
        defaultValue={from}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        className="lx-input h-6 min-w-0 flex-1 px-1.5 text-xs pointer-coarse:h-8 pointer-coarse:text-base"
        onFocus={(event) => {
          // What stands before the last dot is the name; its ending stays as it was.
          const dot = from.lastIndexOf('.')
          event.currentTarget.setSelectionRange(0, dot > 0 ? dot : from.length)
        }}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter') hands.wrote(event.currentTarget.value)
          else if (event.key === 'Escape') hands.wrote(null)
        }}
        onBlur={(event) => hands.wrote(event.currentTarget.value)}
        onClick={(event) => event.stopPropagation()}
      />
    </div>
  )
}

/** The tree's own two acts, for the project's folder: a new file and a new folder in it. In the
 *  phone's drawer they are a ⋯ at the end of its top line, which already names the project. */
export function TreeTools(props: {
  readonly hands: TreeHands
  readonly project?: string | undefined
}) {
  const { hands } = props
  const acts = useDrawerActs('files')
  if (props.project) {
    const menu = (
      <Menu
        label="Folder Actions"
        side="bottom"
        align="end"
        fixed
        entries={[
          { id: 'new-file', label: 'New File' },
          { id: 'new-folder', label: 'New Folder' },
        ]}
        pick={(entry) => hands.act(entry.id === 'new-file' ? 'new-file' : 'new-folder', '', true)}
        trigger={(trigger) => (
          <button type="button" className="lx-icon-button" {...trigger} aria-label="Folder Actions">
            <Icon name="dots" />
          </button>
        )}
      />
    )
    if (acts !== undefined) return acts ? createPortal(menu, acts) : null
    return (
      <div className="lx-files-band">
        <strong>{props.project}</strong>
        {menu}
      </div>
    )
  }
  return (
    <div className="flex items-center justify-end gap-0.5 px-1">
      <IconButton
        icon="file-plus"
        label="New File"
        onClick={() => hands.act('new-file', '', true)}
      />
      <IconButton
        icon="folder-plus"
        label="New Folder"
        onClick={() => hands.act('new-folder', '', true)}
      />
    </div>
  )
}
