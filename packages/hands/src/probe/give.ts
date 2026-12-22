/**
 * Files given to a page: put into its file field, as a person's choice puts them, or dropped where
 * it takes files dropped. A page is told by the same events either way.
 */
import { begin } from './network'
import { inputIs, type Loose, viewOf } from './seen'
import { type ActArgs, named, usable } from './target'

/** A file as the host hands it: its bytes in base64. */
interface Given {
  readonly name: string
  readonly type: string
  readonly data: string
}

export interface GiveArgs extends ActArgs {
  readonly files: readonly Given[]
  /** Drop them on the element, which is no field. */
  readonly drop?: boolean
}

function carried(view: Window & typeof globalThis, files: readonly Given[]): DataTransfer {
  const carrier = new view.DataTransfer()
  for (const { name, type, data } of files) {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    carrier.items.add(new view.File([bytes], name, { type }))
  }
  return carrier
}

// A field for files is often drawn as nothing at all under a button of the page's: it is given its
// files as it is.
const fieldOf = (args: GiveArgs): HTMLInputElement | null => {
  const e: Loose = named(args)
  return inputIs(e, 'file') ? (e as HTMLInputElement) : null
}

/** What came of it: the field took the files, or the element is no field (nothing done yet). */
export async function give(args: GiveArgs): Promise<{ readonly given: boolean }> {
  begin()
  const field = fieldOf(args)
  if (field) {
    if (args.files.length > 1 && !field.multiple) throw new Error('this field takes one file')
    const view = viewOf(field)
    field.files = carried(view, args.files).files
    for (const type of ['input', 'change'])
      field.dispatchEvent(new view.Event(type, { bubbles: true, composed: true }))
    return { given: true }
  }
  if (args.drop !== true) return { given: false }
  const { x, y, hit } = await usable(args)
  const view = viewOf(hit)
  const init = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: x,
    clientY: y,
    dataTransfer: carried(view, args.files),
  }
  // A place that takes files says so as they are carried over it.
  hit.dispatchEvent(new view.DragEvent('dragenter', init))
  const taken = !hit.dispatchEvent(new view.DragEvent('dragover', init))
  if (taken) hit.dispatchEvent(new view.DragEvent('drop', init))
  return { given: taken }
}
