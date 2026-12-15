/**
 * A short code typed digit by digit, as another screen shows it (a device's six digits): one
 * real field under a row of cells, so typing, deleting, pasting the whole code and the system's
 * one-time-code fill all work as in any field, and the cells only draw what it holds. The cell
 * the next digit goes into carries the caret; a full code has none. The field keeps digits only.
 */
import type { RefObject } from 'react'

export function CodeCells(props: {
  readonly length: number
  readonly value: string
  readonly set: (value: string) => void
  readonly label: string
  readonly inputRef?: RefObject<HTMLInputElement | null>
  readonly disabled?: boolean
}) {
  const { length, value } = props
  const cells = Array.from({ length }, (_, at) => value[at] ?? '')
  const half = length % 2 === 0 ? length / 2 : -1
  return (
    <span className="lx-code-cells" data-disabled={props.disabled === true}>
      <input
        ref={props.inputRef}
        className="lx-code-field"
        aria-label={props.label}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]*"
        spellCheck={false}
        maxLength={length}
        disabled={props.disabled}
        value={value}
        onChange={(event) => props.set(event.target.value.replace(/\D/g, '').slice(0, length))}
      />
      {cells.map((digit, at) => (
        <span
          // The cells are fixed places, never reordered: their place is their key.
          key={at}
          className="lx-code-cell"
          data-gap={at === half ? true : undefined}
          data-next={at === value.length ? true : undefined}
          aria-hidden="true"
        >
          {/* Keyed by the digit, so one typed (or changed) settles in afresh (`lx-digit-in`). */}
          {digit === '' ? null : (
            <span key={digit} className="lx-code-digit">
              {digit}
            </span>
          )}
        </span>
      ))}
    </span>
  )
}

/** A code shown in the same cells, to be read and typed elsewhere: no field, no caret. */
export function CodeShown(props: { readonly code: string; readonly label: string }) {
  const half = props.code.length % 2 === 0 ? props.code.length / 2 : -1
  return (
    <span className="lx-code-cells" role="img" aria-label={`${props.label}: ${props.code}`}>
      {props.code.split('').map((digit, at) => (
        // The cells are fixed places, never reordered: their place is their key.
        <span key={at} className="lx-code-cell" data-gap={at === half ? true : undefined}>
          {digit}
        </span>
      ))}
    </span>
  )
}
