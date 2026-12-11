/**
 * A file of the project shown to read: its text as code coloured by flowdown with its line
 * numbers, or a Markdown file drawn as the chat draws a reply with its code a press away; a file
 * with no text to show says why in one quiet line. The host reads the text (`Shown`) and places
 * the view: in the phone's sheet, in a tab of the web's workspace. `FileViewToggle` is the pair of
 * buttons a Markdown file's bar carries.
 */
import { reads } from '@localix-code/view/language'

import { fileCode } from '../lib/code-text.ts'
import { CodeView } from '../session/tools/code-view.tsx'
import { Markdown } from '../session/items/markdown.tsx'
import { Icon } from '../icons/icon.tsx'
import { ICON_BUTTON } from '../kit/classes.ts'
import { cn } from '../kit/cn.ts'

/** A file to show: its text, or one line on why there is none; null while it is read. */
export type FileShown = { readonly text: string } | { readonly note: string } | null

export type FileView = 'preview' | 'code'

/** A file Markdown can draw: it opens drawn, with its code a press away (the desktop's rule,
 * `@localix-code/view/language` `reads`). */
export const isMarkdown = reads

const VIEWS = [
  { view: 'preview', label: 'Preview', icon: 'eye' },
  { view: 'code', label: 'Code', icon: 'code' },
] as const

/** Preview and Code side by side, the one shown pressed; 44px under a finger. */
export function FileViewToggle(props: {
  readonly view: FileView
  readonly pick: (view: FileView) => void
}) {
  const { view, pick } = props
  return (
    <div className="flex shrink-0 items-center">
      {VIEWS.map((each) => (
        <button
          key={each.view}
          type="button"
          aria-label={each.label}
          aria-pressed={each.view === view}
          onClick={() => pick(each.view)}
          className={cn(ICON_BUTTON.look, ICON_BUTTON.size)}
        >
          <Icon name={each.icon} size={16} />
        </button>
      ))}
    </div>
  )
}

export interface FileTextProps {
  readonly path: string
  readonly shown: FileShown
  /** Preview draws a Markdown file; any other file is always code. */
  readonly view?: FileView
}

export function FileText({ path, shown, view = 'preview' }: FileTextProps) {
  if (shown === null) return <p className="px-4 py-3 text-sm text-text-faint">Loading…</p>
  if ('note' in shown) return <p className="px-4 py-3 text-sm text-text-faint">{shown.note}</p>
  if (view === 'preview' && isMarkdown(path)) {
    return (
      <div className="lx-file-preview mx-auto max-w-[720px] px-4 py-3">
        <Markdown text={shown.text} />
      </div>
    )
  }
  return (
    <div className="lx-file-code">
      <CodeView code={fileCode(path, shown.text)} id={`file:${path}`} whole />
    </div>
  )
}
