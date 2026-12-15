/**
 * A project's changed files, one row each: the file's icon and name, its folder dimmed, the lines
 * it adds and takes away, and its state's letter (`git-states.ts`). A press picks the file by its
 * path in the project, to see its diff. Outside a repository, or with no change, one quiet line.
 */
import { FileIcon } from '../controls/file-icon.tsx'
import { ROW, TYPE } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'
import { ChangeCount } from '../session/tools/change-parts.tsx'
import { gitStateLook, markOf } from './git-states.ts'
import type { GitFile } from './shapes.ts'

export interface ChangeRowsProps {
  readonly repository: boolean
  readonly files: readonly GitFile[]
  readonly pick: (path: string) => void
  /** The file whose diff is open, by its path in the project. */
  readonly chosen?: string | null
}

const counted = (file: GitFile) => ({
  added: (file.staged?.added ?? 0) + (file.changed?.added ?? 0),
  removed: (file.staged?.removed ?? 0) + (file.changed?.removed ?? 0),
})

const QUIET = 'px-4 py-3 text-sm text-text-faint'

export function ChangeRows({ repository, files, pick, chosen = null }: ChangeRowsProps) {
  if (!repository) return <p className={QUIET}>This project is not a Git repository</p>
  if (files.length === 0) return <p className={QUIET}>No changes</p>
  return (
    <ul aria-label="Changes" className="flex flex-col px-1 py-1">
      {files.map((file) => {
        const slash = file.path.lastIndexOf('/')
        const state = markOf(file)
        const look = gitStateLook(state)
        const { added, removed } = counted(file)
        return (
          <li key={file.path} className="contents">
            <button
              type="button"
              aria-current={chosen === file.path ? 'true' : undefined}
              onClick={() => pick(file.path)}
              className={cn(
                'flex h-(--tree-row) items-center gap-1.5 px-2 text-left text-xs text-text-soft outline-none',
                'focus-visible:shadow-[inset_0_0_0_1px_var(--control-border-focus)] pointer-coarse:text-sm',
                ROW.base,
                chosen === file.path ? ROW.chosen : ROW.hover,
              )}
            >
              <FileIcon path={file.path} size={16} />
              <span className="min-w-0 shrink truncate text-foreground">
                {file.path.slice(slash + 1)}
              </span>
              <span className="min-w-0 flex-1 truncate text-text-faint">
                {slash > 0 ? file.path.slice(0, slash) : ''}
              </span>
              <ChangeCount added={added} removed={removed} />
              <span
                className={cn(
                  'w-4 shrink-0 text-center font-mono text-3xs font-semibold',
                  TYPE.number,
                  look.tone,
                )}
              >
                {look.letter}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
