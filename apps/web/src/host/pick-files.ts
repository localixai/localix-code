/**
 * The files the person picks with the device's own chooser (a phone's, a computer's), read whole;
 * none when it is closed. It opens from the tap that asked for it, as a page and the phone's
 * WebView let a chooser open only so.
 */
import type { PickedFile } from '@localix-code/runtime'

export function pickFiles(): Promise<readonly PickedFile[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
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
