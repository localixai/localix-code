/**
 * The agents a server of this phone may hold, as a person names them: the host's words, since the
 * ui names no agent itself (S21). The same names the shell's catalog gives (`local_catalog`).
 */
import type { AgentNames } from '@localix-code/ui'

export const AGENT_NAMES: AgentNames = {
  claude: 'Claude Code',
  codex: 'Codex',
  llx: 'Localix CLI',
}
