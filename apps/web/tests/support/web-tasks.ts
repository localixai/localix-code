/**
 * What the rig's task tests do with the web's host and the machine (TERM-118 E6): a page's
 * intent, what the page has seen (drawn from its view, `apps/web/tests/support/web-entry.ts`), a
 * wait on it that says what was seen when it fails, a read of the task open, a device joined as a
 * person joins one, and the machine's own client, files, Git and `access.toml`.
 */
import type { Browser, Page } from '@playwright/test'
import { expect } from '@playwright/test'

import { ended, kept, requested, shownCode } from './enrolment.ts'
import type { RelayRig } from './relay-rig.ts'
import { withRelay } from './relay.ts'

interface SessionSeen {
  items: number
  open: string
  turn: { state: string }
  asks: string[]
  texts: string[]
  /** The person's messages in the transcript, in order. */
  said: string[]
  /** What waits in the chat's queue, in order, and why the queue stands. */
  queue: { key: string; words: string; state: string }[]
  held: string | null
}

export interface Seen {
  phases: string[]
  back: string[]
  /** The chats the list has. */
  chats: string[]
  tasks: Record<string, { title: string; revision: number }>
  taskViews: Record<string, { links: unknown[]; chat: string | null; title: string }>
  taskStatus: {
    opened: { task: string; epoch: number; resource: { kind: string } | null } | null
    problem: string | null
    listings: { phase: string }[]
  } | null
  sessions: Record<string, SessionSeen>
  shown: { at: string; id: string | null; text: string } | null
}

type Web = {
  webOpen: (rig: unknown) => boolean
  webSeen: (machine?: string) => Seen | null
  webAct: (intent: unknown, machine?: string) => void
  webRead: (task: string, link: unknown, epoch: number) => Promise<unknown>
}

export const act = (page: Page, intent: Record<string, unknown>, machine?: string) =>
  page.evaluate(([given, to]) => (globalThis as unknown as Web).webAct(given, to), [
    intent,
    machine,
  ] as const)

export const seen = async (page: Page, machine?: string): Promise<Seen> =>
  (await page.evaluate((to) => (globalThis as unknown as Web).webSeen(to), machine)) as Seen

/** Waits until what the page has seen passes `check`; failing, says what it had seen. */
export async function until(
  page: Page,
  check: (now: Seen) => boolean,
  machine?: string,
): Promise<void> {
  try {
    await expect.poll(async () => check(await seen(page, machine)), { timeout: 60_000 }).toBe(true)
  } catch (error) {
    const now = JSON.stringify(await seen(page, machine)).slice(0, 6000)
    throw new Error(`${String(error)}\nthe page had seen: ${now}`, { cause: error })
  }
}

export const read = (page: Page, task: string, link: unknown, epoch: number) =>
  page.evaluate(([t, l, e]) => (globalThis as unknown as Web).webRead(t, l, e), [
    task,
    link,
    epoch,
  ] as const)

/** The page opens the rig's machine (or `to`) through the web's host, and waits until it is ready. */
export async function webOpen(page: Page, rig: RelayRig, to?: string): Promise<void> {
  await page.evaluate(
    (ready) => (globalThis as unknown as Web).webOpen(ready),
    to === undefined ? rig.ready : { ...(rig.ready as object), to },
  )
  await until(page, (now) => now.phases.at(-1) === 'ready', to)
}

/** The page's device joins the account as a person joins one: its id. */
export async function joined(page: Page, rig: RelayRig): Promise<string> {
  await withRelay(page, ['relay', 'web'])
  await requested(page, rig)
  await rig.ask({ approve: await shownCode(page) })
  expect(await ended(page)).toMatchObject({ ended: 'joined' })
  return ((await kept(page, rig)) as { id: string }).id
}

/** A new device in a browser of its own (its own storage), joined; closed as the rig stops. */
export async function newDevice(browser: Browser, rig: RelayRig) {
  const context = await browser.newContext()
  rig.endsWith(() => context.close())
  const page = await context.newPage()
  return { context, page, id: await joined(page, rig) }
}

/**
 * `access.toml` naming each device with its profile, and a shell where `shell` says: a shell is
 * no profile's, so the person allows it to a device by name, as they would by hand.
 */
export const grants = (devices: readonly { id: string; profile: string; shell: boolean }[]) =>
  devices
    .map(
      (device) =>
        `[devices.${device.id}]\nprofile = "${device.profile}"\n${device.shell ? 'allow = ["terminals.shell"]\n' : ''}`,
    )
    .join('\n')

/** The machine's own client and the person's hands on it. */
export function onMachine(rig: RelayRig) {
  const local = async (command: Record<string, unknown>) => {
    const [name] = Object.keys(command)
    return (await rig.ask(command))[name ?? ''] as Record<string, unknown>
  }
  return {
    local,
    call: (method: string, params: unknown) => local({ call: { method, params } }),
    git: (...args: string[]) => local({ git: { root: 'alpha', args } }),
    write: (path: string, text: string) => local({ writeFile: { root: 'alpha', path, text } }),
    open: async (folder: string) =>
      ((await local({ openProject: folder }))['project'] as { path: string }).path,
  }
}
