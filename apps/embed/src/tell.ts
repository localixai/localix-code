/** What the app is told of the chat and the account, worked out from the page's state. */
import type { OptionView, Route, TurnState, ViewState } from '@localix-code/contracts'

import { modeLook, valueName } from '@localix-code/ui'

import type { Account, FromPage } from './protocol.ts'

type Told = Extract<FromPage, { readonly type: 'chat' }>

/** The mode among the options, by the name the agent gives it. */
function modeOf(options: readonly OptionView[]): Told['mode'] {
  const option = options.find((each) => each.category === 'mode')
  if (option === undefined || typeof option.value !== 'string') return null
  const name = valueName(option) ?? option.value
  return { name, unasked: modeLook(option.value, name).danger }
}

/** Whether the agent works, or waits for the person, which goes first. */
function stateOf(turn: TurnState, asks: number): Told['state'] {
  if (asks > 0 || turn === 'waiting') return 'asking'
  return turn === 'idle' ? 'idle' : 'working'
}

/** The chat in sight and whether its agent works or waits for the person. */
export function chatOf(view: ViewState, route: Route): Told {
  const mode = modeOf(view.draft.options)
  if (!('session' in route)) return { type: 'chat', chat: null, title: null, state: 'idle', mode }
  const open = view.open[route.session]
  const row = view.sessions.find((session) => session.id === route.session)
  const listed = { title: row?.title ?? null, state: stateOf(row?.turn ?? 'idle', 0), mode }
  const told = open && {
    title: open.title || listed.title,
    state: stateOf(open.turn.state, open.asks.length),
    mode: modeOf(open.options),
  }
  return { type: 'chat', chat: route.session, ...(told ?? listed) }
}

export function accountOf({ account }: ViewState): Account {
  const { state, email, name, problem } = account
  return { state, email, name, problem }
}

/** Sends `message` only when it says something new. */
export function changes<T extends object>(send: (message: T) => void): (message: T) => void {
  let last = ''
  return (message) => {
    const now = JSON.stringify(message)
    if (now === last) return
    last = now
    send(message)
  }
}
