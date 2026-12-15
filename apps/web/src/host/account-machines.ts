/**
 * The account's machines as the relay lists them (`GET /v1/machines` with the page's token;
 * localix-platform `docs/RELAY.md`, "Machines"): the machines on their link now, parsed at the
 * edge. Which of them the page may reach is the trust log's, read by the connection itself; this
 * list only says who is there to try.
 */

import type { Fetch } from './account-config.ts'

/** A machine on its link. */
export interface AccountMachine {
  /** Its device id: 32 lower-case hex characters. */
  readonly device: string
  readonly name: string
  readonly hostname: string
  readonly version: string
  /** Unix seconds its link came. */
  readonly since: number
}

/** Why the list could not be read. */
export class MachinesError extends Error {
  constructor(readonly status: number) {
    super(`the relay's machines answered ${status}`)
  }
}

/** Whether `id` is a device id: 32 lower-case hex characters, however a host was told it. */
export const isDevice = (id: string): boolean => /^[0-9a-f]{32}$/.test(id)

function machineOf(value: unknown): AccountMachine | null {
  if (typeof value !== 'object' || value === null) return null
  const m = value as Record<string, unknown>
  const { device, name, hostname, version, since } = m
  const fine =
    typeof device === 'string' &&
    isDevice(device) &&
    typeof name === 'string' &&
    typeof hostname === 'string' &&
    typeof version === 'string' &&
    typeof since === 'number'
  return fine ? { device, name, hostname, version, since } : null
}

/** The machines of an answer's body, or null when it is not a list of them. */
export function readMachines(text: string): AccountMachine[] | null {
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch {
    return null
  }
  if (!Array.isArray(value)) return null
  const machines = value.map(machineOf)
  return machines.every((m) => m !== null) ? machines : null
}

/** The account's machines on their link now, asked of `relay` with `token`. */
export async function accountMachines(
  relay: string,
  token: string,
  fetcher: Fetch = (url, init) => fetch(url, init),
): Promise<AccountMachine[]> {
  const answer = await fetcher(`${relay.replace(/\/+$/, '')}/v1/machines`, {
    headers: { authorization: `Bearer ${token}` },
  })
  const machines = answer.ok ? readMachines(await answer.text()) : null
  if (machines === null) throw new MachinesError(answer.status)
  return machines
}
