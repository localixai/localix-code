/**
 * A control that has gone from under an act: a panel of the menu bar that shut as the person answered,
 * a window they opened anew since it was read. The act is done on what stands for it now, or not at all.
 */
import { expect, test } from 'bun:test'

import { handsAskNow } from '@localix-code/ui'

import type { SpotShell } from '../src/host/platform/tauri-spot.ts'
import { nothingKnown } from '../src/host/spot/app-known.ts'
import { appPage } from '../src/host/spot/app-page.ts'
import { appWindow } from '../src/host/spot/app-window.ts'
import { systemPage } from '../src/host/spot/system-page.ts'
import { placesOf, SAFARI } from './support/desk-shell.ts'

type Asked = Readonly<Record<string, unknown>>

/** A desk whose controls go: what it told of last is all that can be acted on. */
function redrawn(place: 'app' | 'system') {
  const asked: (readonly [string, Asked])[] = []
  const now = { look: 1, elements: [] as readonly Asked[], away: false }
  const icon = { ref: 'e9', role: 'icon', name: 'Clock' }
  const panel = [
    { ref: 'e20', role: 'slider', name: 'volume' },
    { ref: 'e21', role: 'button', name: 'Send' },
    { ref: 'e22', role: 'button', name: 'Next' },
  ]
  const ask = async (_desk: number, what: string, args: Asked = {}): Promise<unknown> => {
    asked.push([what, args])
    if (what === 'outline') {
      const elements = [...now.elements, ...(place === 'system' ? [icon] : [])]
      return { epoch: `${now.look}.1`, title: '', url: 'app://x', outline: '- text "x"', elements }
    }
    if (what !== 'act') return { shown: false, ms: 0 }
    if (now.away && args['quiet'] !== false) throw new Error('away: the person is in another app')
    if (args['epoch'] !== `${now.look}.1`) throw new Error('stale: another outline now')
    if (args['ref'] === 'e9') return ((now.elements = panel), {})
    if (!now.elements.some(({ ref }) => ref === args['ref'])) throw new Error('stale: it is gone')
    return {}
  }
  const shuts = () => (now.elements = [])
  const acts = () => asked.filter(([what]) => what === 'act').map(([, args]) => args['ref'])
  return { port: { ask } as unknown as SpotShell, now, panel, shuts, acts }
}

test('a panel that shuts as the person answers is opened again, and the control pressed in it', async () => {
  const at = redrawn('system')
  const tools = appWindow(at.port, 's1', placesOf())
  const system = (input: Asked) => tools.call({ tab: 'system', ...input })
  await system({ action: 'interact' })
  await system({ action: 'interact', click: 'e9' })
  const sent = system({ action: 'interact', click: 'Send', asks: 'Send it?' })
  while (handsAskNow('s1') === null) await Promise.resolve()
  at.shuts()
  // A press on the question as it comes up is not meant for it.
  await Bun.sleep(700)
  handsAskNow('s1')?.allow()
  expect((await sent).text).toContain('Clicked "Send" (e21).')
  expect(at.acts()).toEqual(['e9', 'e21', 'e9', 'e21'])
})

test('a ref of a window that was opened anew since is the control of that name', async () => {
  const at = redrawn('system')
  const tools = appWindow(at.port, 's1', placesOf())
  await tools.call({ action: 'interact', tab: 'system' })
  at.now.look = 2
  const done = await tools.call({ action: 'steps', tab: 'system', steps: ['click e9'] })
  expect(done.text).toContain('system: Clicked e9.')
  // In the app too, but for what they agreed to: another window of it may have a button of that name.
  const app = redrawn('app')
  app.now.elements = app.panel
  const mail = appPage(app.port, SAFARI, () => Promise.resolve(true), nothingKnown())
  await mail.snapshot()
  app.now.look = 2
  await mail.act({ op: 'click', ref: 'e22', epoch: '1.1' })
  mail.asks?.('Send it?')
  expect(mail.act({ op: 'click', ref: 'e21', epoch: '1.1' })).rejects.toThrow('stale')
})

test('over another app of the person’s a panel opens once they have said so', async () => {
  const at = redrawn('system')
  at.now.away = true
  const words: string[] = []
  const over = (yes: boolean) =>
    systemPage(
      at.port,
      SAFARI,
      (asked) => (words.push(asked), Promise.resolve(yes)),
      nothingKnown(),
    )
  const press = async (yes: boolean) => {
    const system = over(yes)
    await system.snapshot()
    return system.act({ op: 'click', ref: 'e9', epoch: '1.1' })
  }
  expect(press(false)).rejects.toThrow('the person said no')
  expect(await press(true)).toEqual({})
  expect(words).toEqual(Array(2).fill('Open “Clock” here?'))
})

const send = (of: string) => ({ ref: 'e21', role: 'button', name: 'Send', of })

test('one agreed to for a row is not pressed in another that has the same button', async () => {
  const at = redrawn('app')
  at.now.elements = [send('Ada'), { ...send('Bob'), ref: 'e22' }]
  const mail = appPage(
    at.port,
    SAFARI,
    () => {
      // Ada's row has gone meanwhile, and Bob's stands alone.
      at.now.elements = [{ ...send('Bob'), ref: 'e30' }]
      return Promise.resolve(true)
    },
    nothingKnown(),
  )
  await mail.snapshot()
  mail.asks?.('Send it?')
  expect(mail.act({ op: 'click', ref: 'e21', epoch: '1.1' })).rejects.toThrow('stale')
  await Bun.sleep(1700)
  expect(at.acts()).toEqual(['e21'])
})

const field = (ref: string) => ({ ref, role: 'searchbox', name: '' })

test('a field with no name is found again by what it is and which of them it was', async () => {
  const at = redrawn('app')
  const press = async (before: readonly Asked[], after: readonly Asked[]) => {
    at.now.elements = before
    at.now.look = 1
    const app = appPage(at.port, SAFARI, () => Promise.resolve(true), nothingKnown())
    await app.snapshot()
    at.now.elements = after
    at.now.look = 2
    return app.act({ op: 'type', ref: 'e2', epoch: '1.1', value: 'x' })
  }
  await press([field('e2')], [field('e7')])
  await press([field('e1'), field('e2')], [field('e5'), field('e6')])
  expect(at.acts().filter((ref) => ref !== 'e2')).toEqual(['e7', 'e6'])
  // There are more of them now, and nobody knows which it is.
  expect(press([field('e2')], [field('e5'), field('e6')])).rejects.toThrow('stale')
})
