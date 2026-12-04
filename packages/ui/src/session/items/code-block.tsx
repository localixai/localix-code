/**
 * A fenced code block in the agent's answer, in flowdown's frame: a bar with the file the fence
 * names (a link when it is one here) and the language, and on hover or focus the actions the
 * editor's chat gives a block: Copy, Insert at Cursor, Insert into New File, and Insert into
 * Terminal for a shell's languages. A fence names its file as ```` ```ts title=src/a.ts ```` or
 * ```` ```src/a.ts ````. The code inside is still flowdown's, highlighted in the theme's hues.
 */
import { childrenToText, getLanguage } from '@localix-ai/flowdown/react'
import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { Children, isValidElement, useState } from 'react'

import { useCan } from '../../abilities.tsx'
import { useHost } from '../../host.tsx'
import { Icon } from '../../icons/icon.tsx'
import type { IconName } from '../../lib/icon-names.ts'
import { isPathLike, splitLines } from '../../lib/linkify.ts'
import { codeContext } from '../../lib/vscode-context.ts'
import { PathLink } from '../links/path-link.tsx'

type PreProps = ComponentPropsWithoutRef<'pre'> & { readonly node?: unknown }

interface Fence {
  readonly language: string | null
  readonly title: string | null
  readonly text: string
}

/** Languages whose block can be run as typed: they get Insert into Terminal. */
const SHELLS: ReadonlySet<string> = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'shell',
  'console',
  'shellsession',
  'powershell',
  'pwsh',
  'ps1',
])

/** What a `<pre>`'s one `<code>` says: its language, the file its fence names, its text. */
function readFence(children: ReactNode): Fence {
  const [only] = Children.toArray(children)
  if (!isValidElement<{ className?: string; 'data-title'?: string; children?: ReactNode }>(only)) {
    return { language: null, title: null, text: childrenToText(children) }
  }
  const named = getLanguage(only.props.className) ?? null
  const text = childrenToText(only.props.children).replace(/\n$/, '')
  const title = only.props['data-title'] ?? null
  // ```src/a.ts: the info string is the file, its extension the language.
  if (!title && named && /[\\/]/.test(named) && isPathLike(named)) {
    return { language: /\.(\w+)$/.exec(splitLines(named).path)?.[1] ?? null, title: named, text }
  }
  return { language: named, title, text }
}

/** The command a shell block runs: a session's `$ ` prompts are dropped, its output left out. */
function commandOf(text: string, language: string | null): string {
  const lines = text.split('\n')
  const prompted = lines.filter((line) => line.startsWith('$ '))
  if (language === 'console' || language === 'shellsession' || prompted.length > 0) {
    return prompted.length > 0 ? prompted.map((line) => line.slice(2)).join('\n') : text
  }
  return text
}

function Action(props: {
  readonly icon: IconName
  readonly label: string
  readonly run: () => void
  readonly onLeave?: () => void
}) {
  return (
    <button
      type="button"
      className="lx-code-action"
      aria-label={props.label}
      title={props.label}
      onClick={props.run}
      onMouseLeave={props.onLeave}
      onBlur={props.onLeave}
    >
      <Icon name={props.icon} size={13} />
    </button>
  )
}

function Actions({ fence }: { readonly fence: Fence }) {
  const host = useHost()
  const [copied, setCopied] = useState(false)
  const insert = useCan('code.insert')
  const toFile = useCan('code.file')
  const toTerminal = useCan('code.terminal')
  const { text, language } = fence
  return (
    <span className="lx-code-actions">
      <Action
        icon={copied ? 'check' : 'copy'}
        label={copied ? 'Copied' : 'Copy'}
        run={() => {
          host.post({ type: 'copy', text })
          setCopied(true)
        }}
        onLeave={() => setCopied(false)}
      />
      {insert ? (
        <Action
          icon="insert"
          label="Insert at Cursor"
          run={() => host.post({ type: 'code.insert', text })}
        />
      ) : null}
      {toFile ? (
        <Action
          icon="file-plus"
          label="Insert into New File"
          run={() => host.post({ type: 'code.file', text, language })}
        />
      ) : null}
      {toTerminal && language && SHELLS.has(language.toLowerCase()) ? (
        <Action
          icon="terminal"
          label="Insert into Terminal"
          run={() => host.post({ type: 'code.terminal', text: commandOf(text, language) })}
        />
      ) : null}
    </span>
  )
}

function Title({ title }: { readonly title: string }) {
  const plain = <span className="fd-code-title">{title}</span>
  if (!isPathLike(title)) return plain
  return (
    <span className="fd-code-title">
      <PathLink text={title}>{title}</PathLink>
    </span>
  )
}

export function CodeBlock({ node: _node, children, ...props }: PreProps) {
  const fence = readFence(children)
  return (
    <figure
      className="fd-code lx-code"
      data-language={fence.language ?? undefined}
      data-vscode-context={codeContext(fence.text, fence.language)}
    >
      <figcaption className="fd-code-bar">
        {fence.title ? <Title title={fence.title} /> : null}
        {fence.language ? <span className="fd-code-language">{fence.language}</span> : null}
        <Actions fence={fence} />
      </figcaption>
      <pre {...props}>{children}</pre>
    </figure>
  )
}
