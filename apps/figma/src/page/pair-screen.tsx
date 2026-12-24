/**
 * The first screen of the plugin: this computer's localixd lets in only a device it knows, and
 * Figma gives a plugin no way to start a program or to prove who it is, so the person carries a
 * code across once. The one command that makes the code, a field for it, and Connect; how to get
 * Localix Code one step away. It is the product's own first screen (`FirstLook`), no look of its own.
 */
import { INSTALL_COMMAND, MAC_DOWNLOAD } from '@localix-code/contracts'
import type { Paired } from '@localix-code/transport-relay'
import { PairError, pairThisComputer, scriptCrypto } from '@localix-code/transport-relay'
import {
  Button,
  CopyCommand,
  FirstHint,
  FirstHow,
  FirstLook,
  FirstMore,
  FirstPage,
  Stack,
} from '@localix-code/ui'
import { useState } from 'react'

import type { Why } from './words.ts'
import { BROKEN, FAILURES, PAIR_COMMAND, TITLES } from './words.ts'

/** What localixd calls this device, in its list of those it lets in. */
const DEVICE = 'Figma'

export interface PairScreenProps {
  readonly why: Why
  /** localixd's own address on this computer. */
  readonly address: string
  readonly paired: (pairing: Paired) => void
  readonly browse: (url: string) => void
}

type State = { readonly at: 'asking'; readonly problem: string | null } | { readonly at: 'pairing' }

/** What to say of a pairing that failed: its own way of failing, or the page's own fault as it is. */
const failureOf = (error: unknown): string =>
  error instanceof PairError ? FAILURES[error.failure] : `${BROKEN} ${String(error)}`

export function PairScreen({ why, address, paired, browse }: PairScreenProps) {
  const [code, setCode] = useState('')
  const [state, setState] = useState<State>({ at: 'asking', problem: null })
  const pairing = state.at === 'pairing'
  const problem = state.at === 'asking' ? state.problem : null
  const connect = (): void => {
    if (pairing || code.trim() === '') return
    setState({ at: 'pairing' })
    pairThisComputer(scriptCrypto, { address, code, name: DEVICE }).then(paired, (error: unknown) =>
      setState({ at: 'asking', problem: failureOf(error) }),
    )
  }
  const { title, lead } = TITLES[why]
  return (
    <FirstPage>
      <FirstLook title={title} lead={lead}>
        <FirstHow label="Make a code">
          <CopyCommand command={PAIR_COMMAND} label="Copy the command" whole />
        </FirstHow>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            connect()
          }}
        >
          <Stack>
            <input
              className="lx-input"
              type="text"
              aria-label="Code"
              aria-invalid={problem === null ? undefined : true}
              aria-describedby="pair-said"
              placeholder="XXXX-XXXX-XXXX"
              value={code}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => {
                setCode(event.target.value)
                setState((now) => (now.at === 'asking' ? { at: 'asking', problem: null } : now))
              }}
            />
            <Button look="ink" block disabled={pairing || code.trim() === ''} onClick={connect}>
              {pairing ? 'Connecting…' : 'Connect'}
            </Button>
          </Stack>
        </form>
        <div id="pair-said">
          {problem === null ? (
            <FirstHint status>The code works once and lasts ten minutes.</FirstHint>
          ) : (
            <FirstHint problem>{problem}</FirstHint>
          )}
        </div>
        <FirstMore summary="Get Localix Code">
          <FirstHow>
            <FirstHint>On a Mac, the app sets everything up as it opens.</FirstHint>
            <Button look="quiet" block onClick={() => browse(MAC_DOWNLOAD)}>
              Download Localix Code
            </Button>
            <FirstHint>Or in a terminal, on macOS and Linux:</FirstHint>
            <CopyCommand command={INSTALL_COMMAND} label="Copy the install command" whole />
          </FirstHow>
        </FirstMore>
      </FirstLook>
    </FirstPage>
  )
}
