/**
 * The agent asks the person to open a page (a sign-in, a consent): its message, the address in
 * full so it can be read before it is opened, Open (Enter; the editor opens the link outside and
 * it answers yes) and Decline (Escape). Open is marked `data-lx-asked`: this card is the question,
 * so a host that asks before a link leaves (the phone) opens it without asking again.
 */
import type { Ask } from '@localix-code/contracts'
import { useRef } from 'react'

import { Button, Key } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { useHost } from '../host.tsx'
import { outsideLink } from '../lib/outside-link.ts'
import type { AskViewProps } from './ask-frame.tsx'
import { AskFrame } from './ask-frame.tsx'

type LinkAsk = Extract<Ask, { kind: 'link' }>

export function LinkAskCard({ ask, session, place }: AskViewProps<LinkAsk>) {
  const host = useHost()
  const link = useRef<HTMLAnchorElement>(null)
  const reply = (kind: 'accept' | 'decline') =>
    host.post({ type: 'answer', session: session.id, ask: ask.id, answer: { kind } })
  return (
    <AskFrame
      place={place}
      label="asks to open a page"
      title={ask.message || 'Open this page'}
      onSubmit={() => link.current?.click()}
      onRefuse={() => reply('decline')}
      refuseLabel="Decline"
      footer={
        <>
          <Button look="quiet" hint="esc" onClick={() => reply('decline')}>
            Decline
          </Button>
          <a
            ref={link}
            className="lx-button lx-button-ink"
            href={outsideLink(ask.url) ?? undefined}
            target="_blank"
            rel="noreferrer"
            data-lx-asked=""
            onClick={() => reply('accept')}
          >
            <Icon name="open" />
            <span className="lx-button-label">Open</span>
            <Key hint="⏎" />
          </a>
        </>
      }
    >
      <p className="lx-ask-url">{ask.url}</p>
    </AskFrame>
  )
}
