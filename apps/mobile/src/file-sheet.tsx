/**
 * A file opened from the drawer's Files tab, in the phone's sheet from the bottom (`MobileDrawer`),
 * over the drawer: its text read through localixd (`workspaceOf`) and shown by the ui's
 * `FileText`, a Markdown file drawn with its code a tap away. A swipe down, a tap above the sheet,
 * its close button or the system's Back closes it.
 */
import type { Request, Shown } from '@localix-code/runtime'
import { insideRoot, workspaceOf } from '@localix-code/runtime'
import type { FileView } from '@localix-code/ui'
import { FileText, FileViewToggle, isMarkdown } from '@localix-code/ui'
import { useEffect, useState } from 'react'

import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'

export interface FileSheetProps {
  readonly root: string
  readonly request: Request
  /** The file shown, by its absolute path; null while none is. */
  readonly file: string | null
  readonly close: () => void
}

function useFileText(root: string, path: string | null, request: FileSheetProps['request']) {
  const [shown, setShown] = useState<Shown | null>(null)
  useEffect(() => {
    setShown(null)
    const inside = path === null ? null : insideRoot(root, path)
    if (inside === null) return undefined
    let live = true
    void workspaceOf(request, root)
      .read(inside)
      .then((next) => {
        if (live) setShown(next)
      })
    return () => {
      live = false
    }
  }, [root, path, request])
  return shown
}

export function FileSheet({ root, request, file, close }: FileSheetProps) {
  const shown = useFileText(root, file, request)
  const name = file?.split('/').pop() ?? ''
  const [view, setView] = useState<FileView>('preview')
  useEffect(() => setView('preview'), [file])
  const markdown = file !== null && isMarkdown(file)
  return (
    <MobileDrawer
      open={file !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title={name}
      headerContent={
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-base font-medium">{name}</span>
          {markdown ? <FileViewToggle view={view} pick={setView} /> : null}
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-auto">
          {file === null ? null : <FileText path={file} shown={shown} view={view} />}
        </div>
      </div>
    </MobileDrawer>
  )
}
