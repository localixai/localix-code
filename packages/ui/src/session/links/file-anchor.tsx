/**
 * A file or folder named in the transcript, drawn as the editor's chat draws one: its icon from
 * the file icon theme, its name and the lines (`:12`, `:3-9`), the path from the session's folder
 * on hover. A click opens it at the lines (a folder shows in the explorer); with Cmd or Ctrl it
 * opens beside the editor. A right click opens the editor's own menu for files (Open, Open to the
 * Side, Reveal, Copy Path, Add to Chat), which the host contributes; the element says which file.
 * A link with words of its own runs with its sentence and breaks between them, which a button's
 * box cannot, so it is a line of text with a link's role, opened by Return as by a click.
 */
import type { Lines } from '@localix-code/contracts'
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'
import { memo } from 'react'

import { FileIcon } from '../../controls/file-icon.tsx'
import { useHost } from '../../host.tsx'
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

const onReturn = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key !== 'Enter') return
  event.preventDefault()
  event.currentTarget.click()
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
  const shared = {
    className: 'lx-file-link',
    'data-code': code ? '' : undefined,
    'data-vscode-context': fileContext(target.path, target.lines, target.folder),
    title: `${relativeTo(target.path, cwd)}${suffix}`,
    onClick,
  }
  if (label !== undefined) {
    return (
      <span {...shared} data-label="" role="link" tabIndex={0} onKeyDown={onReturn}>
        {label}
      </span>
    )
  }
  return (
    <button {...shared} type="button">
      <FileIcon path={target.path} folder={target.folder} size={13} />
      <span className="lx-file-link-name">{basename(target.path)}</span>
      {suffix ? <span className="lx-file-link-lines">{suffix}</span> : null}
    </button>
  )
})
