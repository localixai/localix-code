/**
 * The page's platforms (TERM-120): what the shell says it has and the fields that follow, what
 * one press of Android's Back does, and which ground the window is told.
 */
import { describe, expect, test } from 'bun:test'

import { browserPlatform } from '../src/host/platform/browser.ts'
import { capabilitiesOf } from '../src/host/platform/shell.ts'
import { tauriPlatform } from '../src/host/platform/tauri.ts'
import { onBack } from '../src/host/platform/tauri-back.ts'
import { isLight } from '../src/host/platform/tauri-ground.ts'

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
    expect(desk.links).not.toBeNull()
    expect(desk.haptics).toBeNull()
    expect(desk.backKey).toBeNull()
    expect(desk.ground).toBeNull()
    const phone = tauriPlatform(capabilitiesOf(['links', 'haptics', 'back-key', 'ground']))
    expect(phone.haptics).not.toBeNull()
    expect(phone.backKey).not.toBeNull()
    expect(desk.updates).toBeNull()
    expect(tauriPlatform(capabilitiesOf(['updates'])).updates).not.toBeNull()
  })

  test('a browser has no window around the page, only new windows of its own', () => {
    const { newWindow, ...rest } = browserPlatform
    expect(Object.values(rest).every((one) => one === null)).toBe(true)
    expect(newWindow).not.toBeNull()
    expect(tauriPlatform(capabilitiesOf([])).newWindow).toBeNull()
    expect(tauriPlatform(capabilitiesOf(['windows'])).newWindow).not.toBeNull()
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
  test('each haptics command the page plays is allowed in the phone capability', async () => {
    const { COMMANDS } = await import('../src/host/platform/tauri-haptics.ts')
    const phone = (await Bun.file(
      new URL('../src-tauri/capabilities/phone.json', import.meta.url),
    ).json()) as { readonly permissions: readonly unknown[] }
    for (const command of COMMANDS)
      expect(phone.permissions).toContain(`haptics:allow-${command.replaceAll('_', '-')}`)
  })
})
