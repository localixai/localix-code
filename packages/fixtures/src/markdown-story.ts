/**
 * A reply that uses every piece of Markdown a model writes, to see how the chat draws it at each
 * width: headings, emphasis, lists nested and numbered, a task list, a quote and an alert, a wide
 * table, inline code and a long link, code blocks (one with a line far wider than a phone), a
 * diagram fence, math, and a folded section. `?story=markdown`. And a reply the person works
 * (`?story=interactive`): a release checklist that fills its bar, a quiz, a choice sent back to the
 * agent, and a slider that recounts a figure. And one that shows
 * pictures (`?story=pictures`), of the computer's disk and of the web, and links a file mid-sentence.
 */
import { listState, session, text, user } from './fixtures.ts'
import type { Story } from './story-types.ts'

const REPLY = `## What changed in the sync

The retry now **backs off exponentially** with a cap and *some jitter*, so clients do not retry in
lockstep. The helper lives in \`packages/sync/src/retry/with-retry-and-backoff.ts\` and is used by
every call to the server; see https://example.com/docs/sync/retry/backoff-and-jitter-for-many-clients-at-once for the reasoning.

### Steps

1. Read the retry helper and its callers.
2. Replace the fixed wait:
   - the first wait is \`baseMs\`;
   - each next one doubles, up to \`maxMs\`;
     - with a random half added on top.
3. Run the tests.

- [x] Back off exponentially
- [x] Cap the wait
- [ ] Measure under load

> The fixed 500 ms wait made every client of one server retry at the same moment.

> [!WARNING]
> A cap under the server's own timeout still lets a slow request pile up.

| Setting | Before | After | Where it is read | Why |
| --- | ---: | ---: | --- | --- |
| \`baseMs\` | 500 | 250 | \`retry/options.ts\` | a first retry soon after a blip |
| \`maxMs\` | 500 | 8000 | \`retry/options.ts\` | room for a server that restarts |
| \`attempts\` | 3 | 6 | \`client.ts\` | six waits reach the cap |

\`\`\`ts title=packages/sync/src/retry/with-retry.ts
export async function withRetry<T>(run: () => Promise<T>, options: RetryOptions): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await run()
    } catch (error) {
      if (attempt + 1 >= options.attempts) throw error
      const wait = Math.min(options.maxMs, options.baseMs * 2 ** attempt) // the longest line of this block, wider than a phone
      await sleep(wait / 2 + Math.random() * (wait / 2))
    }
  }
}
\`\`\`

\`\`\`bash
bun test packages/sync --filter retry && bun run check
\`\`\`

\`\`\`mermaid
flowchart LR
  call --> fail --> wait --> call
\`\`\`

The wait after attempt $n$ is $w_n = \\min(m, b \\cdot 2^n)$, so the total is

$$\\sum_{n=0}^{k-1} w_n \\le k \\cdot m$$

<details>
<summary>Test output</summary>

\`\`\`
 12 pass
 0 fail
\`\`\`

</details>

---

Done. Six attempts now reach the cap in about **eight seconds**.`

const WORKED = `Before the release, three things to settle.

<state done={[]} pods={12} />
<card>
<row justify=between>
<title>Release 0.16</title>
<badge color={done.length === 3 ? "green" : "orange"}>{done.length === 3 ? "ready" : "in progress"}</badge>
</row>
<checkbox bind="done" value="tests">Tests pass on the phone</checkbox>
<checkbox bind="done" value="notes">Release notes written</checkbox>
<checkbox bind="done" value="apk">APK signed</checkbox>
<progress value={done.length} max={3} label="Done" color=green />
</card>

<card>
<slider bind="pods" min=1 max=40 label="Machines" />
<metric label="Cost a month" value={\`$\${pods * 18}\`} />
</card>

\`\`\`ask Which store should the cache use?
- SQLite
- Postgres
- Other: ___
\`\`\`

\`\`\`quiz What a retry needs {#retry}
### Why add jitter to a backoff?
- [ ] To make each wait shorter
- [x] So clients do not retry at the same moment
- [ ] To cap the number of attempts

Waits spread out, so a server that comes back is not hit by every client at once.
\`\`\``

const PICTURED = `The build is installed, and the picker opens at one height for every agent.

![The model picker on the phone](/tmp/shots/picker-phone.png)

![The picker before](https://pictures.invalid/picker-before.png)

What to take: [the new build](/tmp/build/app-universal-debug.apk), [its log](/tmp/build/log.txt). The sizes are in /tmp/build/sizes.json.`

export const MARKDOWN_STORIES: Readonly<Record<string, (now: number) => Story>> = {
  markdown: (now) => {
    const view = session('s1', [
      user('u1', 'Make the sync retry back off, and show me what changed.', now - 60_000),
      text('a1', REPLY),
    ])
    return {
      state: { ...listState(now), open: { [view.id]: view } },
      route: { kind: 'session', session: view.id },
      beats: [],
    }
  },
  interactive: (now) => {
    const view = session('s1', [
      user('u1', 'What is left before the release?', now - 60_000),
      text('a1', WORKED),
    ])
    return {
      state: { ...listState(now), open: { [view.id]: view } },
      route: { kind: 'session', session: view.id },
      beats: [],
    }
  },
  pictures: (now) => {
    const view = session('s1', [
      user('u1', 'Show me the picker, and give me the build.', now - 60_000),
      text('a1', PICTURED),
    ])
    return {
      state: { ...listState(now), open: { [view.id]: view } },
      route: { kind: 'session', session: view.id },
      beats: [],
    }
  },
}
