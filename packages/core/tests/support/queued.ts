/** A chat with a queue for the client's tests: what is written in it, and what the person sees. */
import type { PromptPart } from '@localix-code/contracts'
import { promptKey } from '@localix-code/contracts'

import { DaemonQueue } from './daemon-queue.ts'
import { Driver, must, plain, SID } from './driver.ts'
import { PAGE_RESULT } from './fixtures.ts'

export const text = (value: string) => [{ kind: 'text' as const, text: value }]
export const key = (raw: string) => must(promptKey(raw))

export function opened(): Driver {
  const driver = new Driver().ready()
  driver.intent({ type: 'session.open', id: SID })
  driver.answer('session/resume', PAGE_RESULT)
  return driver
}

export const write = (driver: Driver, raw: string, parts: readonly PromptPart[] = text(raw)) =>
  driver.intent({ type: 'prompt', session: SID, key: key(raw), parts })

/** A running turn for `a`, with `rest` queued behind it. */
export function queued(...rest: string[]): { driver: Driver; daemon: DaemonQueue } {
  const driver = opened()
  const daemon = new DaemonQueue(driver)
  for (const raw of ['a', ...rest]) {
    write(driver, raw)
    daemon.run()
  }
  return { driver, daemon }
}

export const chat = (driver: Driver) => must(driver.view.open[SID])
export const queueOf = (driver: Driver) =>
  plain(chat(driver).queue.map((prompt) => String(prompt.key)))
export const statesOf = (driver: Driver) => chat(driver).queue.map((prompt) => prompt.state)
/** The person's messages in the transcript that this client sent, each with where it stands. */
export const said = (driver: Driver) =>
  chat(driver).items.flatMap((item) =>
    'echo' in item && item.id !== 'lxd1-m3' ? [`${item.id} ${item.echo}`] : [],
  )
/** What came back into the field. */
export const back = (driver: Driver) =>
  driver.effects.flatMap((effect) =>
    'message' in effect && effect.message.type === 'insert' ? [effect.message] : [],
  )
