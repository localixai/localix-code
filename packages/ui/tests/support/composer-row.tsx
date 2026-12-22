/**
 * The composer's row drawn alone for its tests (`agent-options.test.tsx`, `agent-remote.test.tsx`):
 * a chat whose agent reports a mode, a model and its own settings as a real harness does, the
 * window on a computer it runs (Remote Access shown), and readers of what the row and its menu say.
 */
import { act, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import type {
  Intent,
  OptionView,
  RemoteAccessView,
  SessionId,
  SessionView,
  ViewState,
} from '@localix-code/contracts'
import { EMPTY_STATE } from '@localix-code/view'

import { Toolbar } from '../../src/composer/toolbar.tsx'
import { HostProvider } from '../../src/host.tsx'
import type { UiHost } from '../../src/host.tsx'
import type { MachinesSlot } from '../../src/machines/machine-list.ts'
import { RemoteAccessProvider, remoteIn } from '../../src/machines/remote-access.tsx'
import { SlotsProvider } from '../../src/slots.tsx'

export const SESSION = 'chat-1' as SessionId

const value = (v: string, name: string, description: string | null = null) => ({
  value: v,
  name,
  description,
  provider: null,
})

interface Select {
  readonly id: string
  readonly name: string
  readonly category: string | null
  readonly now: string
  readonly values: readonly ReturnType<typeof value>[]
}

const select = ({ id, name, category, now, values }: Select): OptionView => ({
  kind: 'select',
  id,
  name,
  category,
  value: now,
  choices: { groups: [{ id: null, name: null, values }] },
})

const MODES = [
  value('default', 'Ask first', 'Asks before each edit and command'),
  value('acceptEdits', 'Accept edits', 'Edits files on its own, asks before commands'),
  value('plan', 'Plan', 'Reads and proposes a plan, changes nothing'),
  value('auto', 'Auto', 'Decides alone, stops for anything risky'),
  value('bypassPermissions', 'Full access', 'Never asks: edits and runs anything'),
]

/** A chat's options as an agent reports them: the mode, the model, then its own settings. */
export function optionsOf(mode: string, few = false): readonly OptionView[] {
  const model = select({
    id: 'model',
    name: 'Model',
    category: 'model',
    now: 'sonnet',
    values: [value('sonnet', 'Claude Sonnet 5.5')],
  })
  const own: OptionView[] = few
    ? []
    : [
        select({
          id: 'effort',
          name: 'Effort',
          category: 'thought_level',
          now: 'high',
          values: [value('low', 'Low'), value('high', 'High')],
        }),
        { kind: 'boolean', id: 'fast', name: 'Fast mode', category: null, value: false },
        { kind: 'boolean', id: 'ultracode', name: 'Ultracode', category: null, value: true },
        select({
          id: 'agent',
          name: 'Agent',
          category: null,
          now: 'default',
          values: [value('default', 'Default')],
        }),
      ]
  return [
    select({ id: 'mode', name: 'Mode', category: 'mode', now: mode, values: MODES }),
    model,
    ...own,
  ]
}

function sessionOf(options: readonly OptionView[]): SessionView {
  return {
    id: SESSION,
    title: '',
    cwd: '/work/app',
    harness: null,
    open: 'live',
    turn: { state: 'idle', since: null, stopReason: null },
    items: [],
    asks: [],
    options,
    commands: [],
    plan: [],
    usage: null,
    history: 'complete',
    queue: [],
    queueHeld: false,
    suggestions: [],
    subagents: [],
    background: [],
  }
}

type Account = 'signedIn' | 'signedOut'

function stateOf(remote: RemoteAccessView | null, account: Account): ViewState {
  return {
    ...EMPTY_STATE,
    connection: { ...EMPTY_STATE.connection, phase: 'ready' },
    account: { ...EMPTY_STATE.account, state: account, remote },
  }
}

const THIS: MachinesSlot = {
  list: [{ id: 'm', name: 'Studio', detail: '', way: 'this' }],
  current: 'm',
  pick: () => undefined,
  opensAt: 'http://localhost:8787/code',
}

const none = () => undefined

function LiveRow({ options }: { readonly options: readonly OptionView[] }) {
  const [open, setOpen] = useState(false)
  return (
    <Toolbar
      session={sessionOf(options)}
      harnesses={[]}
      settings={EMPTY_STATE.settings}
      stop={false}
      ready={false}
      queues={false}
      sent={0}
      press={none}
      mention={none}
      command={none}
      modelOpen={open}
      setModelOpen={setOpen}
      restore={none}
    />
  )
}

export function row(options: readonly OptionView[]): ReactNode {
  return <LiveRow options={options} />
}

export function draw(
  document: Document,
  node: ReactNode,
  remote: RemoteAccessView | null = { on: false, link: 'offline' },
  account: Account = 'signedIn',
) {
  const posted: Intent[] = []
  const host = new Proxy({} as UiHost, {
    get: (_target, key) =>
      key === 'post'
        ? (intent: Intent) => {
            // Opening the unified model sheet refreshes agents in the background.
            if (intent.type !== 'agents.refresh') posted.push(intent)
          }
        : () => undefined,
  })
  const element = document.createElement('div')
  document.body.append(element)
  const root = createRoot(element)
  act(() =>
    root.render(
      <HostProvider value={host}>
        <SlotsProvider value={{ machines: THIS }}>
          <RemoteAccessProvider value={remoteIn(stateOf(remote, account).account, 'ready', THIS)}>
            {node}
          </RemoteAccessProvider>
        </SlotsProvider>
      </HostProvider>,
    ),
  )
  const done = () => {
    act(() => root.unmount())
    element.remove()
    document.body.innerHTML = ''
  }
  return { element, posted, done }
}

export const foot = (element: {
  querySelectorAll: Element['querySelectorAll']
}): HTMLButtonElement[] =>
  Array.from(element.querySelectorAll('.lx-composer-foot button')).filter(
    (one) => one.closest('.lx-pickers-measure') === null,
  ) as unknown as HTMLButtonElement[]

export const control = (element: {
  querySelectorAll: Element['querySelectorAll']
}): HTMLButtonElement => {
  const found = foot(element).find(
    (one) =>
      one.getAttribute('aria-label')?.startsWith('Model: ') ||
      one.getAttribute('aria-label')?.startsWith('Set how the agent works'),
  )
  if (found === undefined) throw new Error('no control for model and agent options')
  return found
}

const OPTIONS = '.lx-settings-panel .lx-setting, .lx-model-options .lx-option-chip'
const NAME = '.lx-setting-name, .lx-option-chip-name'

/** What the open menu or picker offers of the agent's options, each its name and its value. */
export const rows = (): string[] =>
  Array.from(document.querySelectorAll(OPTIONS)).map((one) =>
    [one.querySelector(NAME), one.querySelector('.lx-setting-value, .lx-option-chip-value')]
      .flatMap((part) => (part?.textContent ? [part.textContent] : []))
      .join(' '),
  )

export const pressRow = async (name: string) => {
  const found = Array.from(document.querySelectorAll(OPTIONS)).find(
    (one) => one.querySelector(NAME)?.textContent === name,
  ) as unknown as HTMLElement | undefined
  if (found === undefined) throw new Error(`no row ${name}`)
  await act(async () => found.click())
}

export const choice = (name: string): HTMLElement => {
  const found = Array.from(document.querySelectorAll('[role="option"]')).find((one) =>
    one.textContent?.startsWith(name),
  ) as unknown as HTMLElement | undefined
  if (found === undefined) throw new Error(`no choice ${name}`)
  return found
}
