/**
 * Every frame the catalogue shows, read from its own screen (each entry carries its address and
 * how it is laid out), and the rooms each is measured in: a screen at the widths a pane may give
 * it, a page or a window at a phone's width and a desktop's, and every one on a phone unfolded,
 * under a finger. A frame added to the catalogue is measured with no change here.
 */
import { expect } from '@playwright/test'
import type { Page } from '@playwright/test'

export interface Frame {
  readonly label: string
  /** The frame's address alone (`?control=buttons`). */
  readonly src: string
  readonly fit: 'page' | 'window' | 'widths'
}

/** One room a frame is drawn in: the address with its size, the window's size, and the part
 *  whose edge is the room's (`#root` for a screen given a width; the whole page otherwise). */
export interface Room {
  readonly url: string
  readonly viewport: { readonly width: number; readonly height: number }
  readonly scope: string
  readonly name: string
}

const SCREEN_WIDTHS = [320, 380, 720, 1024] as const
/** The catalogue's own frames are this tall (`shell.tsx`). */
const SCREEN_HEIGHT = 640
const WINDOW_WIDTHS = [380, 1024] as const
/** A phone unfolded: a phone's type and a finger's sizes in a window wide enough for a desktop's
 *  layout; whole, and as low as its keyboard leaves it. */
const UNFOLDED = [
  { width: 750, height: 832 },
  { width: 750, height: 416 },
] as const

export async function frames(page: Page): Promise<Frame[]> {
  await page.goto('/')
  const found = await page.locator('.catalog-entry').evaluateAll((nodes) =>
    nodes.map((node) => ({
      label: node.textContent ?? '',
      src: node.getAttribute('data-src') ?? '',
      fit: node.getAttribute('data-fit') ?? '',
    })),
  )
  expect(found.length).toBeGreaterThan(80)
  return found.filter((each): each is Frame => ['page', 'window', 'widths'].includes(each.fit))
}

export function rooms(frame: Frame, look: 'dark' | 'light' = 'dark'): Room[] {
  // A screen is drawn in a window its own size, as the catalogue's screen and a host give it:
  // what is sized by the window (a sheet's greatest height) is measured as a person sees it.
  if (frame.fit === 'widths')
    return SCREEN_WIDTHS.map((width) => ({
      url: `/${frame.src}&width=${width}&height=${SCREEN_HEIGHT}&appearance=${look}`,
      viewport: { width, height: SCREEN_HEIGHT },
      scope: '#root',
      name: `${frame.label} at ${width}`,
    }))
  return WINDOW_WIDTHS.map((width) => ({
    url: `/${frame.src}&appearance=${look}`,
    viewport: { width, height: 800 },
    scope: 'body',
    name: `${frame.label} at ${width}`,
  }))
}

/** The rooms of a phone unfolded, for a page under a finger. A chat with no figure yet has its
 *  usage ring under a mouse alone (`usage-ring.tsx`), so a frame that presses it has none. */
export function unfoldedRooms(frame: Frame): Room[] {
  if (frame.src.includes('press=Usage')) return []
  const screen = frame.fit === 'widths'
  return UNFOLDED.map((viewport) => ({
    url: `/${frame.src}${screen ? `&width=${viewport.width}&height=${viewport.height}` : ''}&appearance=dark`,
    viewport,
    scope: screen ? '#root' : 'body',
    name: `${frame.label} at ${viewport.width} × ${viewport.height}, under a finger`,
  }))
}
