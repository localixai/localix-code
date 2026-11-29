/**
 * The agent asks the person to open a page (a sign-in, a consent): its message, the address in
 * full so it can be read before it is opened, Open (which also answers yes) and Decline.
 */
import type { Ask, SessionView } from '@localix-acp/contracts'

import { Button } from '../controls/button.tsx'
import { useHost } from '../host.tsx'
import { AskFrame } from './ask-frame.tsx'

type LinkAsk = Extract<Ask, { kind: 'link' }>

export function LinkAskCard({
  ask,
  session,
}: {
  readonly ask: LinkAsk
  readonly session: SessionView
}) {
  const host = useHost()
  const reply = (kind: 'accept' | 'decline') =>
    host.post({ type: 'answer', session: session.id, ask: ask.id, answer: { kind } })
  return (
    <AskFrame
      label="Open a page"
      title={ask.message}
      footer={
        <>
          <span className="lx-ask-spacer" />
          <Button look="quiet" onClick={() => reply('decline')}>
            Decline
          </Button>
          <a
            className="lx-button lx-button-ink"
            href={ask.url}
            target="_blank"
            rel="noreferrer"
            onClick={() => reply('accept')}
          >
            <span className="lx-button-label">Open</span>
          </a>
        </>
      }
    >
      <p className="lx-ask-url">{ask.url}</p>
    </AskFrame>
  )
}
