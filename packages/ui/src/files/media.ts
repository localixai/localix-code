/**
 * Which files a tab draws rather than reads: pictures, films and sounds, by their extension as a
 * browser reads them, each with the type its bytes are drawn as. An svg is a picture written as
 * text: it opens drawn, as an image (never its markup in the page), and its text is a second way
 * (Open as Text, the editor's Code), so its markup never runs in the page.
 */
import { extensionOf } from './file-types.ts'

const MEDIA_KINDS = ['picture', 'video', 'sound'] as const
export type MediaKind = (typeof MEDIA_KINDS)[number]

export interface Media {
  readonly kind: MediaKind
  /** The type the bytes are drawn as. */
  readonly type: string
}

const TYPES: Readonly<Record<string, Media>> = {
  svg: { kind: 'picture', type: 'image/svg+xml' },
  png: { kind: 'picture', type: 'image/png' },
  jpg: { kind: 'picture', type: 'image/jpeg' },
  jpeg: { kind: 'picture', type: 'image/jpeg' },
  gif: { kind: 'picture', type: 'image/gif' },
  webp: { kind: 'picture', type: 'image/webp' },
  avif: { kind: 'picture', type: 'image/avif' },
  bmp: { kind: 'picture', type: 'image/bmp' },
  ico: { kind: 'picture', type: 'image/x-icon' },
  tif: { kind: 'picture', type: 'image/tiff' },
  tiff: { kind: 'picture', type: 'image/tiff' },
  heic: { kind: 'picture', type: 'image/heic' },
  mp4: { kind: 'video', type: 'video/mp4' },
  m4v: { kind: 'video', type: 'video/mp4' },
  mov: { kind: 'video', type: 'video/quicktime' },
  webm: { kind: 'video', type: 'video/webm' },
  m4a: { kind: 'sound', type: 'audio/mp4' },
  mp3: { kind: 'sound', type: 'audio/mpeg' },
  ogg: { kind: 'sound', type: 'audio/ogg' },
  wav: { kind: 'sound', type: 'audio/wav' },
  aac: { kind: 'sound', type: 'audio/aac' },
  flac: { kind: 'sound', type: 'audio/flac' },
}

/** What `path` is drawn as; null for a file the editor shows. */
export const mediaOf = (path: string): Media | null => TYPES[extensionOf(path)] ?? null

/** Whether `path` is a picture written as text: drawn first, its text a second way. */
export const hasTextWay = (path: string): boolean => extensionOf(path) === 'svg'

/** Whether `path` is played in a tab of its own, with no text to edit. */
export const played = (path: string): boolean => mediaOf(path) !== null && !hasTextWay(path)
