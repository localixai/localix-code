/**
 * An agent's state as the daemon says it, in a person's words where one reads otherwise: an agent
 * whose own program the computer does not find (`missing`) is "not installed", the same in the
 * picker's rail, its pane and the agents panel. Any other state is said as it came.
 */

/** The daemon's states of an agent whose own program is not on the computer. */
const NOT_INSTALLED: ReadonlySet<string> = new Set(['missing'])

/** Whether `state` is an agent whose program is not installed: no reinstall of ours mends it. */
export const notInstalled = (state: string): boolean => NOT_INSTALLED.has(state)

/** The state in words, after the agent's name ("Codex is not installed"). */
export const stateSaid = (state: string): string => (notInstalled(state) ? 'not installed' : state)
