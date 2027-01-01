/**
 * Dev stories for the transcript working with the editor: an answer full of paths (inline code,
 * Markdown links, bare paths) and code blocks in ts, bash and json; a chain of edits with diffs,
 * a search's results and a command; a message with every kind of chip; and finished turns that
 * end with the files they changed; a harness near its plan limit. `?story=links`, `?story=changes`,
 * `?story=usage-warning`, `?story=plan-silent` (no harness reports plan usage), `?story=long-turn` (`long-turn.ts`), `?story=subagents` (`subagents-story.ts`).
 */
import type { Item, SessionView, ToolRest } from '@localix-code/contracts'

import { callsLive, callsMany, callsTurn } from './calls-story.ts'
import { CWD, listState, session, terminal, text, tool, user } from './fixtures.ts'
import { planLimits, silentLimits } from './fake-usage.ts'
import { longTurn } from './long-turn.ts'
import { REMOTE_STORIES } from './remote-stories.ts'
import { subagentSessionTurn } from './subagent-session-story.ts'
import { subagentTurn } from './subagents-story.ts'
import { editBody, TEST_OUTPUT } from './scenes.ts'
import type { Story } from './story-types.ts'

const ANSWER = `The retry lives in \`src/sync/retry.ts:12\` and its options in \`src/sync/options.ts#L1-L9\`. The
loop that calls it is in [the client](src/sync/client.ts#L40-L52); the tests are in
[src/sync/retry.test.ts](src/sync/retry.test.ts), and the package's entry is
\`${CWD}/package.json\`. Docs: see ./docs/retry.md and the folder \`src/sync\`.

Not paths: version \`1.2.3\`, e.g. \`config.retry.max\`, \`npm install\`, \`@types/node\`, and
https://example.com/src/a.ts stays a web link. A missing \`src/nowhere.ts\` stays as written.

\`\`\`ts title=src/sync/retry.ts
export async function withRetry<T>(run: () => Promise<T>, options: RetryOptions): Promise<T> {
  let attempt = 0
  for (;;) {
    try {
      return await run()
    } catch (error) {
      if (attempt + 1 >= options.attempts) throw error
      const wait = Math.min(options.maxMs, options.baseMs * 2 ** attempt)
      await sleep(wait / 2 + Math.random() * (wait / 2)) // jitter
      attempt += 1
    }
  }
}
\`\`\`

Run the suite:

\`\`\`bash
cd packages/sync && bun test src/sync/retry.test.ts --timeout 5000
\`\`\`

\`\`\`json
{ "attempts": 5, "baseMs": 200, "maxMs": 10000, "jitter": true }
\`\`\`

| File | Change |
| --- | --- |
| src/sync/retry.ts | backoff with a cap |
| src/sync/options.ts | new options |
`

/** A command's call opened alone, the rest of its output somewhere else. */
const ran = (id: string, rest: ToolRest) =>
  tool(id, {
    title: 'Run bun test',
    tool: 'execute',
    body: [terminal('bun test', TEST_OUTPUT, 0)],
    rest,
  })

function restItems(now: number): readonly Item[] {
  return [
    user('u1', 'Run the suite again.', now - 90_000),
    ran('t1', 'loading'),
    text('a1', 'All of it passes. Once more, to be sure.'),
    ran('t2', 'failed'),
    text('a2', 'The same.'),
    ran('t3', 'gone'),
    text('a3', 'Three runs, no failure.'),
  ]
}

const SEARCH = `src/sync/retry.ts:14:    } catch (error) {
src/sync/client.ts:48:  } catch (error) {
src/sync/queue.ts:91:    } catch (cause) {`

function sentWithChips(now: number): Item {
  return {
    kind: 'user',
    subagent: null,
    id: user('u1', '').id,
    parts: [
      { kind: 'text', text: 'Make the sync retry back off exponentially, with a cap and jitter.' },
      { kind: 'file', path: `${CWD}/src/sync/retry.ts`, lines: null },
      { kind: 'folder', path: `${CWD}/src/sync` },
      {
        kind: 'snippet',
        path: `${CWD}/src/sync/client.ts`,
        lines: { start: 40, end: 52 },
        text: 'await withRetry(() => push(batch), options)',
        label: 'client.ts:40-52',
      },
      {
        kind: 'context',
        source: 'problems',
        label: 'Problems in retry.ts',
        text: "src/sync/retry.ts:17:7 error TS2304: Cannot find name 'sleep'.",
        ref: null,
      },
    ],
    at: now - 90_000,
    echo: 'confirmed',
  }
}

function chain(now: number, n: string): Item[] {
  return [
    tool(`s${n}`, {
      title: 'Search catch (error)',
      tool: 'search',
      output: SEARCH,
      startedAt: now - 80_000,
      endedAt: now - 79_000,
    }),
    tool(`e${n}`, {
      title: 'Edit retry.ts',
      tool: 'edit',
      body: [editBody()],
      locations: [{ path: `${CWD}/src/sync/retry.ts`, line: 17 }],
      startedAt: now - 70_000,
      endedAt: now - 69_000,
    }),
    tool(`t${n}`, {
      title: 'Run tests',
      tool: 'execute',
      body: [terminal('bun test src/sync', TEST_OUTPUT, 1)],
      startedAt: now - 60_000,
      endedAt: now - 56_000,
    }),
  ]
}

function story(now: number, view: SessionView): Story {
  return {
    state: { ...listState(now), open: { [view.id]: view } },
    route: { kind: 'session', session: view.id },
    beats: [],
  }
}

/** Many files in one edit, so the summary starts folded. */
function wideEdit(now: number): Item {
  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name, n) => ({
    path: `${CWD}/src/ui/${name}-view.tsx`,
    from: null,
    op: n === 6 ? ('add' as const) : ('modify' as const),
    added: 3 + n,
    removed: n,
    hunks: [],
  }))
  return tool('wide', {
    title: 'Edit 7 files',
    tool: 'edit',
    body: [{ kind: 'diff', files }],
    startedAt: now - 20_000,
    endedAt: now - 19_000,
  })
}

/** Claude Code's five-hour window at 92 %: the warning over the composer. */
function nearLimit(now: number): Story {
  const base = story(now, session('s1', [sentWithChips(now), text('a1', 'Done.')]))
  return { ...base, state: { ...base.state, limits: planLimits(now, 92) } }
}

export const TRANSCRIPT_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  // A long turn on a computer whose remote access this window turns on: the composer's quick
  // switch, and the turn's hint past a minute (TERM-150).
  ...REMOTE_STORIES,
  'usage-warning': nearLimit,
  'plan-silent': (now) => {
    const quiet = story(now, session('s1', longTurn(now)))
    return { ...quiet, state: { ...quiet.state, limits: silentLimits(now) } }
  },
  'long-turn': (now) => story(now, session('s1', longTurn(now))),
  calls: (now) => story(now, session('s1', callsTurn(now))),
  'calls-live': (now) => story(now, callsLive(now)),
  'calls-many': (now) => story(now, session('s1', callsMany(now))),
  subagents: (now) => {
    const turn = subagentTurn(now)
    return story(now, session('s1', turn.items, turn))
  },
  'subagent-session': (now) => {
    const turn = subagentSessionTurn(now)
    return story(now, session('s1', turn.items, turn))
  },
  links: (now) =>
    story(now, session('s1', [sentWithChips(now), ...chain(now, '1'), text('a1', ANSWER)])),
  changes: (now) =>
    story(
      now,
      session('s1', [
        sentWithChips(now),
        ...chain(now, '1'),
        text('a1', 'Done: the retry backs off with a cap, see `src/sync/retry.ts:12`.'),
        user('u2', 'Now rename the views.', now - 30_000),
        wideEdit(now),
        text('a2', 'Renamed all seven views.'),
      ]),
    ),
  // A chat opened from the list whose earlier messages are still being read: the line alone.
  'history-loading': (now) => story(now, session('s1', [], { history: 'loading' })),
  'history-more': (now) => story(now, session('s1', [], { history: 'more' })),
  // A chat whose oldest messages the computer keeps no more, over calls whose output is still
  // there, did not come, and is gone.
  'history-cut': (now) => story(now, session('s1', restItems(now), { history: 'cut' })),
  'chat-new': (now) => story(now, session('s1', [], { history: 'complete' })),
  // An agent not signed in: news of its state, offered over the composer before anything fails.
  'sign-in-reply': (now) => {
    const view = session('s1', [user('u1', 'Hi', now - 8_000)])
    const base = story(now, view)
    const id = view.harness?.id
    if (!id) return base
    const agents = { ...base.state.agents, signedIn: { [id]: 'unauthenticated' as const } }
    return { ...base, state: { ...base.state, agents } }
  },
}
