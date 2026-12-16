/**
 * The window's own frames (`window-frame.tsx`): its state, what is pressed in it, in words.
 * Settings' pages while the machine is reached show their rows waiting; a frame may take a
 * story's state into the window (`&story=`), so a phone's width shows it as a phone has it: an
 * agent's menu and Switch Account on a device that manages the machine, and the Agents page on a
 * device with the role Work.
 */
import type { WindowState } from './window-frame.tsx'

type Address = WindowState | `${WindowState}&story=${string}`

const AGENT_MENU = ['Settings', 'Agents', 'Claude Code actions']

export const WINDOWS: readonly (readonly [Address, readonly string[], string])[] = [
  ['skeleton', [], 'First frame, nothing kept'],
  ['skeleton-kept', [], 'First frame, where it last stood'],
  ['no-project', [], 'No project open'],
  ['no-project-connecting', [], 'No project open, connecting'],
  ['no-project-folded', [], 'No project open, side put away'],
  ['no-project-connecting', ['Settings', 'Plan Usage'], 'Plan Usage, connecting'],
  ['no-project-connecting', ['Settings', 'Agents'], 'Agents, connecting'],
  ['no-project-connecting', ['Settings', 'Localix Account'], 'Localix Account, connecting'],
  ['no-project&story=agents-accounts', AGENT_MENU, 'Agents, an agent’s menu'],
  ['no-project&story=agents-accounts', [...AGENT_MENU, 'Switch Account'], 'Agents, Switch Account'],
  ['no-project&story=agents-work', ['Settings', 'Agents'], 'Agents, a device with the role Work'],
  ['no-project&story=agents-registry-long', ['Settings', 'Agents'], 'Agents, the whole registry'],
  ['no-project&story=agents-signin-refused', ['Settings', 'Agents'], 'Agents, a sign-in refused'],
  ['no-project&story=agents-signin-unsaid', ['Settings', 'Agents'], 'Agents, the agent cannot say'],
  ['no-project&story=agents-signin-unknown', ['Settings', 'Agents'], 'Agents, ways not told yet'],
]
