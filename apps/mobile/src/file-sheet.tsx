/**
 * A file opened from the drawer's Files tab, in Localix Remote's sheet from the bottom
 * (`MobileDrawer`), over the drawer: its text read through localixd (`files/read`), a
 * Markdown file drawn as the chat draws a reply with its code a tap away, any other file as code
 * coloured by flowdown with its line numbers; a file with no text to show (binary, too large)
 * says so. A swipe down, a tap above the sheet, its close button or the system's Back closes it.
 */
import type { Request } from '@localix-code/runtime'
import { CodeView, fileCode, Markdown } from '@localix-code/ui'
import { Code, Eye } from 'lucide-react'
import { useEffect, useState } from 'react'

import { ICON_BUTTON } from './kit/shared/lib/kit.ts'
import { cn } from './kit/shared/lib/utils.ts'
import { MobileDrawer } from './kit/shared/ui/mobile-drawer.tsx'

export interface FileSheetProps {
  readonly root: string
  readonly request: Request
  /** The file shown, by its absolute path; null while none is. */
  readonly file: string | null
  readonly close: () => void
}

type Shown = { readonly text: string } | { readonly note: string } | null

/** What `files/read` gave to show: the text, or why there is none. */
export function shownOf(answer: unknown): Exclude<Shown, null> {
  const read = (typeof answer === 'object' && answer !== null ? answer : {}) as Record<
    string,
    unknown
  >
  if (typeof read['text'] === 'string') return { text: read['text'] }
  if (read['tooLarge'] === true) return { note: 'This file is too large to show here.' }
  if (read['binary'] === true) return { note: 'This file has no text to show.' }
  return { note: 'This file could not be read.' }
}

/** The path inside `root`, as localixd's calls take it, or null for a path outside it. */
export function insideRoot(root: string, path: string): string | null {
  const base = root.endsWith('/') ? root : `${root}/`
  return path.startsWith(base) ? path.slice(base.length) : null
}

function useFileText(root: string, path: string | null, request: FileSheetProps['request']) {
  const [shown, setShown] = useState<Shown>(null)
  useEffect(() => {
    setShown(null)
    const inside = path === null ? null : insideRoot(root, path)
    if (inside === null) return undefined
    let live = true
    void request('_ai.localix/files/read', { root, path: inside })
      .then(shownOf)
      .catch(() => ({ note: 'This file could not be read.' }))
      .then((next) => {
        if (live) setShown(next)
      })
    return () => {
      live = false
    }
  }, [root, path, request])
  return shown
}

/** A file Markdown can draw: it opens drawn, with its code a tap away. */
function isMarkdown(path: string): boolean {
  return /\.(md|markdown|mdx)$/i.test(path)
}

type View = 'preview' | 'code'

const VIEWS: readonly { readonly view: View; readonly label: string; readonly icon: typeof Eye }[] =
  [
    { view: 'preview', label: 'Preview', icon: Eye },
    { view: 'code', label: 'Code', icon: Code },
  ]

/** Preview and Code side by side in the sheet's bar, the one shown pressed; 44px for a finger. */
function ViewToggle({ view, pick }: { readonly view: View; readonly pick: (view: View) => void }) {
  return (
    <div className="flex shrink-0 items-center">
      {VIEWS.map(({ view: each, label, icon: Icon }) => (
        <button
          key={each}
          type="button"
          aria-label={label}
          aria-pressed={each === view}
          onClick={() => pick(each)}
          className={cn(ICON_BUTTON.look, 'size-11')}
        >
          <Icon className="size-[18px]" />
        </button>
      ))}
    </div>
  )
}

function FileView({
  path,
  shown,
  view,
}: {
  readonly path: string
  readonly shown: Shown
  readonly view: View
}) {
  if (shown === null) return <p className="px-4 py-3 text-sm text-text-faint">Loading…</p>
  if ('note' in shown) return <p className="px-4 py-3 text-sm text-text-faint">{shown.note}</p>
  if (view === 'preview') {
    return (
      <div className="phone-file-preview px-4 py-3">
        <Markdown text={shown.text} />
      </div>
    )
  }
  return (
    <div className="phone-file-code">
      <CodeView code={fileCode(path, shown.text)} id={`file:${path}`} whole />
    </div>
  )
}

export function FileSheet({ root, request, file, close }: FileSheetProps) {
  const shown = useFileText(root, file, request)
  const name = file?.split('/').pop() ?? ''
  const [view, setView] = useState<View>('preview')
  useEffect(() => setView('preview'), [file])
  const markdown = file !== null && isMarkdown(file)
  const shownView: View = markdown ? view : 'code'
  return (
    <MobileDrawer
      open={file !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title={name}
      headerContent={
        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-base font-medium">{name}</span>
          {markdown ? <ViewToggle view={view} pick={setView} /> : null}
        </div>
      }
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-auto">
          {file === null ? null : <FileView path={file} shown={shown} view={shownView} />}
        </div>
      </div>
    </MobileDrawer>
  )
}
