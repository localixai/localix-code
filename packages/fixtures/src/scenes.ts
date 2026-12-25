/**
 * The pieces of the dev page's conversations: a real-looking diff, a test run's coloured output,
 * a reply in Markdown, and a long session made of repeated turns.
 */
import type { DiffFile, Item, ToolBody } from '@localix-code/contracts'

import { CWD, terminal, text, tool, user } from './fixtures.ts'

export const RETRY_DIFF: DiffFile = {
  path: `${CWD}/src/sync/retry.ts`,
  from: null,
  op: 'modify',
  added: 9,
  removed: 3,
  hunks: [
    {
      header: '@@ -12,9 +12,15 @@ export async function withRetry<T>(',
      lines: [
        { kind: 'context', text: '  let attempt = 0', old: 12, new: 12 },
        { kind: 'context', text: '  for (;;) {', old: 13, new: 13 },
        { kind: 'context', text: '    try {', old: 14, new: 14 },
        { kind: 'context', text: '      return await run()', old: 15, new: 15 },
        { kind: 'context', text: '    } catch (error) {', old: 16, new: 16 },
        { kind: 'removed', text: '      if (attempt++ >= 3) throw error', old: 17, new: null },
        { kind: 'removed', text: '      await sleep(500)', old: 18, new: null },
        {
          kind: 'added',
          text: '      if (attempt >= options.attempts) throw error',
          old: null,
          new: 17,
        },
        {
          kind: 'added',
          text: '      const base = options.baseMs * 2 ** attempt',
          old: null,
          new: 18,
        },
        {
          kind: 'added',
          text: '      const jitter = base * options.jitter * random()',
          old: null,
          new: 19,
        },
        {
          kind: 'added',
          text: '      await sleep(Math.min(base + jitter, options.maxMs))',
          old: null,
          new: 20,
        },
        { kind: 'added', text: '      attempt += 1', old: null, new: 21 },
        { kind: 'context', text: '    }', old: 19, new: 22 },
        { kind: 'context', text: '  }', old: 20, new: 23 },
      ],
    },
  ],
}

const OPTIONS_DIFF: DiffFile = {
  path: `${CWD}/src/sync/options.ts`,
  from: null,
  op: 'add',
  added: 6,
  removed: 0,
  hunks: [
    {
      header: '@@ -0,0 +1,6 @@',
      lines: [
        { kind: 'added', text: 'export interface RetryOptions {', old: null, new: 1 },
        { kind: 'added', text: '  readonly attempts: number', old: null, new: 2 },
        { kind: 'added', text: '  readonly baseMs: number', old: null, new: 3 },
        { kind: 'added', text: '  readonly maxMs: number', old: null, new: 4 },
        { kind: 'added', text: '  readonly jitter: number', old: null, new: 5 },
        { kind: 'added', text: '}', old: null, new: 6 },
      ],
    },
  ],
}

const E = '\u001b'

export const TEST_OUTPUT = [
  `${E}[1msrc/sync/retry.test.ts:${E}[0m`,
  `${E}[32m✓${E}[0m backs off exponentially ${E}[2m[1.02ms]${E}[0m`,
  `${E}[32m✓${E}[0m caps the delay at maxMs ${E}[2m[0.31ms]${E}[0m`,
  `${E}[32m✓${E}[0m adds jitter within bounds ${E}[2m[0.44ms]${E}[0m`,
  `${E}[31m✗${E}[0m gives up after the last attempt`,
  `  ${E}[31mexpected${E}[0m 3 ${E}[2mreceived${E}[0m 4`,
  '',
  ` ${E}[32m3 pass${E}[0m`,
  ` ${E}[31m1 fail${E}[0m`,
  `Ran 4 tests across 1 file. ${E}[2m[38.00ms]${E}[0m`,
].join('\n')

export const REPLY = `The retry now backs off exponentially with jitter, capped at \`maxMs\`:

- **Delay** doubles each attempt from \`baseMs\` (250 ms by default).
- **Jitter** adds up to 20% so clients that failed together don't retry together.
- **Cap** keeps a single wait under \`maxMs\` (8 s).

One test still fails: \`gives up after the last attempt\` counts attempts from 1, while the loop now counts from 0. The fix is a one-character change:

\`\`\`ts
if (attempt + 1 >= options.attempts) throw error
\`\`\`

Want me to apply it and run the suite again?`

export function editBody(): ToolBody {
  return { kind: 'diff', files: [RETRY_DIFF, OPTIONS_DIFF] }
}

/** A finished turn: a question, a few calls, an answer. */
export function turn(n: number, now: number): Item[] {
  const at = now - (400 - n) * 60_000
  return [
    user(`u${n}`, `Step ${n}: tighten the error handling in module ${n % 7}.`, at),
    tool(`r${n}`, {
      title: 'Read file',
      tool: 'read',
      locations: [{ path: `${CWD}/src/module-${n % 7}.ts`, line: null }],
      startedAt: at,
      endedAt: at + 300,
    }),
    tool(`g${n}`, {
      title: 'grep',
      tool: 'search',
      input: JSON.stringify({ pattern: 'catch \\(' }, null, 2),
      startedAt: at,
      endedAt: at + 900,
    }),
    tool(`e${n}`, {
      title: 'Edit',
      tool: 'edit',
      body: [{ kind: 'diff', files: [{ ...RETRY_DIFF, path: `${CWD}/src/module-${n % 7}.ts` }] }],
      locations: [{ path: `${CWD}/src/module-${n % 7}.ts`, line: 17 }],
      startedAt: at,
      endedAt: at + 1200,
    }),
    tool(`t${n}`, {
      title: 'Run tests',
      tool: 'execute',
      body: [terminal('bun test', TEST_OUTPUT.replace(/1 fail/, '0 fail'), 0)],
      startedAt: at,
      endedAt: at + 4100,
    }),
    text(
      `a${n}`,
      `Done with step ${n}. The handler now rethrows with the original cause, and **the tests pass**.`,
    ),
  ]
}

/** The start of a turn: what was asked, and a file read. */
export function chainItems(now: number) {
  return [
    user('u1', 'Make the sync retry back off exponentially, with a cap and jitter.', now - 60_000),
    tool('read1', {
      title: 'Read retry.ts',
      tool: 'read',
      locations: [{ path: `${CWD}/src/sync/retry.ts`, line: null }],
      startedAt: now,
      endedAt: now + 400,
    }),
  ]
}
