/**
 * A notice the core put in the transcript (the daemon restarted, a prompt could not be sent): one
 * quiet line with a glyph in its level's tone. Errors are announced to screen readers. One that
 * says the agent must be signed in offers Sign In, which opens the agents panel.
 */
import type { NoticeItem, NoticeLevel } from '@localix-code/contracts'
import { memo } from 'react'

import { useShowAgents } from '../../home/history.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { IconName } from '../../lib/icon-names.ts'

const LEVELS: {
  readonly [L in NoticeLevel]: { readonly icon: IconName; readonly role: 'note' | 'alert' }
} = {
  info: { icon: 'info', role: 'note' },
  warning: { icon: 'warn', role: 'note' },
  error: { icon: 'warn', role: 'alert' },
}

export const Notice = memo(function Notice({ item }: { readonly item: NoticeItem }) {
  const level = LEVELS[item.level]
  const showAgents = useShowAgents()
  return (
    <div className="lx-notice" data-level={item.level} role={level.role}>
      <Icon name={level.icon} size={12} />
      <span>{item.text}</span>
      {item.signIn && showAgents ? (
        <button type="button" className="lx-link-button" onClick={showAgents}>
          Sign In
        </button>
      ) : null}
    </div>
  )
})
