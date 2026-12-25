/**
 * The shop's task as it stands on the desk (`?window=chat&beside=before|after`): `cart.ts` and the
 * iPhone with the shop's checkout beside the chat, before the promo code or with it. The screens are
 * a real iPhone's, taken once; the site's live window shows this (`scripts/site-moments.ts`).
 */
import { SHOP_CART } from '@localix-code/fixtures'
import type { DevicesPort, Doc, LiveScreen, WorkDocs, WorkspaceReaders } from '@localix-code/ui'
import { docKey } from '@localix-code/ui'

import AFTER from './shop-iphone-after.webp?url'
import BEFORE from './shop-iphone-before.webp?url'
import { none, READERS } from './window-parts.tsx'

const SCREENS = { before: BEFORE, after: AFTER } as const
export type Beside = keyof typeof SCREENS
export const besideOf = (name: string | null): Beside | null =>
  name === 'before' || name === 'after' ? name : null

/** The chat's width with two panes beside it. */
export const DESK_CHAT = 384

const FILE: Doc = { kind: 'file', path: SHOP_CART.path }
const PHONE: Doc = { kind: 'device', id: 'iphone' }
const PANES = [docKey(FILE), docKey(PHONE)] as const

export const DESK_DOCS: WorkDocs = {
  docs: [FILE, PHONE],
  front: PANES[0],
  splits: [
    {
      tree: { across: true, kids: PANES.map((leaf) => ({ leaf })), shares: [0.62, 0.38] },
      focus: PANES[0],
    },
  ],
}

/** The project's reads: the one file is there, and nothing else ever answers. */
export const DESK_READERS: WorkspaceReaders = {
  ...READERS,
  files: new Proxy(READERS.files, {
    get: (files, key) =>
      key === 'open'
        ? () => Promise.resolve({ text: SHOP_CART.text, hash: 'cart' })
        : Reflect.get(files, key),
  }),
}

/** An act on the device, done at once. */
const done = () => Promise.resolve(null)

const SHAPE = { width: 1206, height: 2622, os: 'ios' }

/** The computer's one device, its screen the picture `beside` names. */
export function deskDevices(beside: Beside): DevicesPort {
  const canvas = document.createElement('canvas')
  canvas.width = SHAPE.width
  canvas.height = SHAPE.height
  // Behind the canvas and not on it, so it stays when the page is written down as markup.
  canvas.style.background = `url(${SCREENS[beside]}) center / 100% 100%`
  const now = { standing: { kind: 'live' }, shape: SHAPE } as const
  const screen: LiveScreen = {
    canvas,
    now: () => now,
    follow: () => none,
    show: none,
    hide: none,
    act: none,
    again: none,
    close: none,
  }
  const iphone = { id: 'iphone', name: 'iphone', os: 'ios', state: 'running', image: null } as const
  return {
    list: () => Promise.resolve({ kind: 'here', devices: [iphone] }),
    start: done,
    create: () => Promise.resolve({ id: 'iphone' }),
    stop: done,
    remove: done,
    install: done,
    watch: () => none,
    screen: () => screen,
  }
}
