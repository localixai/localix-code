/**
 * A long turn for the activity line and its panel: twelve tool calls between text blocks, reads
 * of TypeScript, Rust and JSON files numbered the ways tools number them (`→`, a tab, two spaces),
 * searches, a test run, edits, and one call that failed. `?story=long-turn`.
 */
import type { Item, ToolItem } from '@localix-code/contracts'

import { CWD, terminal, text, thought, tool, user } from './fixtures.ts'
import { editBody, TEST_OUTPUT } from './scenes.ts'

const RETRY_TS = `export interface RetryOptions {
  readonly attempts: number
  readonly baseMs: number
  readonly maxMs: number
}

/** Runs \`run\` until it succeeds, waiting longer after each failure. */
export async function withRetry<T>(run: () => Promise<T>, options: RetryOptions): Promise<T> {
  let attempt = 0
  for (;;) {
    try {
      return await run()
    } catch (error) {
      if (attempt >= options.attempts) throw error
      const wait = Math.min(options.maxMs, options.baseMs * 2 ** attempt)
      await sleep(wait / 2 + Math.random() * (wait / 2))
      attempt += 1
    }
  }
}`

const QUEUE_RS = `use std::collections::VecDeque;

/// A bounded queue of pending batches, oldest first.
pub struct Queue<T> {
    items: VecDeque<T>,
    limit: usize,
}

impl<T> Queue<T> {
    pub fn new(limit: usize) -> Self {
        Self { items: VecDeque::new(), limit }
    }

    pub fn push(&mut self, item: T) -> Result<(), T> {
        if self.items.len() >= self.limit {
            return Err(item);
        }
        self.items.push_back(item);
        Ok(())
    }
}`

const PACKAGE_JSON = `{
  "name": "@atlas/sync",
  "version": "0.4.2",
  "type": "module",
  "scripts": { "test": "bun test", "build": "tsc -p ." },
  "dependencies": { "zod": "4.1.0" }
}`

/** A file's text as a read tool returns it: numbered from `first`, in one of the three ways. */
function numbered(source: string, first: number, style: 'arrow' | 'tab' | 'spaces'): string {
  const mark = { arrow: '→', tab: '\t', spaces: '  ' }[style]
  const lines = source
    .split('\n')
    .map((line, index) => `${String(first + index).padStart(6)}${line ? mark : ''}${line}`)
  return `\`\`\`\n\n${lines.join('\n')}\n\n\`\`\``
}

function read(id: string, path: string, body: string, at: number): ToolItem {
  return tool(id, {
    title: `Read ${path}`,
    tool: 'read',
    body: [{ kind: 'text', markdown: body }],
    locations: [{ path: `${CWD}/${path}`, line: null }],
    startedAt: at,
    endedAt: at + 400,
  })
}

function search(id: string, pattern: string, output: string, at: number): ToolItem {
  return tool(id, {
    title: `Search ${pattern}`,
    tool: 'search',
    input: JSON.stringify({ pattern }),
    body: [{ kind: 'text', markdown: output }],
    startedAt: at,
    endedAt: at + 900,
  })
}

const MATCHES =
  '```\nsrc/sync/retry.ts:14:    } catch (error) {\nsrc/sync/client.ts:48:  } catch (error) {\n```'

export function longTurn(now: number): Item[] {
  const at = (seconds: number) => now - 200_000 + seconds * 1000
  return [
    user('u1', 'Make the sync retry back off exponentially, and check the queue limit too.', at(0)),
    text('a0', 'I will read the retry, the queue and the package first.'),
    read('r1', 'src/sync/retry.ts', numbered(RETRY_TS, 1, 'arrow'), at(2)),
    read('r2', 'crates/queue/src/lib.rs', numbered(QUEUE_RS, 1, 'tab'), at(3)),
    thought(
      'th1',
      'The queue already rejects past its limit; the retry needs jitter.',
      at(4),
      at(6),
    ),
    read('r3', 'package.json', numbered(PACKAGE_JSON, 1, 'spaces'), at(7)),
    search('g1', 'catch (error)', MATCHES, at(8)),
    search('g2', 'withRetry', 'Found 3 matches in 2 files.', at(10)),
    read(
      'r4',
      'src/sync/options.ts',
      '```ts\nexport const DEFAULTS = { attempts: 5 }\n```',
      at(12),
    ),
    tool('e1', {
      title: 'Edit retry.ts',
      tool: 'edit',
      body: [editBody()],
      locations: [{ path: `${CWD}/src/sync/retry.ts`, line: 17 }],
      startedAt: at(14),
      endedAt: at(15),
    }),
    tool('e2', {
      title: 'Edit lib.rs',
      tool: 'edit',
      status: 'failed',
      output: 'old_string not found in crates/queue/src/lib.rs',
      locations: [{ path: `${CWD}/crates/queue/src/lib.rs`, line: 14 }],
      startedAt: at(16),
      endedAt: at(17),
    }),
    tool('t1', {
      title: 'Run tests',
      tool: 'execute',
      body: [terminal('bun test src/sync', TEST_OUTPUT, 1)],
      startedAt: at(18),
      endedAt: at(24),
    }),
    text('a1', 'The retry now backs off with jitter. One edit to the queue failed; trying again.'),
    read(
      'r5',
      'crates/queue/src/lib.rs',
      numbered(QUEUE_RS.split('\n').slice(9, 16).join('\n'), 10, 'arrow'),
      at(30),
    ),
    tool('e3', {
      title: 'Edit lib.rs',
      tool: 'edit',
      body: [editBody()],
      locations: [{ path: `${CWD}/crates/queue/src/lib.rs`, line: 14 }],
      startedAt: at(32),
      endedAt: at(33),
    }),
    text(
      'a2',
      'Done: `src/sync/retry.ts` backs off with a cap and jitter, and the queue keeps its limit.',
    ),
  ]
}
