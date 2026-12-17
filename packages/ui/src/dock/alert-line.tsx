/**
 * The line over the composer that says an alert (`alert.ts`): its glyph in its tone, its words
 * wrapped to as many lines as they need (never cut: what says what is wrong is read whole), and at
 * its end the recommended action and, where it may be hidden, ×, each whole. Errors are announced
 * to screen readers; warnings are a status.
 */
import { Button, IconButton, LinkButton } from '../controls/button.tsx'
import { Icon } from '../icons/icon.tsx'
import type { Alert, AlertTone } from './alert.ts'

const ROLE: { readonly [T in AlertTone]: 'alert' | 'status' } = {
  error: 'alert',
  warning: 'status',
  offer: 'status',
  tip: 'status',
}

export function AlertLine({ alert }: { readonly alert: Alert }) {
  return (
    <div className="lx-quota-warning lx-alert" data-level={alert.tone} role={ROLE[alert.tone]}>
      {alert.icon ? <Icon name={alert.icon} size={14} /> : null}
      <div className="lx-alert-words">
        <span className="lx-quota-warning-text">{alert.text}</span>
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
