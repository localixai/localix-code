/**
 * A device as a document, alone (`?device=<state>`, TERM-183): the ui's own `DeviceDoc` over the
 * whole frame, given a stand-in for the computer's devices whose live screens are drawn pictures, so
 * every state of the tab is seen and measured as a window shows it: the choice of a device, why there
 * is none, one stopped, starting, live, its way lost, and its screen ended. `live-long` is a device
 * of a long name; `no-host` the tab where the page has no way to a computer's devices.
 */
import type { DevicesPort, LiveScreen } from '@localix-code/ui'
import { createPageStore, DevicesContext, HostProvider } from '@localix-code/ui'
import { DeviceDoc, OlderService } from '@localix-code/ui/catalog'
import { createRoot } from 'react-dom/client'

type Devices = Awaited<ReturnType<DevicesPort['list']>>
type Device = Extract<Devices, { kind: 'here' }>['devices'][number]
type ScreenState = ReturnType<LiveScreen['now']>

const none = () => undefined
const NEVER = new Promise<never>(none)

const device = (id: string, os: string, state: Device['state'], image?: string): Device => ({
  id,
  name: id,
  os,
  state,
  image: image ?? null,
})

const LONG = 'checkout-regression-on-an-old-tablet-with-a-very-long-name'
const DEVICES: readonly Device[] = [
  device('phone', 'ios', 'stopped'),
  device('pixel', 'android', 'running'),
  device('work', 'macos', 'running', 'tahoe'),
  device('box', 'linux', 'starting', 'ubuntu'),
  device(LONG, 'android', 'stopped'),
]

/** Each system's screen, in its own pixels. */
const SHAPES = {
  ios: { width: 1206, height: 2622 },
  android: { width: 1080, height: 2400 },
  macos: { width: 3024, height: 1964 },
  linux: { width: 1280, height: 800 },
} as const
type System = keyof typeof SHAPES

interface DeviceFrame {
  /** The device whose tab it is; null for the choice of one. */
  readonly id: string | null
  /** What the computer answers; null while it does not. */
  readonly devices: Devices | null
  readonly screen?: { readonly os: System; readonly standing: ScreenState['standing'] }
  /** The row pressed as the frame opens; its device is being made for ever where none is refused. */
  readonly makes?: string
  /** What Start, or Download, is answered, pressed as the frame opens. */
  readonly refused?: string
  readonly hostless?: true
  /** A device asked to start runs at once. */
  readonly starts?: true
  /** A newer localixd is installed, and the older one was kept for its work. */
  readonly kept?: true
}

const here = (devices: readonly Device[]): Devices => ({ kind: 'here', devices })

/** More than a page holds: the search stands over them. */
const MANY = [
  ...DEVICES,
  ...['checkout', 'login', 'maps', 'notes', 'player', 'store', 'talk', 'wallet'].map((id, at) =>
    device(id, at % 2 === 0 ? 'macos' : 'android', 'stopped'),
  ),
]

const live = (os: System, standing: ScreenState['standing'], id = 'phone'): DeviceFrame => ({
  id,
  devices: here([device(id, os, 'running')]),
  screen: { os, standing },
})

const STATES: Readonly<Record<string, DeviceFrame>> = {
  choice: { id: null, devices: here(DEVICES), starts: true },
  waiting: { id: null, devices: null },
  missing: { id: null, devices: { kind: 'missing', size: 7_400_000 } },
  'missing-refused': {
    id: null,
    devices: { kind: 'missing', size: 7_400_000 },
    refused: 'The download is not the one this computer expects.',
  },
  old: { id: null, devices: { kind: 'old', size: 7_400_000 } },
  downloading: { id: null, devices: { kind: 'coming', received: 2_900_000, size: 7_400_000 } },
  unavailable: { id: null, devices: { kind: 'unavailable' } },
  'no-devices': { id: null, devices: here([]) },
  'choice-many': { id: null, devices: here(MANY) },
  making: { id: null, devices: here([]), makes: 'New Linux Machine' },
  'not-made': {
    id: null,
    devices: here([]),
    makes: 'New iPhone',
    refused: 'An iOS twin needs Xcode: install it from the App Store or developer.apple.com.',
  },
  older: { id: null, devices: { kind: 'older' } },
  'older-kept': { id: null, devices: { kind: 'older' }, kept: true },
  unread: { id: null, devices: { kind: 'failed', why: 'Twin ended with no answer.' } },
  stopped: { id: 'phone', devices: here(DEVICES) },
  'not-started': { id: 'phone', devices: here(DEVICES), refused: 'No iOS simulator is installed.' },
  starting: { id: 'box', devices: here(DEVICES) },
  gone: { id: 'phone', devices: here([]) },
  'live-iphone': live('ios', { kind: 'live' }),
  'live-android': live('android', { kind: 'live' }, 'pixel'),
  'live-mac': live('macos', { kind: 'live' }, 'work'),
  'live-long': live('android', { kind: 'live' }, LONG),
  lost: live('ios', { kind: 'lost' }),
  ended: live('ios', { kind: 'ended', why: null }),
  'ended-why': live('ios', {
    kind: 'ended',
    why: 'This device’s pictures cannot be shown here.',
  }),
  'no-host': { id: 'phone', devices: null, hostless: true },
}

/** A screen as a device might draw it: a bar, a title and rows. */
function drawnOn(canvas: HTMLCanvasElement, { width, height }: (typeof SHAPES)[System]): void {
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context === null) return
  const unit = Math.min(width, height) / 24
  const box = (ink: string, [x, y, wide, high]: readonly [number, number, number, number]) => {
    context.fillStyle = ink
    context.beginPath()
    context.roundRect(x, y, wide, high, high / 4)
    context.fill()
  }
  context.fillStyle = 'white'
  context.fillRect(0, 0, width, height)
  box('black', [unit * 2, unit * 1.2, unit * 3, unit * 0.8])
  box('black', [width - unit * 5, unit * 1.2, unit * 3, unit * 0.8])
  box('black', [unit * 2, unit * 4, unit * 9, unit * 1.6])
  for (let at = unit * 8; at + unit * 3 < height; at += unit * 4) {
    box('silver', [unit * 2, at, unit * 2.4, unit * 2.4])
    box('dimgray', [unit * 5.4, at + unit * 0.2, unit * 8, unit * 0.8])
    box('silver', [unit * 5.4, at + unit * 1.4, unit * 12, unit * 0.7])
  }
}

function standIn(frame: DeviceFrame): DevicesPort {
  const screen = (): LiveScreen => {
    const canvas = document.createElement('canvas')
    const { os, standing } = frame.screen ?? { os: 'ios', standing: { kind: 'opening' } }
    const shape = { ...SHAPES[os], os }
    drawnOn(canvas, SHAPES[os])
    const now: ScreenState = { standing, shape }
    return {
      canvas,
      now: () => now,
      follow: () => none,
      show: none,
      hide: none,
      act: none,
      again: none,
      close: none,
    }
  }
  let now = frame.devices
  const heard = new Set<(devices: Devices) => void>()
  /** The devices as `how` makes them, told to whoever hears of them. */
  const change = (how: (devices: readonly Device[]) => readonly Device[]) => {
    if (now === null || !('devices' in now)) return
    now = here(how(now.devices))
    for (const each of heard) each(now)
  }
  const becomes = (id: string, state: Device['state']) =>
    change((all) => all.map((each) => (each.id === id ? { ...each, state } : each)))
  return {
    list: () => (now === null ? NEVER : Promise.resolve(now)),
    start: (id) => {
      if (frame.refused !== undefined) return Promise.resolve(frame.refused)
      becomes(id, frame.starts === true ? 'running' : 'starting')
      return frame.starts === true ? Promise.resolve(null) : NEVER
    },
    create: () => (frame.refused === undefined ? NEVER : Promise.resolve({ why: frame.refused })),
    stop: (id) => {
      becomes(id, 'stopped')
      return Promise.resolve(null)
    },
    remove: (id) => {
      change((all) => all.filter((each) => each.id !== id))
      return Promise.resolve(null)
    },
    install: () => Promise.resolve(frame.refused ?? null),
    watch: (listener) => {
      heard.add(listener)
      return () => void heard.delete(listener)
    },
    screen,
  }
}

/** The stand-in of frame `name`, for a whole window (`chat-frame.tsx`). */
export const devicesOf = (name: string): DevicesPort =>
  standIn(STATES[name] ?? { id: null, devices: here(DEVICES) })

export function drawDevice(root: HTMLElement, name: string): void {
  root.className = 'catalog-frame catalog-web'
  const frame = STATES[name] ?? { id: null, devices: here(DEVICES) }
  const store = createPageStore({ post: none, saved: null, save: none })
  if (frame.kept === true) {
    const { connection } = store.snapshot().view
    const outdated = { serve: '0.19.0', acp: '0.20.0', idle: 'no' } as const
    store.receive({
      type: 'ops',
      ops: [{ op: 'connection', connection: { ...connection, outdated } }],
    })
  }
  createRoot(root).render(
    <HostProvider value={store.host}>
      <DevicesContext.Provider value={frame.hostless === true ? null : standIn(frame)}>
        <div className="catalog-web-doc">
          <DeviceDoc id={frame.id} choose={none} older={<OlderService store={store} />} />
        </div>
      </DevicesContext.Provider>
    </HostProvider>,
  )
  if (frame.refused === undefined && frame.makes === undefined) return
  // Pressed as a person presses it, once it is there.
  const watch = new MutationObserver(() => {
    const start = [...root.querySelectorAll('button')].find((each) =>
      frame.makes === undefined
        ? each.matches('.lx-button-ink')
        : each.textContent.includes(frame.makes),
    )
    if (start === undefined) return
    watch.disconnect()
    start.click()
  })
  watch.observe(root, { childList: true, subtree: true })
}

export const DEVICE_FRAMES: readonly string[] = Object.keys(STATES)
