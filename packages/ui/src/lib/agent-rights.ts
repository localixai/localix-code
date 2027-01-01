/** What this device may do to the agents of a machine, by the grant it has there. Pure. */

/** What this device may do to agents on the machine, by its grant's decisions. */
export interface AgentRights {
  /** Sign agents in and out (`agents.login`). */
  readonly login: boolean
  /** Add and remove agents (`daemon.update`). */
  readonly manage: boolean
  /** Add one by its command: a program for the machine to run (`mcp.local` too). */
  readonly command: boolean
}

/** The rights a grant's denied decisions leave. */
export const rightsOf = (denied: readonly string[]): AgentRights => ({
  login: !denied.includes('agents.login'),
  manage: !denied.includes('daemon.update'),
  command: !denied.includes('daemon.update') && !denied.includes('mcp.local'),
})
