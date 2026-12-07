/**
 * A file tree's row: its indent, chevron, icon, name and git mark, and the notes a folder shows.
 *
 * Taken from Localix Remote's web client (`apps/web/src/widgets/workspace-files/tree/tree-row.tsx`), so the phone has Remote's own
 * touch behaviour and look.
 */
import type { GitState } from '../../../contracts.ts'
import type { TFunction } from 'i18next'
import { memo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  EntryRow,
  NoteRow,
  TreeNote,
} from '../../../entities/workspace-files/lib/tree-rows.ts'
import { FileIcon } from '../../../entities/workspace-files/ui/file-icon.tsx'
import {
  Chevron,
  Guides,
  rowIndent,
  TREE_ROW,
} from '../../../entities/workspace-files/ui/tree-parts.tsx'
import { gitStateLook, isKnownGitState } from '../../../entities/workspace-git/lib/git-states.ts'
import { cn } from '../../../shared/lib/utils.ts'
import { TYPE } from '../../../shared/lib/kit.ts'
import { MatchedText } from '../../../shared/ui/matched-text.tsx'
import { Skeleton } from '../../../shared/ui/skeleton.tsx'

/** A name, with the letters the filter matched marked: why the row is shown. */
function Name({ name, filter }: { name: string; filter: string }) {
  return (
    <MatchedText
      text={name}
      query={filter.trim()}
      plainClassName="truncate"
      dimClassName="truncate"
      matchClassName="rounded-[2px] bg-warning/25 text-inherit"
    />
  )
}

/** The one column a row's git mark sits in, so letters and dots line up down the tree. */
const MARK_SLOT = 'ml-auto flex w-4 shrink-0 items-center justify-center'

/** A change's letter in its colour, or a dot on a closed folder that holds changes. */
function ChangeMark({ state, dot }: { state: GitState | undefined; dot: boolean }) {
  const { t } = useTranslation()
  if (state) {
    const look = gitStateLook(state)
    const name = isKnownGitState(state) ? t(`git.states.${state}`) : state
    return (
      <span
        className={cn(MARK_SLOT, 'font-mono text-3xs font-semibold', TYPE.number, look.tone)}
        title={name}
      >
        {look.letter}
        <span className="sr-only">{name}</span>
      </span>
    )
  }
  if (!dot) return null
  return (
    <span className={MARK_SLOT} title={t('files.changedInside')}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-warning/80" />
      <span className="sr-only">{t('files.changedInside')}</span>
    </span>
  )
}

/** The row's look: the focused one chosen (filled), the file of the tab on screen strong. */
function rowClass(selected: boolean, active: boolean): string {
  return cn(
    'group relative flex h-(--tree-row) cursor-default items-center gap-1.5 pr-1 text-xs outline-none select-none pointer-coarse:text-sm',
    'focus-visible:shadow-[inset_0_0_0_1px_var(--control-border-focus)]',
    TREE_ROW.base,
    selected ? cn(TREE_ROW.chosen, 'font-medium') : TREE_ROW.hover,
    active && !selected && 'text-foreground',
  )
}

/**
 * A tree item (its clicks and keys are the tree's, `use-tree-controller.ts`): 24px with a mouse, 44px for a finger (C3); the focused row is filled, the open
 * file strong, a changed file carries its git letter and a closed folder with changes a dot.
 */
export const TreeRow = memo(function TreeRow({
  row,
  selected,
  focused,
  active,
  change,
  changedInside,
  filter,
}: {
  row: EntryRow
  selected: boolean
  focused: boolean
  active: boolean
  change: GitState | undefined
  changedInside: boolean
  filter: string
}) {
  const { entry, depth, open, folder } = row
  return (
    <div
      role="treeitem"
      data-tree-row
      data-tree-path={row.path}
      aria-level={depth + 1}
      aria-posinset={row.posInSet}
      aria-setsize={row.setSize}
      aria-selected={selected}
      aria-expanded={folder ? open : undefined}
      aria-current={active ? 'page' : undefined}
      tabIndex={focused ? 0 : -1}
      className={rowClass(selected, active)}
      style={{ paddingLeft: rowIndent(depth, !folder) }}
    >
      <Guides depth={depth} />
      {folder ? <Chevron open={open} /> : null}
      <FileIcon name={entry.name} folder={folder} open={open} />
      <Name name={entry.name} filter={row.filtering ? filter : ''} />
      <ChangeMark state={change} dot={folder && changedInside && !open} />
    </div>
  )
})

/** What each note says; loading is the one a screen reader is told and that shows a bar. */
const NOTES: {
  readonly [N in TreeNote]: { readonly label: (t: TFunction) => string; readonly busy: boolean }
} = {
  empty: { label: (t) => t('files.emptyFolder'), busy: false },
  loading: { label: (t) => t('files.loading'), busy: true },
  failed: { label: (t) => t('files.unreadable'), busy: false },
  truncated: { label: (t) => t('files.truncated'), busy: false },
}

/** A note inside a folder: empty, loading, unreadable, cut short. */
export function TreeNoteRow({ row, action }: { row: NoteRow; action?: ReactNode }) {
  const { t } = useTranslation()
  const view = NOTES[row.note]
  const label = view.label(t)
  return (
    <div
      data-tree-row
      aria-hidden={view.busy ? undefined : true}
      className="relative mx-1 flex h-(--tree-row) items-center gap-2 pr-2 text-2xs text-text-faint italic pointer-coarse:text-xs"
      style={{ paddingLeft: rowIndent(row.depth, true) }}
    >
      <Guides depth={row.depth} />
      {view.busy ? (
        <>
          <Skeleton className="h-2 w-20" />
          <span className="sr-only">{label}</span>
        </>
      ) : (
        label
      )}
      {action}
    </div>
  )
}
