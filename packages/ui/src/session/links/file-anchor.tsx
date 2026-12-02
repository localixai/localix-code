/**
 * A file or folder named in the transcript, drawn as the editor's chat draws one: its icon from
 * the file icon theme, its name and the lines (`:12`, `:3-9`), the path from the session's folder
 * on hover. A click opens it at the lines (a folder shows in the explorer); with Cmd or Ctrl it
 * opens beside the editor. A right click opens the editor's own menu for files (Open, Open to the
 * Side, Reveal, Copy Path, Add to Chat), which the host contributes; the element says which file.
 */
import type { Lines } from '@localix-code/contracts'
import type { MouseEvent, ReactNode } from 'react'
import { memo } from 'react'

import { FileIcon } from '../../controls/file-icon.tsx'
import { useHost } from '../../host.tsx'
import { Icon } from '../../icons/icon.tsx'
import { lineSuffix } from '../../lib/linkify.ts'
import { basename, relativeTo } from '../../lib/paths.ts'
import { fileContext } from '../../lib/vscode-context.ts'
import { useMaybeSessionScope } from '../session-context.tsx'

interface Target {
  readonly path: string
  readonly lines: Lines | null
  readonly folder: boolean
}

export interface FileAnchorProps {
  readonly target: Target
  /** What the link says instead of the name: a Markdown link's own words. */
  readonly label?: ReactNode
  /** Monospaced, for a path that was written as code. */
  readonly code?: boolean
}

export const FileAnchor = memo(function FileAnchor({ target, label, code }: FileAnchorProps) {
  const host = useHost()
  const cwd = useMaybeSessionScope()?.cwd ?? null
  const suffix = lineSuffix(target.lines)
  const onClick = (event: MouseEvent) => {
    event.preventDefault()
    if (target.folder) host.post({ type: 'file.reveal', path: target.path })
    else {
      const side = event.metaKey || event.ctrlKey
      host.post({ type: 'file.open', path: target.path, lines: target.lines, side })
    }
  }
  return (
    <button
      type="button"
      className="lx-file-link"
      data-code={code ? '' : undefined}
      data-label={label === undefined ? undefined : ''}
      data-vscode-context={fileContext(target.path, target.lines, target.folder)}
      title={`${relativeTo(target.path, cwd)}${suffix}`}
      onClick={onClick}
    >
      {label === undefined ? (
        <>
          <FileIcon
            path={target.path}
            folder={target.folder}
            size={13}
            fallback={<Icon name={target.folder ? 'folder' : 'file'} size={12} />}
          />
          <span className="lx-file-link-name">{basename(target.path)}</span>
          {suffix ? <span className="lx-file-link-lines">{suffix}</span> : null}
        </>
      ) : (
        label
      )}
    </button>
  )
})
