/**
 * The files the person picks with the device's own chooser (a phone's, a computer's); none
 * when it is closed. It opens from the tap that asked for it, as a page and the phone's
 * WebView let a chooser open only so.
 */
import type { AttachKind } from '@localix-code/contracts'
import type { PickedFile } from '@localix-code/runtime'

const CHOOSERS: { readonly [K in AttachKind]: (input: HTMLInputElement) => void } = {
  camera: (input) => {
    input.accept = 'image/*'
    input.capture = 'environment'
    input.multiple = false
  },
  photos: (input) => {
    input.accept = 'image/*,video/*'
    input.multiple = true
  },
  files: (input) => {
    input.multiple = true
  },
}

/** What the page can show of a file before it is read: a picture, or a video's first frame. */
function previewOf(file: File): PickedFile['preview'] {
  const kind = (['image', 'video'] as const).find((each) => file.type.startsWith(`${each}/`))
  return kind ? { kind, url: URL.createObjectURL(file) } : null
}

/** The files chosen, at once: each is read when it is its turn to go, so it shows meanwhile. */
export function pickFiles(kind?: AttachKind): Promise<readonly PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    CHOOSERS[kind ?? 'files'](input)
    input.addEventListener('change', () =>
      resolve(
        Array.from(input.files ?? [], (file) => ({
          name: file.name,
          size: file.size,
          preview: previewOf(file),
          read: async () => new Uint8Array(await file.arrayBuffer()),
        })),
      ),
    )
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}
