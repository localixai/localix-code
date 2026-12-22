/**
 * The address of a web page in a field: the page's address at rest, the person's words while they
 * type. A typed address goes where `typedAddress` says (a bare local host over http, any other over
 * https); words that are no address are marked and stay in the field. Escape gives the field back
 * its page's address. In a phone's head it takes the keys as it comes (`fresh`) and says when the
 * person is done with it.
 */
import { useEffect, useRef, useState } from 'react'

import { typedAddress } from './page-address.ts'
import type { Going } from './web-pages.ts'

export function AddressField(props: {
  readonly url: string
  readonly go: (where: Going) => void
  readonly fresh?: boolean
  readonly done?: () => void
}) {
  const [typed, setTyped] = useState<string | null>(null)
  const [wrong, setWrong] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const { fresh } = props
  useEffect(() => {
    if (fresh === true) field.current?.focus({ preventScroll: true })
  }, [fresh])
  return (
    <input
      ref={field}
      className="lx-input lx-web-address"
      aria-label="Address"
      aria-invalid={wrong || undefined}
      placeholder="Address"
      value={typed ?? props.url}
      spellCheck={false}
      autoComplete="off"
      autoCapitalize="off"
      autoCorrect="off"
      inputMode="url"
      enterKeyHint="go"
      onFocus={(event) => event.currentTarget.select()}
      onBlur={() => {
        setTyped(null)
        setWrong(false)
        props.done?.()
      }}
      onChange={(event) => {
        setTyped(event.currentTarget.value)
        setWrong(false)
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          event.preventDefault()
          setTyped(null)
          setWrong(false)
          event.currentTarget.blur()
        } else if (event.key === 'Enter') {
          event.preventDefault()
          const url = typedAddress(typed ?? props.url)
          if (url === null) return setWrong(true)
          props.go({ url })
          setTyped(null)
          event.currentTarget.blur()
        }
      }}
    />
  )
}
