/**
 * The files the person picks with the device's own chooser (a phone's, a computer's), read whole;
 * none when it is closed. It opens from the tap that asked for it, as a page and the phone's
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

export function pickFiles(kind?: AttachKind): Promise<readonly PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    CHOOSERS[kind ?? 'files'](input)
    input.addEventListener('change', () => {
      const files = Array.from(input.files ?? [])
      void Promise.all(
        files.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      ).then(resolve)
    })
    input.addEventListener('cancel', () => resolve([]))
    input.click()
  })
}
