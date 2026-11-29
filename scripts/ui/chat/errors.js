//! ACP errors often carry the useful cause under a generic JSON-RPC message.
const nonempty = (value) => typeof value === 'string' && value.trim() ? value.trim() : undefined

export function errorDetail(error) {
  const data = error?.data
  return nonempty(data?.reason) || nonempty(data?.details) || nonempty(data?.error) || nonempty(data?.message)
    || nonempty(data?.detail) || nonempty(data) || nonempty(error?.message)
    || (typeof error?.code === 'number' ? `The agent returned error ${error.code}.` : 'The agent sent no error details.')
}

export function errorSummary(detail) {
  const line = detail.split('\n').find((word) => word.trim())?.trim() || ''
  return line.length > 240 ? `${line.slice(0, 239)}…` : line
}
