/**
 * The agent's answer: a document at full width with no frame, drawn by flowdown as it streams.
 * Once it settles, a quiet Copy appears under it on hover or focus.
 */
import type { TextItem } from '@localix-code/contracts'
import { memo, useState } from 'react'

import { Icon } from '../../icons/icon.tsx'
import { messageContext } from '../../lib/vscode-context.ts'
import { useSessionScope } from '../session-context.tsx'
import { Markdown } from './markdown.tsx'

export const AgentText = memo(function AgentText({ item }: { readonly item: TextItem }) {
  const scope = useSessionScope()
  const [copied, setCopied] = useState(false)
  return (
    <div
      className="lx-agent"
      data-vscode-context={item.streaming ? undefined : messageContext(item.markdown)}
    >
      <Markdown text={item.markdown} streaming={item.streaming} reply={item.id} />
      {item.streaming ? null : (
        <div className="lx-agent-actions">
          <button
            type="button"
            className="lx-ghost-button"
            onClick={() => {
              scope.post({ type: 'copy', text: item.markdown })
              setCopied(true)
            }}
            onBlur={() => setCopied(false)}
            onMouseLeave={() => setCopied(false)}
          >
            <Icon name={copied ? 'check' : 'copy'} size={12} />
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      )}
    </div>
  )
})
