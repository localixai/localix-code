/**
 * The intents of the parts that keep their own (the person's terminals, the Localix Account, the
 * tasks, the machine's devices, its agents, an agent's account), gathered for the bridge's one list and union: each part names its own beside its view.
 */
import { AGENT_ACCOUNT_INTENT_NAMES, type AgentAccountIntent } from './agent-accounts.ts'
import { AGENT_INTENT_NAMES, type AgentIntent } from './agent-intents.ts'
import { ACCOUNT_INTENT_NAMES, type AccountIntent } from './localix-account.ts'
import { DEVICE_INTENT_NAMES, type DeviceIntent } from './machine.ts'
import { TASK_INTENT_NAMES, type TaskIntent } from './tasks.ts'
import { TERMINAL_INTENT_NAMES, type TerminalIntent } from './terminals.ts'

export const MODULE_INTENT_NAMES = [
  ...TERMINAL_INTENT_NAMES,
  ...ACCOUNT_INTENT_NAMES,
  ...TASK_INTENT_NAMES,
  ...DEVICE_INTENT_NAMES,
  ...AGENT_ACCOUNT_INTENT_NAMES,
  ...AGENT_INTENT_NAMES,
] as const

export type ModuleIntent =
  | TerminalIntent
  | AccountIntent
  | TaskIntent
  | DeviceIntent
  | AgentAccountIntent
  | AgentIntent
