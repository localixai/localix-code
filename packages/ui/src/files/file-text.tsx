/**
 * A file of the project shown to read: its text as code coloured by flowdown with its line
 * numbers, or a Markdown file drawn as the chat draws a reply with its code a press away; a file
 * with no text to show says why in one quiet line. The host reads the text (`Shown`) and places
 * the view: in the phone's sheet, in a tab of the web's workspace.
 */
import { reads } from '@localix-code/view/language'
import { useMemo } from 'react'

import { SkeletonRows } from '../controls/skeleton.tsx'
import { fileCode } from '../lib/code-text.ts'
import { CodeView } from '../session/tools/code-view.tsx'
import { Markdown } from '../session/items/markdown.tsx'
import { MachineWait } from '../home/machine-wait.tsx'

/** A file to show: its text, or one line on why there is none; null while it is read. */
export type FileShown = { readonly text: string } | { readonly note: string } | null

export type FileView = 'preview' | 'code'

/** A file Markdown can draw: it opens drawn, with its code a press away
 * (`@localix-code/view/language` `reads`). */
export const isMarkdown = reads

export interface FileTextProps {
  readonly path: string
  readonly shown: FileShown
  /** Preview draws a Markdown file; any other file is always code. */
  readonly view?: FileView
}

export function FileText({ path, shown, view = 'preview' }: FileTextProps) {
  const preview = view === 'preview' && isMarkdown(path)
  const text = !preview && shown !== null && 'text' in shown ? shown.text : null
  const code = useMemo(() => (text === null ? null : fileCode(path, text)), [path, text])
  // While the file is read, its lines wait as the editor's do.
  if (shown === null)
    return (
      <MachineWait>
        <div className="px-3 py-3">
          <SkeletonRows count={8} />
        </div>
      </MachineWait>
    )
  if ('note' in shown) return <p className="px-4 py-3 text-sm text-text-faint">{shown.note}</p>
  if (preview || code === null) {
    return (
      <div className="lx-file-preview mx-auto max-w-[720px] px-4 py-3">
        <Markdown text={shown.text} />
      </div>
    )
  }
  return (
    <div className="lx-file-code">
      <CodeView code={code} id={`file:${path}`} whole />
    </div>
  )
}
