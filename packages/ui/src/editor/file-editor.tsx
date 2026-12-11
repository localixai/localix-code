/**
 * A file open in the workspace to read and edit: its draft (`drafts.ts`) in the code editor, a
 * bar over it with the language and Save (⌘S does the same; a phone has no ⌘), and under the bar
 * the one question the disk asks: it changed under typed text (Reload, Keep Mine), the file went
 * (Save), a save failed (Try Again). A Markdown file opens drawn, its text a press away. The file
 * is read again each time the project tells a change (`changed`).
 */
import type { Draft, Notice, NoticeAction } from '@localix-code/view/draft'
import { dirty } from '@localix-code/view/draft'
import { languageName, languageOf } from '@localix-code/view/language'
import { useEffect, useState, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import type { FilesPort } from '../files/files-port.ts'
import type { FileView } from '../files/file-text.tsx'
import { FileText, FileViewToggle, isMarkdown } from '../files/file-text.tsx'
import { onMac, pressedIs } from '../workspace/keys.ts'
import { CodeEditor } from './code-editor.tsx'
import { useGoTo } from './go-to.ts'
import type { DraftEntry, Drafts } from './drafts.ts'
import { draftOf, draftsOf } from './drafts.ts'

const ACTION_WORDS: Readonly<Record<NoticeAction, string>> = {
  reload: 'Reload',
  keep: 'Keep Mine',
  save: 'Save',
  retry: 'Try Again',
}

/** The draft of `path` as it changes; undefined until it is first asked for. */
function useFileDraft(files: FilesPort, path: string): DraftEntry | undefined {
  const drafts = draftsOf(files)
  const all = useSyncExternalStore(drafts.subscribe, drafts.all)
  return all.get(path)
}

/** The bar over the file: its language, Preview and Code for Markdown, and Save. */
function FileBar(props: {
  readonly draft: Draft | null
  readonly name: string
  readonly view: FileView | null
  readonly pick: (view: FileView) => void
  readonly save: () => void
}) {
  const { draft, view } = props
  const typed = draft !== null && dirty(draft)
  const sending = draft !== null && draft.sending !== null
  return (
    <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border pr-1.5 pl-3">
      <span className="min-w-0 flex-1 truncate text-2xs text-text-faint">
        {draft === null ? null : languageName(languageOf(props.name, draft.text))}
      </span>
      {view === null ? null : <FileViewToggle view={view} pick={props.pick} />}
      <Button look="quiet" small hint="⌘S" disabled={!typed || sending} onClick={props.save}>
        {sending ? 'Saving…' : 'Save'}
      </Button>
    </div>
  )
}

/** The one question the disk asks of the draft, with its answers. */
function NoticeRow(props: {
  readonly notice: Notice
  readonly answer: (action: NoticeAction) => void
}) {
  const { notice } = props
  return (
    <div
      role="status"
      className="flex h-9 shrink-0 items-center gap-1 border-b border-border bg-surface-raised pr-1.5 pl-3 text-xs text-text-soft"
    >
      <span className="min-w-0 flex-1 truncate">{notice.words}</span>
      {notice.actions.map((action) => (
        <Button key={action} look="quiet" small onClick={() => props.answer(action)}>
          {ACTION_WORDS[action]}
        </Button>
      ))}
    </div>
  )
}

/** The file itself: being read, why there is no text, the Markdown drawn, or the editor. */
function FileBody(props: {
  readonly entry: DraftEntry | undefined
  readonly path: string
  readonly preview: boolean
  readonly drafts: Drafts
}) {
  const { entry, path, drafts } = props
  if (entry === undefined || 'loading' in entry) {
    return (
      <div className="px-3 py-3">
        <SkeletonRows count={8} />
      </div>
    )
  }
  if ('note' in entry) return <p className="px-4 py-3 text-sm text-text-faint">{entry.note}</p>
  if (props.preview) {
    return (
      <div className="absolute inset-0 overflow-auto">
        <FileText path={path} shown={{ text: entry.draft.text }} view="preview" />
      </div>
    )
  }
  return (
    <CodeEditor
      key={path}
      path={path}
      text={entry.draft.text}
      type={(text) => drafts.type(path, text)}
      save={() => void drafts.save(path)}
      className="absolute inset-0"
    />
  )
}

export function FileEditor(props: {
  readonly files: FilesPort
  readonly path: string
  readonly changed: unknown
}) {
  const { files, path, changed } = props
  const drafts = draftsOf(files)
  const entry = useFileDraft(files, path)
  const [view, setView] = useState<FileView>('preview')
  const asked = useGoTo(path)
  useEffect(() => setView('preview'), [path])
  // Lines asked of a Markdown file are shown in its text, where they can be selected.
  useEffect(() => {
    if (asked !== null) setView('code')
  }, [asked])
  useEffect(() => void drafts.open(path), [drafts, path, changed])
  const markdown = isMarkdown(path)
  const draft = draftOf(entry)
  return (
    <div
      className="absolute inset-0 flex flex-col"
      onKeyDownCapture={(event) => {
        // ⇧⌘V turns a Markdown file between drawn and its text, as on the desktop.
        if (!markdown || !pressedIs('cmd+shift+v', event, onMac())) return
        event.preventDefault()
        setView(view === 'preview' ? 'code' : 'preview')
      }}
    >
      <FileBar
        draft={draft}
        name={path.split('/').at(-1) ?? path}
        view={markdown && draft !== null ? view : null}
        pick={setView}
        save={() => void drafts.save(path)}
      />
      {draft?.notice ? (
        <NoticeRow notice={draft.notice} answer={(action) => void drafts.answer(path, action)} />
      ) : null}
      <div className="relative min-h-0 flex-1">
        <FileBody
          entry={entry}
          path={path}
          preview={markdown && view === 'preview'}
          drafts={drafts}
        />
      </div>
    </div>
  )
}
