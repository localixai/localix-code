/**
 * Files given to a page in a held tab: put into the file field an act names; or, where it names the
 * button that asks for one, the button pressed and the field it opens a chooser for given them
 * (the chooser itself never shows: nobody sits at it); or dropped where the page takes files
 * dropped. The bytes come from the program the agent works for, which read them; the extension
 * reads no file of this computer.
 */
import type { GivenFile } from '@localix-code/contracts'
import type { ProbeAct } from '@localix-code/hands'
import { placed } from '@localix-code/hands'

import type { Held } from './held-tabs.ts'
import type { ProbeLink } from './probe-link.ts'

/** How long a press is given to open the page's chooser. */
const CHOOSER_MS = 1500

/** A file's type by its name's end, as a browser tells one it reads from disk. */
const TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  csv: 'text/csv',
  txt: 'text/plain',
  md: 'text/markdown',
  html: 'text/html',
  json: 'application/json',
  zip: 'application/zip',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

const typeOf = (name: string): string => TYPES[name.split('.').at(-1)?.toLowerCase() ?? ''] ?? ''

/** Runs on the field the page opened its chooser for: takes the files as a person's choice. */
function takeFiles(
  this: HTMLInputElement,
  files: readonly { readonly name: string; readonly type: string; readonly data: string }[],
): void {
  const carrier = new DataTransfer()
  for (const { name, type, data } of files) {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    carrier.items.add(new File([bytes], name, { type }))
  }
  this.files = carrier.files
  this.dispatchEvent(new Event('input', { bubbles: true }))
  this.dispatchEvent(new Event('change', { bubbles: true }))
}

const chooserNode = (params: unknown): number | null =>
  typeof params === 'object' &&
  params !== null &&
  'backendNodeId' in params &&
  typeof params.backendNodeId === 'number'
    ? params.backendNodeId
    : null

/** What an upload is done with: the tab, its probe, and how the control is pressed. */
export interface UploadIn {
  readonly tab: number
  readonly link: ProbeLink
  readonly hold: Held
  readonly press: () => Promise<void>
}

/** Gives `files` to what `act` names. */
export async function upload(
  { tab, link, hold, press }: UploadIn,
  act: ProbeAct,
  given: readonly GivenFile[],
): Promise<void> {
  const files = given.map(({ name, data }) => ({ name, data, type: typeOf(name) }))
  const { frame, ref, epoch } = placed(act)
  const give = async (drop: boolean): Promise<boolean> => {
    const said = await link.call(tab, 'give', { op: act.op, ref, epoch, files, drop }, frame)
    return typeof said === 'object' && said !== null && 'given' in said && said.given === true
  }
  if (await give(false)) return
  const { send } = hold
  await send('Page.setInterceptFileChooserDialog', { enabled: true })
  try {
    const opened = hold.next('Page.fileChooserOpened', CHOOSER_MS)
    await press()
    const node = chooserNode(await opened)
    if (node !== null) {
      const { object } = await send('DOM.resolveNode', { backendNodeId: node })
      if (object.objectId === undefined) throw new Error('the page took its file field away')
      await send('Runtime.callFunctionOn', {
        objectId: object.objectId,
        functionDeclaration: takeFiles.toString(),
        arguments: [{ value: files }],
      })
      return
    }
  } finally {
    await send('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => undefined)
  }
  if (!(await give(true)))
    throw new Error('it asked for no file, and takes none dropped on it: name the file field')
}
