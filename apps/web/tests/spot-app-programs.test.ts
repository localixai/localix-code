/**
 * The tool `app` in one chat: an agent's programs over the apps the person's Mac has. What one call has read the next one
 * knows; what the agent wants asked waits for their word; an app is worked in by its own name, and one that comes in front
 * takes the place of the one before it; and what the system shows over every app is a place of its own.
 */
import { afterEach, expect, test } from 'bun:test'

import { dropHandsAsk, followHandsAsks, handsAskNow, letMac } from '@localix-code/ui'

import type { SpotShell } from '../src/host/platform/tauri-spot.ts'
import type { AppUnder } from '../src/host/spot/app-known.ts'
import type { Places } from '../src/host/spot/app-programs.ts'
import { appPrograms } from '../src/host/spot/app-programs.ts'
import type { Asked } from './support/desk-shell.ts'
import { placesOf, redrawn, SAFARI, shell, treeOf } from './support/desk-shell.ts'

const CHAT = 's1'
afterEach(() => dropHandsAsk(CHAT))

type HandsAsk = NonNullable<ReturnType<typeof handsAskNow>>

/** The question that stands before the person, as soon as one does. */
const question = (): Promise<HandsAsk> =>
  new Promise((resolve) => {
    const look = () => {
      const ask = handsAskNow(CHAT)
      if (ask === null) return
      unfollow()
      resolve(ask)
    }
    const unfollow = followHandsAsks(look)
    look()
  })

/** The tool over that desk, a call of it by its program. */
function toolOver(port: SpotShell, places: Places = placesOf()) {
  const tool = appPrograms(port, CHAT, places)
  const run = (program: string, more: Asked = {}) => tool.call({ program, ...more })
  /** Runs what is to be asked about, and says no: the question's words, and what the agent is told. */
  const refused = async (program: string) => {
    const done = run(program)
    const { words } = await question()
    dropHandsAsk(CHAT)
    const { text, isError } = await done
    expect([isError, text.includes('the person said no')]).toEqual([true, true])
    return words
  }
  return { run, refused }
}

test('a control read in one call is asked about by its name in the next, and not pressed after a no', async () => {
  const at = shell()
  const { run, refused } = toolOver(at.port)
  expect((await run('look()')).text).toContain('button "Send" [e2]')
  const asked = await refused(`click('e2', { asks: 'Send it?' })`)
  expect(asked).toBe('Send it?\nPress “Send” in Safari')
  expect(at.of('act')).toEqual([])
})

test('a question is of the line it stands in, its own lines told apart from what is really done, and what is before it is done', async () => {
  const at = shell()
  const { refused } = toolOver(at.port)
  const asked = await refused(`fill('Name', 'Ada'); click('Send', { asks: 'Send\\nit?' })`)
  expect(asked).toBe('Send\u2028it?\nPress “Send” in Safari')
  expect(at.of('act').map(([, args]) => (args as Asked)['op'])).toEqual(['type'])
})

test('a thing a program has gone through is asked about by its name too', async () => {
  const at = shell()
  const { refused } = toolOver(at.port)
  const program = `for (const one of all('button')) if (one.name === 'Next') one.click({ asks: 'On?' })`
  expect(await refused(program)).toBe('On?\nPress “Next” in Safari')
  expect(at.of('act')).toEqual([])
})

test('a menu command that is not where it was looked for is offered from the others', async () => {
  const at = shell()
  const missed = await toolOver(at.port).run(`click('File › Print Preview')`)
  expect([missed.isError, missed.text.includes('"View › Print Preview"')]).toEqual([true, true])
  expect(at.of('press-command')).toEqual([])
})

test('an app’s own Back is pressed by its name, and a miss is an error', async () => {
  const at = shell()
  const { run } = toolOver(at.port)
  expect((await run(`click('back')`)).isError).toBe(false)
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e8', epoch: '1' }]])
  const forward = await run(`click('forward')`)
  expect([forward.isError, forward.text.includes('forward')]).toEqual([true, true])
  expect(at.of('act')).toHaveLength(1)
})

test('nothing is reached once the person has left the app', async () => {
  const at = shell()
  let app: AppUnder | null = SAFARI
  const places = placesOf(() => app)
  const { run } = toolOver(at.port, places)
  expect((await run('look()')).isError).toBe(false)
  app = null
  const before = at.asked.length
  for (const program of ['look()', `click('e2')`, 'shot()', `system.click('Clock')`]) {
    const { isError, text } = await run(program)
    expect([program, isError, text.includes('no app is open')]).toEqual([program, true, true])
  }
  expect(at.asked).toHaveLength(before)
})

test('a program under way does nothing more once they have left it', async () => {
  const at = shell()
  let app: AppUnder | null = SAFARI
  const port = {
    ...at.port,
    ask: (desk: number, what: string, args?: Asked) => {
      if (what === 'act') app = null
      return at.port.ask(desk, what, args)
    },
  } as SpotShell
  const places = placesOf(() => app)
  const done = await toolOver(port, places).run(`click('Next'); click('Send')`)
  expect([done.isError, done.text.includes('no app is open')]).toEqual([true, true])
  expect(at.of('act').map(([, args]) => (args as Asked)['ref'])).toEqual(['e3'])
})

test('a program knows what day it is', async () => {
  const { run } = toolOver(shell().port)
  const { text } = await run(
    'const now = new Date(); print(now.getFullYear(), now.getMonth(), Date.now() - now < 1000)',
  )
  const today = new Date()
  expect(text).toEndWith(`${today.getFullYear()} ${today.getMonth()} true`)
})

test('a call that is said to be the last is carried out as any other', async () => {
  const [one, other] = [shell(), shell()]
  const plain = await toolOver(one.port).run(`click('Next')`)
  expect(await toolOver(other.port).run(`click('Next')`, { last: true })).toEqual(plain)
  expect(plain.isError).toBe(false)
  expect(other.of('act')).toEqual(one.of('act'))
  expect(other.of('act')).toHaveLength(1)
})

test('a picture is of the window alone, and a place in it is one to press', async () => {
  const at = shell([{ ref: 'e2', role: 'button', name: 'Send' }])
  const { run } = toolOver(at.port)
  const done = await run('shot()')
  expect(done.images).toEqual([{ mimeType: 'image/jpeg', data: 'AA==' }])
  expect(at.of('picture')).toEqual([['picture', { place: 'app' }]])
  expect((await run(`click('at 30,40')`)).isError).toBe(false)
  expect(at.of('act')).toEqual([['act', { op: 'click', ref: 'e2', epoch: '1' }]])
})

test('in the system’s own place an icon opens with no question, and a press is as in any app', async () => {
  const at = shell()
  const { run, refused } = toolOver(at.port)
  expect((await run('system.look()')).text).toContain('toolbar "Menu bar": Clock')
  expect((await run(`system.click('Clock')`)).isError).toBe(false)
  // The system's own question too: whether to answer it is the agent's to judge, and the mode's.
  expect((await run(`system.click('e2')`)).isError).toBe(false)
  expect(handsAskNow(CHAT)).toBeNull()
  const refs = () => at.of('act').map(([, args]) => (args as Asked)['ref'])
  expect(refs()).toEqual(['e1', 'e2'])
  const asked = await refused(`system.click('Clear All', { asks: 'Clear them?' })`)
  expect(asked).toBe('Clear them?\nPress “Clear All” in macOS')
  expect(refs()).toEqual(['e1', 'e2'])
})

test('keys go to the system’s own place, and wait for the person where they are asked', async () => {
  const at = shell()
  const { run, refused } = toolOver(at.port)
  expect((await run(`system.press('Escape')`)).isError).toBe(false)
  const [first] = at.of('keys')
  expect(first?.[1]).toMatchObject({ keys: ['Escape'], place: 'system' })
  await refused(`system.press('Return', { asks: 'Close it?' })`)
  expect(at.of('keys')).toHaveLength(1)
})

test('the system’s own place has no place of a picture, and none of the app’s menu', async () => {
  const at = shell()
  const { run } = toolOver(at.port)
  const shot = await run('system.shot()')
  expect(shot.images).toHaveLength(1)
  expect(at.of('picture')).toEqual([['picture', { place: 'system' }]])
  const place = await run(`system.click('at 640,380')`)
  expect([place.isError, place.text.includes('a place is of the app’s picture')]).toEqual([
    true,
    true,
  ])
  const menu = await run(`system.click('File › Print…')`)
  expect([menu.isError, menu.text.includes('the app’s own menu')]).toEqual([true, true])
  expect([at.of('act'), at.of('press-command')]).toEqual([[], []])
})

test('the pointer rests at an edge of the screen, in the system’s own place alone', async () => {
  const at = shell()
  const { run } = toolOver(at.port)
  expect((await run(`system.hover('bottom')`)).isError).toBe(false)
  expect((await run(`system.hover('bottom right')`)).isError).toBe(false)
  const rested = at.of('act').map(([, args]) => args)
  expect(rested).toMatchObject([
    { op: 'hover', value: 'bottom', place: 'system' },
    { op: 'hover', value: 'bottom right', place: 'system' },
  ])
  const pressed = await run(`system.click('top right')`)
  expect([pressed.isError, pressed.text.includes('only rests')]).toEqual([true, true])
  const inApp = await run(`hover('bottom')`)
  expect([inApp.isError, inApp.text.includes('no control is named "bottom"')]).toEqual([true, true])
  expect(at.of('act')).toHaveLength(2)
})

test('a panel that shuts as the person answers is opened again, and the control pressed in it', async () => {
  const at = redrawn('system')
  const { run } = toolOver(at.port)
  await run('system.look()')
  await run(`system.click('e9')`)
  const sent = run(`system.click('Send', { asks: 'Send it?' })`)
  const ask = await question()
  at.shuts()
  // A press on the question as it comes up is not meant for it.
  await Bun.sleep(700)
  ask.allow()
  expect((await sent).isError).toBe(false)
  expect(at.acts()).toEqual(['e9', 'e21', 'e9', 'e21'])
})

test('a ref of the system’s own place drawn anew since is the control of that name', async () => {
  const at = redrawn('system')
  const { run } = toolOver(at.port)
  await run('system.look()')
  at.now.look = 2
  expect((await run(`system.click('e9')`)).isError).toBe(false)
  expect(at.acts()).toEqual(['e9', 'e9'])
})

const NOTES: AppUnder = { desk: 2, name: 'Notes', settings: false }

/** A desk of two apps, each with one button of its name. `comes`: what a press in Safari brings in front. */
function desks(comes: string | null = null) {
  const apps = [SAFARI]
  const did: string[] = []
  const moved: number[] = []
  let front = 'Safari'
  const nameOf = (desk: number) => (desk === NOTES.desk ? NOTES.name : front)
  const ask = async (desk: number, what: string, args: Asked = {}): Promise<unknown> => {
    if (what === 'act') {
      did.push(`${desk} ${String(args['ref'])}`)
      if (desk === SAFARI.desk && comes !== null) front = comes
      return { app: { id: '', name: nameOf(desk) } }
    }
    if (what !== 'outline') return { shown: true, ms: 0 }
    const name = nameOf(desk)
    const seen = { epoch: '1.1', elements: [{ ref: 'e1', role: 'button', name: `Of ${name}` }] }
    if (args['tree'] === true) return treeOf(seen)
    return { ...seen, title: name, url: '', outline: `- button "Of ${name}" [ref=e1]` }
  }
  const tool = toolOver({ ask, warn: () => undefined } as unknown as SpotShell, {
    under: () => apps,
    go: async (app) => {
      const to = [SAFARI, NOTES].find(({ name }) => app.toLowerCase().endsWith(name.toLowerCase()))
      if (to === undefined) throw new Error(`no app is called ${app}`)
      apps.splice(0, apps.length, ...apps.filter((one) => one !== to), to)
      return to
    },
    moved: async (desk) => {
      moved.push(desk)
      apps[0] = { ...SAFARI, name: front }
    },
  })
  return { ...tool, did, moved }
}

test('an app is opened by its name, and what is done next is done there, in the next call too', async () => {
  const at = desks()
  expect((await at.run(`open('notes'); look()`)).text).toContain('Of Notes')
  await at.run(`click('Of Notes')`)
  expect(at.did).toEqual(['2 e1'])
})

test('the app before is still reached by what `open` answered, in the next call too', async () => {
  const at = desks()
  const first = `const safari = open('Safari'); open('notes'); safari.click('Of Safari'); click('Of Notes')`
  expect((await at.run(first)).isError).toBe(false)
  expect(at.did).toEqual(['1 e1', '2 e1'])
  await at.run(`safari.click('Of Safari')`)
  expect(at.did).toEqual(['1 e1', '2 e1', '1 e1'])
})

test('an app asked for by another name of its goes by its own', async () => {
  const at = desks()
  const named = await at.run(`const notes = open('My Notes'); notes.click('Of Notes'); notes.name`)
  expect(named.text.split('\n').at(-1)).toBe('Notes')
  expect(at.did).toEqual(['2 e1'])
})

test('one that is not there is an error, and the chat stays where it is', async () => {
  const at = desks()
  const missed = await at.run(`open('Mail')`)
  expect([missed.isError, missed.text.includes('no app is called Mail')]).toEqual([true, true])
  await at.run(`click('Of Safari')`)
  expect(at.did).toEqual(['1 e1'])
})

test('what comes in front by a press is the one worked in from then on, by its own name', async () => {
  const at = desks('Preview')
  const done = await at.run(`click('Of Safari'); click('Of Preview'); look()`)
  expect([done.isError, done.text.includes('button "Of Preview" [e1]')]).toEqual([false, true])
  expect(at.moved).toEqual([1])
  expect(at.did).toEqual(['1 e1', '1 e1'])
})

test('what was read of an app is known by its new name', async () => {
  const at = desks('Preview')
  await at.run('look()')
  const asked = await at.refused(`click('Of Safari'); click('e1', { asks: 'Sure?' })`)
  expect(asked).toBe('Sure?\nPress “Of Safari” in Preview')
  expect(at.did).toEqual(['1 e1'])
})

test('a program at work ends as the person takes the apps from its chat', async () => {
  const at = shell()
  const { run } = toolOver(at.port)
  letMac(CHAT, true)
  const done = run(`sleep(0.2); click('Send')`)
  letMac(CHAT, false)
  const { text, isError } = await done
  expect([isError, text.includes('no more')]).toEqual([true, true])
  expect(at.of('act')).toEqual([])
  letMac(CHAT, true)
})
