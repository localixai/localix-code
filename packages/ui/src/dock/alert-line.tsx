/**
 * The line over the composer that says an alert (`alert.ts`): its glyph in its tone, its words on
 * one line that scrolls sideways when they are longer than the room (the ui's sideways row,
 * `.lx-across`: never wrapped, never cut, the edge with more past it faded), and at its end, out of
 * what scrolls, the recommended action and, where it may be hidden, ×, each whole. Errors are
 * announced to screen readers; warnings are a status.
 */
import { useRef } from 'react'

import { Button, IconButton, LinkButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { useEdges } from '../lib/use-edges.ts'
import type { Alert, AlertTone } from './alert.ts'

const ROLE: { readonly [T in AlertTone]: 'alert' | 'status' } = {
  error: 'alert',
  warning: 'status',
  offer: 'status',
  tip: 'status',
}

export function AlertLine({ alert }: { readonly alert: Alert }) {
  const words = useRef<HTMLDivElement>(null)
  const edges = useEdges(words)
  return (
    <div className="lx-quota-warning lx-alert" data-level={alert.tone} role={ROLE[alert.tone]}>
      {alert.icon ? <Icon name={alert.icon} size={14} /> : null}
      <div
        ref={words}
        className="lx-alert-words lx-across"
        data-fade-start={edges.start ? '' : undefined}
        data-fade-end={edges.end ? '' : undefined}
      >
        <span>{alert.text}</span>
        {alert.aside ? <span className="lx-alert-aside">{alert.aside}</span> : null}
      </div>
      {alert.action ? <Action action={alert.action} /> : null}
      {alert.hide ? <IconButton icon="cross" label="Hide" size="sm" onClick={alert.hide} /> : null}
    </div>
  )
}

function Action({ action }: { readonly action: NonNullable<Alert['action']> }) {
  if ('href' in action) return <LinkButton href={action.href}>{action.label}</LinkButton>
  return (
    <Button look="quiet" onClick={action.run}>
      {action.label}
    </Button>
  )
}
