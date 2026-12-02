//! ACP errors often carry the useful cause under a generic JSON-RPC message.

/** An error as an answer carries it: its code and message, and whatever its `data` holds. */
export interface Failure {
  readonly code?: unknown
  readonly message?: unknown
  readonly data?: unknown
}

/** The fields of an error's `data` that may say its cause, each read for what it is. */
interface Said {
  readonly reason?: unknown
  readonly details?: unknown
  readonly error?: unknown
  readonly message?: unknown
  readonly detail?: unknown
}

const nonempty = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined
const saidIn = (data: unknown): Said => (typeof data === 'object' && data !== null ? data : {})

export function errorDetail(error: Failure | null | undefined): string {
  const data = error?.data
  const said = saidIn(data)
  return nonempty(said.reason) || nonempty(said.details) || nonempty(said.error) || nonempty(said.message)
    || nonempty(said.detail) || nonempty(data) || nonempty(error?.message)
    || (typeof error?.code === 'number' ? `The agent returned error ${error.code}.` : 'The agent sent no error details.')
}

export function errorSummary(detail: string): string {
  const line = detail.split('\n').find((word) => word.trim())?.trim() || ''
  return line.length > 240 ? `${line.slice(0, 239)}…` : line
}
