/**
 * The page's platforms (TERM-120): what the shell says it has and the fields that follow, what
 * one press of Android's Back does, and which ground the window is told.
 */
import { describe, expect, test } from 'bun:test'

import { browserPlatform } from '../src/host/platform/browser.ts'
import { capabilitiesOf } from '../src/host/platform/shell.ts'
import { tauriPlatform } from '../src/host/platform/tauri.ts'
import { onBack } from '../src/host/platform/tauri-back.ts'
import { isLight, viewportOf } from '../src/host/platform/tauri-ground.ts'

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
    const { newWindow, resume, links, ground, notices, ...rest } = browserPlatform
    expect(Object.values(rest).every((one) => one === null)).toBe(true)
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

/** What one press of Back does with something open over the page or not. */
const press = (open: boolean, canGoBack: boolean) => {
  const done: string[] = []
  onBack(
    {
      closeTop: () => {
        if (open) done.push('close')
        return open
      },
      historyBack: () => done.push('history'),
      toBack: () => done.push('behind'),
    },
    canGoBack,
  )
  return done
}

describe('Back on Android', () => {
  test('shuts what is open over the page first', () => {
    expect(press(true, true)).toEqual(['close'])
  })

  test('else steps back in the page, else puts the app behind the others, never closing it', () => {
    expect(press(false, true)).toEqual(['history'])
    expect(press(false, false)).toEqual(['behind'])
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
