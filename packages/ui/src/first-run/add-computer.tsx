/**
 * Add Your Computer (TERM-150): the new chat of an account with no computer, or whose computers
 * are all gone, drawn as the first screens are (`FirstLook`), centred and steady. One short
 * sentence; the primary, Download for Mac (or Open Localix Code where it is already on this
 * computer); a second way, Localix Code for VS Code; and, closed at first, Without the App: the
 * three lines a server runs, as one script with one Copy. What it opens lies under the column
 * without moving it. Only under that disclosure is the engine named.
 */
import {
  APP_REMOTE_LINK,
  MAC_DOWNLOAD,
  VSCODE_LISTING,
  WITHOUT_THE_APP,
} from '@localix-code/contracts'

import { LinkButton } from '../controls/button.tsx'
import { CopyButton } from '../controls/copy-command.tsx'
import { FirstMore } from './first-parts.tsx'
import { FirstLook } from './first-screen.tsx'

/** The three lines as one script: each on its own row, never wrapped, copied together. */
function Script() {
  return (
    <div className="lx-first-script" aria-label="On a server or from the command line">
      <pre>
        <code>
          {WITHOUT_THE_APP.map((line) => (
            <span key={line} className="lx-first-script-line">
              {line}
              {'\n'}
            </span>
          ))}
        </code>
      </pre>
      <CopyButton
        text={WITHOUT_THE_APP.join('\n')}
        label="Copy the commands"
        small
        copy={undefined}
      />
    </div>
  )
}

export function AddComputer({ installed = false }: { readonly installed?: boolean }) {
  return (
    <div className="lx-first" data-steady="">
      <div className="lx-first-step">
        <FirstLook
          title="Add Your Computer"
          lead={
            installed
              ? 'Open Localix Code and sign in with this account. It appears here.'
              : 'Install Localix Code and sign in with this account. It appears here.'
          }
        >
          {installed ? (
            <LinkButton href={APP_REMOTE_LINK} look="ink" block>
              Open Localix Code
            </LinkButton>
          ) : (
            <LinkButton href={MAC_DOWNLOAD} look="ink" block>
              Download for Mac
            </LinkButton>
          )}
          <LinkButton href={VSCODE_LISTING} block>
            Localix Code for VS Code
          </LinkButton>
          <FirstMore summary="Without the App">
            <Script />
          </FirstMore>
        </FirstLook>
      </div>
    </div>
  )
}
