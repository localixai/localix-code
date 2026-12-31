/**
 * A control that has gone from under an act: a panel of the menu bar that shut as the person answered,
 * a window they opened anew since it was read. The act is done on what stands for it now, or not at all.
 */
import { expect, test } from 'bun:test'

import { nothingKnown } from '../src/host/spot/app-known.ts'
import { appPage } from '../src/host/spot/app-page.ts'
import { systemPage } from '../src/host/spot/system-page.ts'
import type { Asked } from './support/desk-shell.ts'
import { redrawn, SAFARI } from './support/desk-shell.ts'

test('a ref of a window that was opened anew since is the control of that name', async () => {
  const app = redrawn('app')
  app.now.elements = app.panel
  const mail = appPage(app.port, SAFARI, () => Promise.resolve(true), nothingKnown())
  await mail.snapshot()
  app.now.look = 2
  await mail.act({ op: 'click', ref: 'e22', epoch: '1.1' })
  // But for what they agreed to: another window of it may have a button of that name.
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
