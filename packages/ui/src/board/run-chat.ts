/**
 * A card run in a chat: a new chat of the person's in the project, on the new chat's agent, whose
 * first message is the card's chip; once localixd has made the chat (the `launch` answer, and the
 * route to it), the task is given that chat (`task.chat`), so every device sees which chat works
 * it. A card waiting in Backlog or Todo goes into Doing as it starts, since it is being worked. A
 * card with a chat opens it.
 */
import type { SessionId, TaskView } from '@localix-code/contracts'

import type { PageStore } from '../page/store.ts'
import { newPromptKey } from '../lib/prompt-key.ts'
import { chatOf } from '../workspace/route.ts'
import { waiting } from './card-facts.ts'
import { operationOf, runParts } from './lanes.ts'

/** The chat the route shows, once it shows one. */
const routedChat = (store: PageStore): SessionId | null =>
  chatOf(store.snapshot().route) as SessionId | null

/** Gives `task` the chat the route moves to after the launch `key` went well. */
function attachOnLaunch(store: PageStore, task: TaskView, key: string): void {
  const attach = (chat: SessionId) =>
    store.host.post({ type: 'task.chat', operation: operationOf(), task: task.id, chat })
  const before = routedChat(store)
  const stop = store.host.listen((signal) => {
    const { type } = signal
    if (type !== 'launch' || signal.key !== key) return
    stop()
    if (signal.error !== null) return
    const now = routedChat(store)
    if (now !== null && now !== before) return attach(now)
    // The route to the new chat may come after its launch: the first one that moves is it.
    const unsubscribe = store.subscribe(() => {
      const moved = routedChat(store)
      if (moved === null || moved === before) return
      unsubscribe()
      attach(moved)
    })
  })
}

/** Runs `task` in a new chat in `folder` (`toDoing` moving a waiting one), or opens its chat. */
export function runInChat(
  store: PageStore,
  task: TaskView,
  folder: string,
  toDoing: () => void,
): void {
  if (task.chat !== null) {
    store.host.post({ type: 'task.openChat', task: task.id })
    return
  }
  if (waiting(task)) toDoing()
  const key = newPromptKey()
  attachOnLaunch(store, task, key)
  store.host.post({
    type: 'session.new',
    harness: null,
    cwd: folder,
    prompt: { key, parts: runParts(task) },
    model: null,
  })
}
