/**
 * The page's platforms (TERM-120): what the shell says it has and the fields that follow, what
 * one press of Android's Back does, and which ground the window is told.
 */
import { describe, expect, test } from 'bun:test'

import { browserPlatform } from '../src/host/platform/browser.ts'
import { capabilitiesOf } from '../src/host/platform/shell.ts'
import { tauriPlatform } from '../src/host/platform/tauri.ts'
import { followGround, isLight, viewportOf } from '../src/host/platform/tauri-ground.ts'

describe('what the platform has', () => {
  test('the shell says its capabilities; one the page does not know is no capability', () => {
    expect([...capabilitiesOf(['links', 'haptics', 'teleport', 'links'])]).toEqual([
      'haptics',
      'links',
    ])
    expect(capabilitiesOf(undefined).size).toBe(0)
  })

  test('a capability the shell lacks is null, so the page shows nothing of it', () => {
    const desk = tauriPlatform(capabilitiesOf(['links']))
    expect(desk.links?.tabs).toBe(false)
    expect(desk.haptics).toBeNull()
    expect(desk.backKey).toBeNull()
    expect(desk.ground).toBeNull()
    const phone = tauriPlatform(capabilitiesOf(['links', 'haptics', 'back-key', 'ground']))
    expect(phone.haptics).not.toBeNull()
    expect(phone.backKey).not.toBeNull()
    expect(desk.updates).toBeNull()
    expect(tauriPlatform(capabilitiesOf(['updates'])).updates).not.toBeNull()
  })

  test('a browser has no window around the page, only new windows, link menu, resume relayout, ground and notices', () => {
    const { newWindow, resume, links, ground, notices, tellsHidden, ...rest } = browserPlatform
    expect(Object.values(rest).every((one) => one === null)).toBe(true)
    // No notices allowed here: hidden, the page tells nobody anything.
    expect(tellsHidden()).toBe(false)
    expect(newWindow).not.toBeNull()
    expect(resume).not.toBeNull()
    expect(links?.tabs).toBe(true)
    expect(ground).not.toBeNull()
    expect(notices).not.toBeNull()
    expect(tauriPlatform(capabilitiesOf([])).newWindow).toBeNull()
    expect(tauriPlatform(capabilitiesOf(['windows'])).newWindow).not.toBeNull()
  })

  test("pages inside the window come without the agent's hands, which a shell names apart", () => {
    // The pages' event is heard through Tauri's own window: a stand-in for its internals.
    const internals = {
      metadata: {
        currentWindow: { label: 'main' },
        currentWebview: { windowLabel: 'main', label: 'main' },
      },
      invoke: () => Promise.resolve(0),
      transformCallback: () => 1,
    }
    const before = Object.getOwnPropertyDescriptor(globalThis, 'window')
    Object.assign(globalThis, { window: { __TAURI_INTERNALS__: internals } })
    try {
      const phone = tauriPlatform(capabilitiesOf(['pages']))
      expect(phone.pages).not.toBeNull()
      expect(phone.pageProbes).toBeNull()
      const mac = tauriPlatform(capabilitiesOf(['pages', 'page-hands']))
      expect(mac.pages).not.toBeNull()
      expect(mac.pageProbes).not.toBeNull()
    } finally {
      if (before === undefined) Reflect.deleteProperty(globalThis, 'window')
      else Object.defineProperty(globalThis, 'window', before)
    }
  })
})

describe('notices routing', () => {
  test('routes to macOS command when on-disk is present and to the phone plugin otherwise', () => {
    const invoked: string[] = []
    const internals = {
      metadata: {
        currentWindow: { label: 'main' },
        currentWebview: { windowLabel: 'main', label: 'main' },
      },
      invoke: (command: string) => {
        invoked.push(command)
        return Promise.resolve(0)
      },
      transformCallback: () => 1,
    }
    const before = Object.getOwnPropertyDescriptor(globalThis, 'window')
    Object.assign(globalThis, { window: { __TAURI_INTERNALS__: internals } })
    try {
      const android = tauriPlatform(capabilitiesOf(['notices']))
      const mac = tauriPlatform(capabilitiesOf(['notices', 'on-disk']))
      android.notices?.tell([])
      mac.notices?.tell([])
      expect(invoked).toContain('plugin:localix-phone|notices')
      expect(invoked).toContain('notices')
    } finally {
      if (before === undefined) Reflect.deleteProperty(globalThis, 'window')
      else Object.defineProperty(globalThis, 'window', before)
    }
  })
})

describe('the ground under the bars', () => {
  test('the Appearance the person fixed wins; System and none leave it to the system', () => {
    expect(isLight('light', false)).toBe(true)
    expect(isLight('dark', true)).toBe(false)
    expect(isLight('system', true)).toBe(true)
    expect(isLight('system', false)).toBe(false)
    expect(isLight(undefined, false)).toBe(false)
  })
})

/** A Mac's window as the page sees it: a scheme fixed on the window answers the page's media query
 *  in the system's place, until the window is let follow the system again. */
function macWindow(system: 'light' | 'dark') {
  const root = { dataset: {} as Record<string, string> }
  const now = { system, fixed: null as 'light' | 'dark' | null }
  const shown = () => now.fixed ?? now.system
  const hears: Record<'media' | 'attributes', (() => void) | null> = {
    media: null,
    attributes: null,
  }
  const change = (how: () => void) => {
    const before = shown()
    how()
    if (shown() !== before) hears.media?.()
  }
  const globals = {
    document: { documentElement: root },
    matchMedia: () => ({
      get matches() {
        return shown() === 'light'
      },
      addEventListener: (_: string, heard: () => void) => (hears.media = heard),
    }),
    MutationObserver: class {
      constructor(heard: () => void) {
        hears.attributes = heard
      }
      observe() {}
    },
  }
  const before = Object.keys(globals).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  )
  for (const [name, value] of Object.entries(globals))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  return {
    shown,
    look: (light: boolean, follows: boolean) =>
      change(() => (now.fixed = follows ? null : light ? 'light' : 'dark')),
    system: (to: 'light' | 'dark') => change(() => (now.system = to)),
    choose: (appearance: string) => {
      root.dataset['appearance'] = appearance
      hears.attributes?.()
    },
    restore: () => {
      for (const [name, was] of before) {
        if (was === undefined) Reflect.deleteProperty(globalThis, name)
        else Object.defineProperty(globalThis, name, was)
      }
    },
  }
}

describe("the window's look", () => {
  test('System after Light takes the dark system again, and hears it change', () => {
    const mac = macWindow('dark')
    try {
      const told: boolean[] = []
      followGround((light, follows) => {
        told.push(light)
        mac.look(light, follows)
      })
      mac.choose('light')
      expect(mac.shown()).toBe('light')
      mac.choose('system')
      expect(mac.shown()).toBe('dark')
      expect(told.at(-1)).toBe(false)
      mac.system('light')
      expect(mac.shown()).toBe('light')
      expect(told.at(-1)).toBe(true)
    } finally {
      mac.restore()
    }
  })
})

describe('the shell allows what the page asks of it', () => {
  test('each haptics command the page plays is allowed in Android and iOS capabilities', async () => {
    const { COMMANDS } = await import('../src/host/platform/tauri-haptics.ts')
    const phone = (await Bun.file(
      new URL('../src-tauri/capabilities/phone.json', import.meta.url),
    ).json()) as {
      readonly platforms: readonly string[]
      readonly permissions: readonly unknown[]
    }
    const ios = (await Bun.file(
      new URL('../src-tauri/capabilities/ios.json', import.meta.url),
    ).json()) as {
      readonly platforms: readonly string[]
      readonly permissions: readonly unknown[]
    }
    expect(phone.platforms).toEqual(['android'])
    expect(ios.platforms).toEqual(['iOS'])
    expect(ios.permissions).not.toContain('localix-phone:default')
    expect(ios.permissions).not.toContain('deep-link:default')
    for (const command of COMMANDS) {
      const permission = `haptics:allow-${command.replaceAll('_', '-')}`
      expect(phone.permissions).toContain(permission)
      expect(ios.permissions).toContain(permission)
    }
  })
})

describe('the page’s height', () => {
  test('under a finger follows the visual viewport, the keyboard taken off', () => {
    expect(viewportOf({ height: 500, offsetTop: 0 }, 800, true)).toEqual({
      height: 500,
      keyboard: 300,
    })
  })

  test('under a pointer is the window’s own, never a height that goes stale', () => {
    expect(viewportOf({ height: 600, offsetTop: 0 }, 800, false)).toEqual({
      height: null,
      keyboard: 0,
    })
  })
})
