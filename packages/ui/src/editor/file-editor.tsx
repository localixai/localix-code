/**
 * A file open in the workspace to read and edit: its draft (`drafts.ts`) in the code editor, the
 * whole height its own, and over it only the one question the disk asks: it changed under typed
 * text (Reload, Keep Mine), the file went (Save), a save failed (Try Again). ⌘S saves, the tab's
 * dot says what is not saved, and where there are no keys the file's actions say Save
 * (`file-actions.tsx`). A Markdown file or an HTML page opens drawn, its text a turn away (⇧⌘V, or the turn
 * button); so does a picture written as text (an svg, drawn as an image), whose text Open as Text
 * asks for (`file-view.ts`). The file is read again each time the project tells a change.
 */
import type { Notice, NoticeAction } from '@localix-code/view/draft'
import { useEffect, useSyncExternalStore } from 'react'

import { Button } from '../controls/button.tsx'
import { SkeletonRows } from '../controls/skeleton.tsx'
import type { FilesPort } from '../files/files-port.ts'
import { FileFallback } from '../files/file-fallback.tsx'
import { FileText } from '../files/file-text.tsx'
import { hasTextWay } from '../files/media.ts'
import { MediaView } from '../files/media-view.tsx'
import { useKeptScroll } from '../lib/kept-scroll.ts'
import { keyIn } from '../lib/project-key.ts'
import { onMac, pressedIs } from '../workspace/keys.ts'
import { CodeEditor } from './code-editor.tsx'
import { textShown, useGoTo, useTextAsked } from './go-to.ts'
import type { DraftEntry, Drafts } from './drafts.ts'
import { draftOf, draftsOf } from './drafts.ts'
import { isDrawn, showAs, turn, TURN_KEYS, useFileView } from './file-view.ts'
import { MachineWait } from '../home/machine-wait.tsx'

const ACTION_WORDS: Readonly<Record<NoticeAction, string>> = {
  reload: 'Reload',
  keep: 'Keep Mine',
  save: 'Save',
  retry: 'Try Again',
}

/** The draft of `path` as it changes; undefined until it is first asked for. */
function useFileDraft(files: FilesPort, path: string): DraftEntry | undefined {
  const drafts = draftsOf(files)
  return useSyncExternalStore(drafts.subscribe, () => drafts.get(path))
}

/** The one question the disk asks of the draft, with its answers. */
function NoticeRow(props: {
  readonly notice: Notice
  readonly answer: (action: NoticeAction) => void
}) {
  const { notice } = props
  return (
    <div role="status" className="lx-file-notice">
      <span className="min-w-0 flex-1 truncate">{notice.words}</span>
      {notice.actions.map((action) => (
        <Button key={action} look="quiet" small onClick={() => props.answer(action)}>
          {ACTION_WORDS[action]}
        </Button>
      ))}
    </div>
  )
}

/** A file drawn, standing where it was read. */
function DrawnFile(props: { readonly id: string; readonly path: string; readonly text: string }) {
  const place = useKeptScroll(`drawn:${props.id}`)
  return (
    <div {...place} className="absolute inset-0 overflow-auto">
      <FileText path={props.path} shown={{ text: props.text }} view="preview" />
    </div>
  )
}

/** The file itself: being read, why there is no text, the Markdown drawn, or the editor. */
function FileBody(props: {
  readonly id: string
  readonly entry: DraftEntry | undefined
  readonly path: string
  readonly preview: boolean
  readonly drafts: Drafts
  readonly files: FilesPort
  readonly changed: unknown
}) {
  const { id, entry, path, drafts } = props
  if (props.preview && hasTextWay(path)) {
    return <MediaView files={props.files} path={path} changed={props.changed} />
  }
  if (entry === undefined || 'loading' in entry) {
    return (
      <MachineWait>
        <div className="lx-file-wait">
          <SkeletonRows count={8} />
        </div>
      </MachineWait>
    )
  }
  if ('note' in entry) {
    return <FileFallback files={props.files} path={path} note={entry.note} />
  }
  if (props.preview) return <DrawnFile id={id} path={path} text={entry.draft.text} />
  return (
    <CodeEditor
      key={id}
      id={id}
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
  const id = keyIn(files, path)
  const entry = useFileDraft(files, path)
  const view = useFileView(id)
  const asked = useGoTo(id)
  const text = useTextAsked(id)
  // Lines asked of a drawn file are shown in its text, where they can be selected; Open as Text
  // asks for the text alone.
  useEffect(() => {
    if (asked !== null || text) showAs(id, 'code')
    if (text) textShown(id)
  }, [asked, text, id])
  useEffect(() => void drafts.open(path), [drafts, path, changed])
  const drawn = isDrawn(path)
  const draft = draftOf(entry)
  return (
    <div
      className="absolute inset-0 flex flex-col"
      onKeyDownCapture={(event) => {
        // ⇧⌘V turns a drawn file (Markdown, a page, an svg) between drawn and its text.
        if (!drawn || !pressedIs(TURN_KEYS, event, onMac())) return
        event.preventDefault()
        turn(id)
      }}
    >
      {draft?.notice ? (
        <NoticeRow notice={draft.notice} answer={(action) => void drafts.answer(path, action)} />
      ) : null}
      <div className="relative min-h-0 flex-1">
        <FileBody
          id={id}
          entry={entry}
          path={path}
          preview={drawn && view === 'preview'}
          drafts={drafts}
          files={files}
          changed={changed}
        />
      </div>
    </div>
  )
}
