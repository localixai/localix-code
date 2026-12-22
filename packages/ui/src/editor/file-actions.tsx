/**
 * A file's own actions, where its document is named: at the end of the centre's row of tabs for
 * the file in front, and in the head of a phone's sheet. A drawn file (Markdown, a page, an svg)
 * has the turn between drawn and its text, one icon that says what it turns to. Save is ⌘S and the tab's
 * dot says what is not saved; where there are no keys (a phone, a tablet's touch) Save shows as
 * a word while the file holds typed text, and Saving… while it goes. Nothing at rest otherwise:
 * the editor keeps the whole height for the text.
 */
import { dirty } from '@localix-code/view/draft'
import { useState, useSyncExternalStore } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { canDownloadFiles, downloadFile } from '../files/download-file.ts'
import type { FilesPort } from '../files/files-port.ts'
import { touchFirst } from '../lib/caret.ts'
import { keyIn } from '../lib/project-key.ts'
import { draftOf, draftsOf } from './drafts.ts'
import { isDrawn, turn, turnWords, useFileView } from './file-view.ts'

/** The turn between drawn and text, for a file that opens drawn; `id` its key (`keyIn`). */
function Turn({ id }: { readonly id: string }) {
  const view = useFileView(id)
  const { label, title } = turnWords(view)
  return (
    <IconButton
      icon={view === 'preview' ? 'code' : 'eye'}
      label={label}
      title={title}
      size="sm"
      onClick={() => turn(id)}
    />
  )
}

/** Save as a word, where no key saves: shown only while the file holds typed text. */
function SaveWord({ files, path }: { readonly files: FilesPort; readonly path: string }) {
  const drafts = draftsOf(files)
  const draft = draftOf(useSyncExternalStore(drafts.subscribe, drafts.all).get(path))
  if (draft === null || !dirty(draft)) return null
  const sending = draft.sending !== null
  return (
    <Button look="quiet" small disabled={sending} onClick={() => void drafts.save(path)}>
      {sending ? 'Saving…' : 'Save'}
    </Button>
  )
}

/** Downloads a remote file to this device, showing a spinner while the transfer is in progress. */
function DownloadButton(props: { readonly download: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)
  if (busy) {
    return (
      <IconButton
        mark={<span className="lx-spinner" aria-hidden="true" />}
        label="Downloading…"
        size="sm"
        aria-busy="true"
        disabled
      />
    )
  }
  return (
    <IconButton
      icon="download"
      label="Download"
      size="sm"
      onClick={() => {
        setBusy(true)
        void props.download().finally(() => setBusy(false))
      }}
    />
  )
}

/** The actions of the file at `path`; nothing when it has none now. */
export function FileActions({
  files,
  path,
  canDownload = false,
}: {
  readonly files: FilesPort
  readonly path: string
  readonly canDownload?: boolean | undefined
}) {
  const drawn = isDrawn(path)
  const keyless = touchFirst()
  const download =
    canDownload && canDownloadFiles(files) ? () => downloadFile(files, path) : undefined
  if (!drawn && !keyless && !download) return null
  return (
    <span className="lx-file-actions">
      {keyless ? <SaveWord files={files} path={path} /> : null}
      {drawn ? <Turn id={keyIn(files, path)} /> : null}
      {download ? <DownloadButton download={download} /> : null}
    </span>
  )
}
