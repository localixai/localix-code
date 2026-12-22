/**
 * Images a paste or a drop brings into the composer, as image parts (their bytes as base64). What
 * else a drop carries is read by `drop-data.ts`.
 */
import type { DraftPart } from '@localix-code/contracts'

/** The bytes of `file` as base64. */
export function readBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.addEventListener('load', () => {
      const url = typeof reader.result === 'string' ? reader.result : ''
      resolve(url.slice(url.indexOf(',') + 1))
    })
    reader.addEventListener('error', () =>
      reject(reader.error ?? new Error('could not read the image')),
    )
    reader.readAsDataURL(file)
  })
}

/** The image files among `files`, read as parts; empty when there are none. */
export function readImages(files: readonly File[]): Promise<DraftPart[]> {
  const images = files.filter((file) => file.type.startsWith('image/'))
  return Promise.all(
    images.map(async (file) => ({
      kind: 'image' as const,
      mime: file.type,
      data: await readBase64(file),
      name: file.name || null,
    })),
  )
}

/** The images in a clipboard or drop, as parts; empty when there are none. */
export function imageParts(data: DataTransfer): Promise<DraftPart[]> {
  return readImages([...data.files])
}
