/**
 * The line over the composer that says an alert (`alert.ts`): its glyph in its tone, its words on
 * one line that scrolls sideways when they are longer than the line (an edge with more past it
 * fades), and at its end the recommended action and, where it may be hidden, ×. Errors are
 * announced to screen readers; warnings are a status.
 */
import { useRef } from 'react'

import { Button, IconButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import { useEdges } from '../lib/use-edges.ts'
import type { Alert, AlertTone } from './alert.ts'

const ROLE: { readonly [T in AlertTone]: 'alert' | 'status' } = {
  error: 'alert',
  warning: 'status',
  offer: 'status',
}

export function AlertLine({ alert }: { readonly alert: Alert }) {
  const words = useRef<HTMLDivElement>(null)
  const edges = useEdges(words)
  return (
    <div className="lx-quota-warning lx-alert" data-level={alert.tone} role={ROLE[alert.tone]}>
      <Icon name={alert.icon} size={14} />
      <div
        ref={words}
        className="lx-alert-words"
        data-fade-start={edges.start ? '' : undefined}
        data-fade-end={edges.end ? '' : undefined}
      >
        <span className="lx-quota-warning-text">{alert.text}</span>
        {alert.aside ? <span className="lx-alert-aside">{alert.aside}</span> : null}
      </div>
      {alert.action ? (
        <Button look="quiet" onClick={alert.action.run}>
          {alert.action.label}
        </Button>
      ) : null}
      {alert.hide ? <IconButton icon="cross" label="Hide" size="sm" onClick={alert.hide} /> : null}
    </div>
  )
}
