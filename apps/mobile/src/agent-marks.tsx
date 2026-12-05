/**
 * The agents' own marks where the app names them before any server answers (the first screen,
 * the agents a phone's server adds): Claude Code's and Codex's, and Localix CLI's monogram as the
 * Agents page draws it. Each fits a row's icon place and takes the theme's icon colour.
 */
import { HarnessIcon } from '@localix-code/ui'
import type { ComponentType } from 'react'

import type { AgentKey } from './local-wire.ts'
import claude from './marks/claude.svg?raw'
import codex from './marks/codex.svg?raw'

type Glyph = ComponentType<{ className?: string }>

const mark =
  (svg: string | null, name: string): Glyph =>
  ({ className }) => (
    <span className={`${className ?? ''} inline-flex items-center justify-center`}>
      <HarnessIcon svg={svg} name={name} size={22} />
    </span>
  )

export const AGENT_MARK: { readonly [A in AgentKey]: Glyph } = {
  claude: mark(claude, 'Claude Code'),
  codex: mark(codex, 'Codex'),
  llx: mark(null, 'Localix CLI'),
}
