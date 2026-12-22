/**
 * A permission ask keeps a short question in the title, places long or multiline commands in the
 * scrollable monospace body with newlines preserved, and pins the answer choices outside the body
 * so they remain reachable on small screens. An answer that quotes the whole command again (allow
 * commands that start with `…`) quotes only its start: the body above shows it whole.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'

import type { Ask, Intent, Item, SessionView } from '@localix-code/contracts'
import { askId, itemId, sessionId } from '@localix-code/contracts'

import { PermissionAskCard } from '../src/dock/permission-ask.tsx'
import { HostProvider, type UiHost } from '../src/host.tsx'
import { openPage } from './support/page.ts'

const page = openPage()
afterAll(() => page.close())
MotionGlobalConfig.skipAnimations = true

const must = <T,>(value: T | null): T => {
  if (value === null) throw new Error('fixture id rejected')
  return value
}

const SCRIPT = [
  'python3 -c "',
  'import socket, json',
  'def recv_line(f):',
  '    return f.readline()',
  'print(recv_line(None))',
  '"',
].join('\n')

function sessionWith(tool: Item): SessionView {
  return {
    id: must(sessionId('s1')),
    cwd: '/repo',
    title: '',
    open: 'live',
    history: 'complete',
    turn: { state: 'waiting', since: 1, stopReason: null },
    harness: { id: 'antigravity-acp', name: 'Google Antigravity' } as SessionView['harness'],
    options: [],
    commands: [],
    items: [tool],
    plan: [],
    queue: [],
    queueHeld: false,
    asks: [],
    subagents: [],
    background: [],
    suggestions: [],
    usage: null,
  }
}

function makeTool(overrides: Partial<Extract<Item, { kind: 'tool' }>> = {}): Item {
  return {
    kind: 'tool',
    id: must(itemId('t1')),
    title: 'Run',
    tool: 'execute',
    status: 'paused',
    body: [],
    locations: [],
    input: null,
    output: null,
    cancellable: false,
    rest: 'here',
    parent: null,
    subagent: null,
    startedAt: 1,
    endedAt: null,
    ...overrides,
  }
}

function makeAsk(title: string): Extract<Ask, { kind: 'permission' }> {
  return {
    kind: 'permission',
    id: must(askId('a1')),
    title,
    tool: must(itemId('t1')),
    options: [
      { id: 'allow', name: 'Allow', choice: 'allow_once' },
      { id: 'always', name: 'Always allow', choice: 'allow_always' },
      { id: 'deny', name: 'Deny', choice: 'reject_once' },
    ],
  }
}

async function mount(ask: Extract<Ask, { kind: 'permission' }>, tool: Item) {
  const posted: Intent[] = []
  const host: UiHost = {
    post: (intent) => void posted.push(intent),
    navigate: () => undefined,
    readDraft: () => ({ text: '', parts: [] }),
    writeDraft: () => undefined,
    listen: () => () => undefined,
    signal: () => undefined,
    links: { read: () => undefined, subscribe: () => () => undefined },
  }
  const el = document.body.appendChild(document.createElement('div'))
  const root = createRoot(el)
  await act(async () => {
    root.render(
      <HostProvider value={host}>
        <PermissionAskCard
          ask={ask}
          session={sessionWith(tool)}
          place={{ who: 'Google Antigravity', at: 1, of: 1 }}
        />
      </HostProvider>,
    )
  })
  return {
    el,
    posted,
    unmount: async () => {
      await act(async () => root.unmount())
      el.remove()
    },
  }
}

describe('PermissionAskCard', () => {
  test('long multiline ask.title without toolSubject moves into .lx-ask-subject and pins choices', async () => {
    const view = await mount(makeAsk(SCRIPT), makeTool({ input: '{"command": "python3 -c' }))
    try {
      expect(view.el.querySelector('.lx-ask-title')?.textContent).toBe('Run this command?')
      const subject = view.el.querySelector('.lx-ask-body .lx-ask-subject')
      expect(subject?.textContent).toBe(SCRIPT)
      const choices = view.el.querySelector('.lx-ask-choices')
      expect(choices).not.toBeNull()
      expect(choices?.closest('.lx-ask-body')).toBeNull()
      const buttons = [...(choices?.querySelectorAll('button') ?? [])]
      expect(buttons.map((b) => b.querySelector('.lx-choice-label')?.textContent)).toEqual([
        'Allow',
        'Always allow',
        'Deny',
      ])
      await act(async () => buttons[2]?.click())
      expect(view.posted).toEqual([
        {
          type: 'answer',
          session: must(sessionId('s1')),
          ask: must(askId('a1')),
          answer: { kind: 'option', option: 'deny' },
        },
      ])
    } finally {
      await view.unmount()
    }
  })

  test('multiline command in tool.input preserves every line in .lx-ask-subject', async () => {
    const view = await mount(
      makeAsk('Run this script?'),
      makeTool({ input: JSON.stringify({ command: SCRIPT }) }),
    )
    try {
      expect(view.el.querySelector('.lx-ask-title')?.textContent).toBe('Run this script?')
      expect(view.el.querySelector('.lx-ask-body .lx-ask-subject')?.textContent).toBe(SCRIPT)
    } finally {
      await view.unmount()
    }
  })

  test('short question title stays in .lx-ask-title with pinned choices', async () => {
    const view = await mount(makeAsk('Run ls'), makeTool({ title: 'Run ls' }))
    try {
      expect(view.el.querySelector('.lx-ask-title')?.textContent).toBe('Run ls')
      expect(view.el.querySelector('.lx-ask-subject')).toBeNull()
      expect(view.el.querySelector('.lx-ask-choices .lx-choices')).not.toBeNull()
    } finally {
      await view.unmount()
    }
  })

  test('short execute command moves into .lx-ask-subject with a clean prompt title', async () => {
    const cmd = 'rg -n "Camera|Add Context" packages/ui/src/'
    const view = await mount(makeAsk(cmd), makeTool({ tool: 'execute', title: cmd }))
    try {
      expect(view.el.querySelector('.lx-ask-title')?.textContent).toBe('Run this command?')
      expect(view.el.querySelector('.lx-ask-body .lx-ask-subject')?.textContent).toBe(cmd)
      expect(view.el.querySelector('.lx-ask-choices')?.closest('.lx-ask-body')).toBeNull()
    } finally {
      await view.unmount()
    }
  })
})

test('PermissionAskCard: an answer quoting a long command quotes only its start', async () => {
  const cmd = `python3 -c 'import json,urllib.request; token=open(".secrets/x").read().strip(); print(token)'`
  const ask = makeAsk('Run command?')
  const always = `Yes, and don't ask again for commands that start with \`${cmd}\``
  const view = await mount(
    {
      ...ask,
      options: [
        { id: 'allow', name: 'Yes, proceed', choice: 'allow_once' },
        { id: 'always', name: always, choice: 'allow_always' },
        { id: 'short', name: 'Always allow `ls -la`', choice: 'allow_always' },
        { id: 'deny', name: 'No', choice: 'reject_once' },
      ],
    },
    makeTool({ input: JSON.stringify({ command: cmd }) }),
  )
  try {
    expect(view.el.querySelector('.lx-ask-subject')?.textContent).toBe(cmd)
    const labels = [...view.el.querySelectorAll('.lx-choice-label')].map((one) => one.textContent)
    expect(labels).toEqual([
      'Yes, proceed',
      "Yes, and don't ask again for commands that start with `python3 -c 'import json…`",
      'Always allow `ls -la`',
      'No',
    ])
    // The whole answer stays its name for assistive tools.
    const button = view.el.querySelectorAll('.lx-choice')[1]
    expect(button?.getAttribute('aria-label')).toBe(always)
  } finally {
    await view.unmount()
  }
})
