/**
 * A picture of a tab, one of its pixels one CSS pixel of the page's view, so that a place in it is
 * one to press. A tab in front of its window, in sight, is pictured as Chrome shows it
 * (`tabs.captureVisibleTab`), with no bar; one out of sight, behind another tab or window, by the
 * debugger, which draws it for the picture and leaves the person's view alone; so is the whole
 * page. Where Chrome gives the tab to no debugger only a tab in front can be pictured, and a
 * picture is given only when that tab was in front before it and after it, and no tab came to the
 * front of its window while it was taken: else it could be of the person's own page.
 */
import type { Picture, Shot, Subject } from '@localix-code/hands'
import { placed, readRect } from '@localix-code/hands'

import type { Held, HeldTabs } from './held-tabs.ts'
import { bounded, type Injector, type ProbeLink } from './probe-link.ts'
import { BEHIND, FRAME_MS, MOVED, NO_FRAME, shotFailed } from './shot-words.ts'

const QUALITY = 70

/** The tallest picture of a whole page, in CSS pixels: past it a model reads nothing. */
const TALLEST = 6000

/** The widest a picture is given: a wider view is drawn smaller, and its places read back. */
const WIDEST = 1600

type Box = ReturnType<typeof readRect>

/** The picture of a `data:` URL or bare base64, drawn: read from its bytes, since the panel's
 *  policy lets it fetch nothing, a `data:` URL neither. */
async function drawn(url: string): Promise<ImageBitmap> {
  const comma = url.indexOf(',')
  const mimeType = url.slice(5, url.indexOf(';'))
  const bytes = Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0))
  return createImageBitmap(new Blob([bytes], { type: mimeType }))
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(text)
}

/** `box` of a view `wide` CSS pixels across, cut out of the picture `url` of it, a pixel of the
 *  cut a CSS pixel (or fewer, past `WIDEST`). */
async function cut(url: string, box: Box, wide: number): Promise<Shot> {
  const image = await drawn(url)
  const dense = image.width / Math.max(1, wide)
  const scale = Math.max(1, box.width / WIDEST)
  const width = Math.max(1, Math.round(box.width / scale))
  const height = Math.max(1, Math.round(box.height / scale))
  const canvas = new OffscreenCanvas(width, height)
  canvas
    .getContext('2d')
    ?.drawImage(
      image,
      box.x * dense,
      box.y * dense,
      box.width * dense,
      box.height * dense,
      0,
      0,
      width,
      height,
    )
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY / 100 })
  const picture: Picture = { data: await base64(blob), mimeType: 'image/jpeg' }
  return { picture, width, height, lies: { x: box.x, y: box.y, scale } }
}

/** Runs in the tab: how large its view is, in CSS pixels. */
const viewSize = () => ({ width: innerWidth, height: innerHeight })

/** The parts a picture is taken with, and the tab it is of. */
export interface ShotOf {
  readonly link: ProbeLink
  readonly injector: Injector
  readonly held: HeldTabs
  readonly tab: chrome.tabs.Tab & { readonly id: number }
}

/** Where the picture's subject lies in the view. */
async function boxOf(
  { link, injector, tab }: ShotOf,
  subject: Subject,
): Promise<{ box: Box; wide: number }> {
  const view = (await injector.run({ tab: tab.id }, viewSize, [])) ?? { width: 0, height: 0 }
  if (subject.selector === null) return { box: { x: 0, y: 0, ...view }, wide: view.width }
  const { frame, ref, epoch } = placed({ ref: subject.selector, epoch: subject.epoch ?? '' })
  if (frame !== 0) throw new Error('an element in a frame has no picture of its own: take the page')
  const value = await link.call(tab.id, 'locate', { selector: ref, epoch })
  return { box: readRect(value), wide: view.width }
}

/** Whether `tab` is the one in front of its window. */
async function inFront(tab: ShotOf['tab']): Promise<boolean> {
  const [front] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
  return front === undefined || front.id === tab.id
}

/** Whether the page draws now: a window another covers, or one put away, does not. */
async function inSight({ link, tab }: ShotOf): Promise<boolean> {
  if (!(await inFront(tab))) return false
  const said = await link.call(tab.id, 'ready', null).catch(() => null)
  return typeof said === 'object' && said !== null && 'seen' in said && said.seen === true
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

/** What Chrome shows of the window, asked again once its count of pictures a second is over. */
async function captured(windowId: number): Promise<string> {
  const take = () => chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: QUALITY })
  try {
    return await take()
  } catch (error) {
    if (!String(error).includes('PER_SECOND')) throw error
    await new Promise((done) => setTimeout(done, 1000))
    return take()
  }
}

/** The picture of what Chrome shows of the tab. */
async function shownOne(of: ShotOf, subject: Subject): Promise<Shot> {
  const { tab } = of
  if (!(await inFront(tab))) throw new Error(BEHIND)
  const { box, wide } = await boxOf(of, subject)
  const followed = activations(tab.windowId)
  let url: string
  try {
    if (!(await inFront(tab))) throw new Error(BEHIND)
    url = await bounded(captured(tab.windowId), FRAME_MS, NO_FRAME).catch((error: unknown) => {
      throw shotFailed(error instanceof Error ? error.message : String(error))
    })
    if (followed.moved() || !(await inFront(tab))) throw new Error(MOVED)
  } finally {
    followed.stop()
  }
  return cut(url, box, wide)
}

/** The picture the debugger draws of a held tab: the view, a part of it, or the whole page. */
async function drawnOne(of: ShotOf, { send }: Held, subject: Subject): Promise<Shot> {
  const { cssVisualViewport: view, cssContentSize: page } = await send('Page.getLayoutMetrics')
  const take = async (box: Box, beyond: boolean): Promise<string> => {
    const { data } = await send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: QUALITY,
      captureBeyondViewport: beyond,
      ...(beyond ? { clip: { ...box, scale: 1 } } : {}),
    })
    return `data:image/jpeg;base64,${data}`
  }
  if (subject.full && subject.selector === null) {
    const box = { x: 0, y: 0, width: page.width, height: Math.min(page.height, TALLEST) }
    const { lies: _lies, ...shot } = await cut(await take(box, true), box, page.width)
    return { ...shot, lies: null }
  }
  const { box } = await boxOf(of, subject)
  return cut(await take(box, false), box, view.clientWidth)
}

/** A picture of `subject` in the tab. */
export async function shoot(of: ShotOf, subject: Subject): Promise<Shot> {
  const { held, tab } = of
  if (!subject.full && !held.has(tab.id) && (await inSight(of))) return shownOne(of, subject)
  const hold = await held.hold(tab.id)
  if (hold === null) return shownOne(of, subject)
  held.begin(tab.id, null)
  try {
    return await bounded(drawnOne(of, hold, subject), FRAME_MS, NO_FRAME)
  } finally {
    held.end(tab.id)
  }
}
