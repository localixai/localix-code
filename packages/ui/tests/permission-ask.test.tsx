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

import type { Ask, Intent, Item, SessionView, ToolItem } from '@localix-code/contracts'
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

test('every other argument of the call stands under what it is about', async () => {
  const input = { to: 'dana@acme.dev', body: 'The totals', description: 'Weekly digest' }
  const view = await mount(
    makeAsk('mcp__mail__send'),
    makeTool({ title: 'mcp__mail__send', tool: 'other', input: JSON.stringify(input) }),
  )
  try {
    expect(view.el.querySelector('.lx-ask-subject')?.textContent).toBe(
      'Weekly digest\nto: dana@acme.dev\nbody: The totals',
    )
  } finally {
    await view.unmount()
  }
})

test('an input that came in part is shown as it came; a text the chat shows is not repeated', async () => {
  const cut = '{\n  "description": "List files",\n  "command": "find\n…'
  const part = await mount(makeAsk('Run?'), makeTool({ input: cut }))
  expect(part.el.querySelector('.lx-ask-subject')?.textContent).toBe(`List files\n${cut}`)
  await part.unmount()
  // With nothing to name the call by, and where the input is a plain text, it is there as well.
  for (const input of [`{\n  "to": "a@b.dev",\n  "body": "${'x'.repeat(8150)}\n…`, 'to a@b.dev']) {
    const title = 'mcp__mail__send'
    const mail = await mount(makeAsk(title), makeTool({ title, tool: 'other', input }))
    expect(mail.el.querySelector('.lx-ask-subject')?.textContent).toBe(input)
    await mail.unmount()
  }
  const plan = '# Plan\n\n1. Read the cart'
  const body = [{ kind: 'text' as const, markdown: plan }]
  const ready = await mount(
    makeAsk('Ready to code?'),
    makeTool({
      title: 'Ready to code?',
      tool: 'switch_mode',
      body,
      input: JSON.stringify({ plan }),
    }),
  )
  expect(ready.el.querySelector('.lx-ask-subject')).toBeNull()
  await ready.unmount()
})

test('a call asked about in other words says its own title on the card', async () => {
  const title = 'Running rm -rf build'
  const view = await mount(makeAsk('Allow bash?'), makeTool({ title }))
  expect(view.el.querySelector('.lx-ask-title')?.textContent).toBe('Allow bash?')
  expect(view.el.querySelector('.lx-ask-subject')?.textContent).toBe(title)
  await view.unmount()
})

test('a name too long for the title stands over the files the call changes', async () => {
  const name = `mcp__${'warehouse_'.repeat(8)}write`
  const files = [{ path: '/repo/a.ts', from: null, op: 'modify', added: 1, removed: 0, hunks: [] }]
  const body = [{ kind: 'diff', files }] as unknown as ToolItem['body']
  const view = await mount(makeAsk(name), makeTool({ title: name, tool: 'edit', body }))
  expect(view.el.querySelector('.lx-ask-title')?.textContent).toBe('Edit this file?')
  expect(view.el.querySelector('.lx-ask-subject')?.textContent).toBe(name)
  expect(view.el.querySelector('.lx-ask-body')?.textContent).toContain('a.ts')
  await view.unmount()
})

/** The words and the tooltip of a changed file's row on the card, the file having come from `from`. */
const row = async (from: string | null, op = 'move') => {
  const files = [{ path: '/repo/src/a.ts', from, op, added: 0, removed: 0, hunks: [] }]
  const body = [{ kind: 'diff', files }] as unknown as ToolItem['body']
  const view = await mount(makeAsk('Edit'), makeTool({ tool: 'edit', title: 'Edit', body }))
  const file = view.el.querySelector('.lx-ask-file')
  const said = [...(file?.children ?? [])].map((part) => part.textContent).filter(Boolean)
  const title = file?.getAttribute('title')
  await view.unmount()
  return { said, title }
}

test('the row of a moved file says where it was, each path with its folder', async () => {
  expect(await row('/repo/z.ts')).toEqual({
    said: ['a.ts', 'z.ts', '→', 'src/a.ts'],
    title: '/repo/z.ts → /repo/src/a.ts',
  })
  expect(await row(null)).toEqual({ said: ['a.ts', 'src/a.ts'], title: '/repo/src/a.ts' })
})

test('the row of a deleted file says that it is deleted', async () => {
  expect(await row(null, 'delete')).toEqual({
    said: ['delete', 'a.ts', 'src/a.ts'],
    title: 'delete /repo/src/a.ts',
  })
  expect((await row(null, 'modify')).said).toEqual(['a.ts', 'src/a.ts'])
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
