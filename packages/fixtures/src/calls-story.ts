/**
 * A turn as agents really work: commands with a line saying what they are for and a script of many
 * lines under it, one with none, one that failed, a file read, an edit, a search and a server's tool
 * asked with fields of its own. `?story=calls` is the turn done, `?story=calls-live` the same at
 * work, a command of its own still running beside the chat; `?story=calls-many` a turn of hundreds
 * of calls in one run, one in twenty-five of which failed and so stands open.
 */
import type { Item, SessionView, ToolItem } from '@localix-code/contracts'

import { CWD, session, terminal, text, tool, user } from './fixtures.ts'
import { RETRY_DIFF } from './scenes.ts'

const CARD = 'https://data.example.com/datasets/spelling/punctuation-benchmark'

const FETCH = `curl -sL ${CARD}/raw/main/README.md | head -60 | cut -c1-200; curl -s "${CARD}?blobs=true" | python3 -I -c "import json,sys;d=json.load(sys.stdin);print(d['sha'],d['cardData'].get('license'));[print(s['name'],s.get('size')) for s in d['siblings']]"; for f in train_words train_reviews train_subtitles train_web; do wc -l /tmp/spell/$f.json; done; cat /tmp/spell/train_subtitles.json | head -c 300`

const CARD_TEXT = [
  '---',
  'annotations_creators:',
  '- expert-generated',
  'language:',
  '- ru',
  'license: mit',
  'size_categories:',
  '- 10K<n<100K',
  '---',
  '',
  '# Punctuation benchmark',
  'Four sets of sentences with the errors people make, each with its correction by an editor.',
  '',
  '8e0d1c74b1f2 mit',
  'data/train_words.json 1482201',
  'data/train_reviews.json 902114',
  'data/train_subtitles.json 640022',
  'data/train_web.json 1200457',
  '   2008 /tmp/spell/train_words.json',
  '    500 /tmp/spell/train_reviews.json',
  '    810 /tmp/spell/train_subtitles.json',
  '    756 /tmp/spell/train_web.json',
].join('\n')

const LINT = [
  'src/sync/queue.ts:91:5  error  A promise is neither awaited nor handled',
  'src/sync/client.ts:48:3  error  The caught error is dropped',
  '',
  '2 problems (2 errors, 0 warnings)',
].join('\n')

const SOURCE = `import { sleep } from '../lib/sleep.ts'

export interface RetryOptions {
  readonly attempts: number
  readonly baseMs: number
  readonly maxMs: number
}

/** Runs \`run\` until it succeeds or the attempts are spent. */
export async function withRetry<T>(run: () => Promise<T>, options: RetryOptions): Promise<T> {
  let attempt = 0
  for (;;) {
    try {
      return await run()
    } catch (error) {
      if (attempt >= options.attempts) throw error
      await sleep(options.baseMs)
      attempt += 1
    }
  }
}`

const input = (fields: Readonly<Record<string, unknown>>): string => JSON.stringify(fields, null, 2)

/** The turn's calls; `at` is when the first began. */
function calls(at: number): readonly ToolItem[] {
  return [
    tool('c1', {
      title: FETCH,
      tool: 'execute',
      input: input({ command: FETCH, description: 'Read the dataset card and count its rows' }),
      body: [terminal(FETCH, CARD_TEXT, 0)],
      startedAt: at,
      endedAt: at + 3600,
    }),
    tool('c2', {
      title: `Read ${CWD}/src/sync/retry.ts`,
      tool: 'read',
      input: input({ file_path: `${CWD}/src/sync/retry.ts` }),
      locations: [{ path: `${CWD}/src/sync/retry.ts`, line: 1 }],
      body: [{ kind: 'text', markdown: SOURCE }],
      startedAt: at + 4000,
      endedAt: at + 4200,
    }),
    tool('c3', {
      title: 'grep "catch (error)" src',
      tool: 'search',
      input: input({ pattern: 'catch (error)', path: `${CWD}/src`, output_mode: 'content' }),
      output: [
        'src/sync/retry.ts:14:    } catch (error) {',
        'src/sync/client.ts:48:  } catch (error) {',
        'src/sync/queue.ts:91:    } catch (error) {',
      ].join('\n'),
      startedAt: at + 4300,
      endedAt: at + 4900,
    }),
    tool('c4', {
      title: `Edit ${CWD}/src/sync/retry.ts`,
      tool: 'edit',
      input: input({ file_path: `${CWD}/src/sync/retry.ts`, old_string: 'a', new_string: 'b' }),
      locations: [{ path: `${CWD}/src/sync/retry.ts`, line: 17 }],
      body: [{ kind: 'diff', files: [RETRY_DIFF] }],
      startedAt: at + 5000,
      endedAt: at + 5300,
    }),
    tool('c5', {
      title: 'bun run lint --max-warnings 0',
      tool: 'execute',
      status: 'failed',
      input: input({ command: 'bun run lint --max-warnings 0' }),
      body: [terminal('bun run lint --max-warnings 0', LINT, 1)],
      startedAt: at + 6000,
      endedAt: at + 17_200,
    }),
    tool('c6', {
      title: 'tracker: create_issue',
      tool: 'other',
      input: input({
        team: 'Sync',
        title: 'Retry gives up one attempt early',
        priority: 2,
        labels: ['bug', 'sync'],
        body: 'The loop counts from 0 while the test counts from 1, so the last attempt never runs. Found while adding the backoff; the fix is one character.',
      }),
      output: 'Created SYNC-214',
      startedAt: at + 18_000,
      endedAt: at + 19_400,
    }),
  ]
}

const ASKED = 'Make the retry back off, and check the benchmark we test it on.'

/** The turn done, its answer under the calls. */
export function callsTurn(now: number): readonly Item[] {
  return [
    user('u1', ASKED, now - 60_000),
    ...calls(now - 58_000),
    text('a1', 'The retry now doubles its delay up to a cap. Two lint errors were there before.'),
  ]
}

/** How many calls the long run has. */
const MANY = 600

/** A turn that ran for hours: one run of calls with nothing said between them. */
export function callsMany(now: number): readonly Item[] {
  const at = (step: number) => now - (MANY - step) * 4000
  const run = Array.from({ length: MANY }, (_, step) => {
    const number = step + 1
    const times = { startedAt: at(step), endedAt: at(step) + 1200 }
    if (number % 25 === 0) {
      const command = `bun test src/sync/case-${number}.test.ts`
      return tool(`m${number}`, {
        title: command,
        tool: 'execute',
        status: 'failed',
        input: input({ command }),
        body: [terminal(command, LINT, 1)],
        ...times,
      })
    }
    const path = `${CWD}/src/sync/module-${number}.ts`
    return tool(`m${number}`, {
      title: `Read ${path}`,
      tool: 'read',
      input: input({ file_path: path }),
      locations: [{ path, line: 1 }],
      body: [{ kind: 'text', markdown: SOURCE }],
      ...times,
    })
  })
  return [
    user('u1', 'Go through every module and its test.', at(0) - 2000),
    ...run,
    text('a1', 'Every module was read; the tests that failed are listed above.'),
  ]
}

const TRAIN = 'uv run python train.py --data /tmp/spell --epochs 12 | tee /tmp/spell/train.log'

/** The same turn at work, its last command left running beside the chat. */
export function callsLive(now: number): SessionView {
  const running = tool('c7', {
    title: TRAIN,
    tool: 'execute',
    status: 'running',
    cancellable: true,
    input: input({ command: TRAIN, description: 'Train on the four sets' }),
    body: [
      terminal(TRAIN, 'epoch 1  loss 0.412\nepoch 2  loss 0.377\n--------------------\n', null),
    ],
    startedAt: now - 38_000,
  })
  return session('s1', [user('u1', ASKED, now - 60_000), ...calls(now - 58_000), running], {
    turn: { state: 'running', since: now - 60_000, stopReason: null },
    background: [
      {
        kind: 'terminal',
        id: 'b1',
        tool: running.id,
        title: TRAIN,
        lastLine: '----------------------------------------------',
        stoppable: true,
        startedAt: now - 38_000,
      },
    ],
  })
}
