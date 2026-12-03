/**
 * A fenced block in an answer is highlighted whether or not the answer links its paths: the
 * components that turn paths into links must hand a fence back to flowdown's own code, which is
 * what highlights it. Release 0.5.0 of the app drew fences through a link component and lost
 * every colour; this keeps that from coming back.
 */
import { describe, expect, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import type { SessionId } from '@localix-code/contracts'

import { HostProvider } from '../src/host.tsx'
import type { UiHost } from '../src/host.tsx'
import { Markdown } from '../src/session/items/markdown.tsx'
import { SessionScopeProvider } from '../src/session/session-context.tsx'
import type { SessionScope } from '../src/session/session-context.tsx'

const ANSWER = [
  'Opened `src/service/name.factory.ts:3`.',
  '',
  '```ts',
  'export const nameOf = (a: Auth): string => a.name ?? a.email',
  '```',
].join('\n')

const scope: SessionScope = {
  id: 's1' as SessionId,
  cwd: '/w',
  asked: new Set(),
  busy: false,
  showThoughts: false,
  post: () => undefined,
}

/** A host every member of which is a function doing nothing, however deep it is reached. */
const idle = (): unknown =>
  new Proxy(() => undefined, { get: () => idle(), apply: () => undefined })
const host = idle() as UiHost

describe('a fenced block', () => {
  test('is highlighted when the answer is drawn alone', () => {
    const html = renderToStaticMarkup(<Markdown text={ANSWER} />)
    expect(html).toContain('hljs-keyword')
  })

  test('is highlighted when the answer links its paths inside a session', () => {
    const html = renderToStaticMarkup(
      <HostProvider value={host}>
        <SessionScopeProvider value={scope}>
          <Markdown text={ANSWER} />
        </SessionScopeProvider>
      </HostProvider>,
    )
    expect(html).toContain('hljs-keyword')
    expect(html).toContain('hljs-built_in')
  })
})
