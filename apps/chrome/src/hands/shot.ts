/**
 * A picture of a tab: what Chrome shows of it (`tabs.captureVisibleTab`, so the tab must be the
 * one in front of its window), as a JPEG, cropped to an element when a CSS selector names one
 * (the probe's `locate` says where it sits). The tab is the person's: when they look at another
 * one, there is no picture rather than their screen moved. Chrome draws whatever tab is in front
 * of the window, so a picture is given only when that tab was in front before it and after it, and
 * no tab came to the front of its window while it was taken (Chrome tells an activation before
 * the answer of a capture that follows it): else it could be of the person's own page.
 */
import type { Picture } from './interact.ts'
import { bounded, type Injector, type ProbeLink } from './probe-link.ts'
import { readRect } from './probe-replies.ts'
import { BEHIND, FRAME_MS, MOVED, NO_FRAME, shotFailed } from './shot-words.ts'

const QUALITY = 70

/** What a picture is of, and the picture. */
export interface Shot {
  readonly picture: Picture
  readonly width: number
  readonly height: number
}

/** The data of a `data:` URL, and its type. */
function pictureOf(url: string): Picture {
  const comma = url.indexOf(',')
  return { mimeType: url.slice(5, url.indexOf(';')), data: url.slice(comma + 1) }
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(text)
}

/** The picture of a `data:` URL, drawn: read from its bytes, since the panel's policy lets it
 *  fetch nothing, a `data:` URL neither. */
async function drawn(url: string): Promise<ImageBitmap> {
  const { data, mimeType } = pictureOf(url)
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  return createImageBitmap(new Blob([bytes], { type: mimeType }))
}

/** `url`'s picture, cut to `rect` (CSS pixels of a viewport `viewWidth` wide). */
async function cropped(
  url: string,
  rect: ReturnType<typeof readRect>,
  viewWidth: number,
): Promise<Shot> {
  const image = await drawn(url)
  const scale = image.width / Math.max(1, viewWidth)
  const [x, y] = [Math.round(rect.x * scale), Math.round(rect.y * scale)]
  const width = Math.max(1, Math.min(image.width - x, Math.round(rect.width * scale)))
  const height = Math.max(1, Math.min(image.height - y, Math.round(rect.height * scale)))
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')?.drawImage(image, x, y, width, height, 0, 0, width, height)
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY / 100 })
  return { picture: { data: await base64(blob), mimeType: 'image/jpeg' }, width, height }
}

async function sides(url: string): Promise<{ width: number; height: number }> {
  const image = await drawn(url)
  return { width: image.width, height: image.height }
}

/** Runs in the tab: how wide its viewport is, in CSS pixels. */
const viewWidth = (): number => innerWidth

/** What a picture is taken of: the tab and the element. */
interface Subject {
  readonly tab: chrome.tabs.Tab & { readonly id: number }
  readonly selector: string | null
}

/** Whether `tab` is the one in front of its window. */
async function inFront(tab: Subject['tab']): Promise<boolean> {
  const [front] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
  return front === undefined || front.id === tab.id
}

/** Follows the tabs coming to the front of `windowId`: whether any did, until `stop`. */
function activations(windowId: number): {
  readonly moved: () => boolean
  readonly stop: () => void
} {
  let moved = false
  const heard = (info: { readonly windowId: number }): void => {
    if (info.windowId === windowId) moved = true
  }
  chrome.tabs.onActivated.addListener(heard)
  return { moved: () => moved, stop: () => chrome.tabs.onActivated.removeListener(heard) }
}

/** A picture of `subject`'s tab, of the element its `selector` matches when it names one. */
export async function shoot(
  link: ProbeLink,
  injector: Injector,
  { tab, selector }: Subject,
): Promise<Shot> {
  if (!(await inFront(tab))) throw new Error(BEHIND)
  const rect = selector === null ? null : readRect(await link.call(tab.id, 'locate', { selector }))
  const width = rect === null ? 0 : ((await injector.run(tab.id, viewWidth, [])) ?? 0)
  const followed = activations(tab.windowId)
  let url: string
  try {
    if (!(await inFront(tab))) throw new Error(BEHIND)
    url = await bounded(
      chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: QUALITY }),
      FRAME_MS,
      NO_FRAME,
    ).catch((error: unknown) => {
      throw shotFailed(error instanceof Error ? error.message : String(error))
    })
    if (followed.moved() || !(await inFront(tab))) throw new Error(MOVED)
  } finally {
    followed.stop()
  }
  if (rect !== null) return await cropped(url, rect, width)
  return { picture: pictureOf(url), ...(await sides(url)) }
}
