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
  ['remote-off', [], 'A computer with remote access off'],
  ['offline', [], 'A computer offline'],
  ['needs-update', [], 'A computer that needs an update'],
  ['not-let-in', [], 'A computer that has not let this device in'],
  ['offline-offer', [], 'A computer offline, another ready offered'],
  ['project-remote-off', [], 'A project’s new chat, remote access off'],
  ['project-offline', [], 'A project’s new chat, its computer offline'],
  ['project-needs-update', [], 'A project’s new chat, its computer needs an update'],
  ['chat-remote-off', [], 'An open chat, remote access off'],
  ['chat-offline', [], 'An open chat, its computer offline'],
  ['chat-needs-update', [], 'An open chat, its computer needs an update'],
  ['computers', ['Settings', 'Computers'], 'Computers'],
  ['computers', ['Settings', 'Computers', 'Build box'], 'Computers, one offline'],
  ['computers', ['Settings', 'Computers', 'StudioIn use'], 'Computers, the one in use'],
  ['remote-off', ['Settings', 'Computers'], 'Computers, the one in use with remote access off'],
  [
    'remote-off',
    ['Settings', 'Computers', 'StudioRemote access off'],
    'The computer in use, remote access off',
  ],
  ['this-off', ['Settings', 'Computers', 'StudioIn use'], 'This Computer, remote access off'],
  ['this-on', ['Settings', 'Computers', 'StudioIn use'], 'This Computer, remote access on'],
  ['this-signed-out', ['Settings', 'Computers', 'StudioIn use'], 'This Computer, signed out'],
  ['this-signing-in', ['Settings', 'Computers', 'StudioIn use'], 'This Computer, signing in'],
  [
    'this-on',
    ['Settings', 'Computers', 'StudioIn use', 'Open on Your Phone'],
    'Open on Your Phone',
  ],
  // A desktop's window alone (its foot asks it; a phone's has none): at a phone's width the window.
  ['first-run', [], 'First run, Remote Access'],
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
