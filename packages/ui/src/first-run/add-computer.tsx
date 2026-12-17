/**
 * Add Your Computer (TERM-150): the new chat of an account with no computer, or whose computers
 * are all gone, drawn as the first screens are (`FirstLook`). What a computer is for in one
 * sentence; the primary, Download for Mac; a second way, Localix Code for VS Code; and, closed at
 * first, Without the App: the three lines a server or the command line runs, each copyable. Once
 * Localix Code on a computer is signed in to this account, the computer shows here by itself (the
 * host reads the list again as the page is shown). Only under that disclosure is the engine named.
 */
import { MAC_DOWNLOAD, VSCODE_LISTING, WITHOUT_THE_APP } from '@localix-code/contracts'

import { LinkButton } from '../controls/button.tsx'
import { CopyCommand } from '../controls/copy-command.tsx'
import { FirstHint, FirstHow, FirstMore } from './first-parts.tsx'
import { FirstLook } from './first-screen.tsx'

/** How each line under the disclosure is named for its Copy. */
const COPY_LABELS = [
  'Copy the install line',
  'Copy the sign-in line',
  'Copy the remote access line',
]

export function AddComputer() {
  return (
    <div className="lx-first">
      <div className="lx-first-step">
        <FirstLook
          title="Add Your Computer"
          lead="Your agents run on your computer. Sign in to Localix Code there with this account, and it shows here."
        >
          <LinkButton href={MAC_DOWNLOAD} look="ink" block>
            Download for Mac
          </LinkButton>
          <LinkButton href={VSCODE_LISTING} block>
            Localix Code for VS Code
          </LinkButton>
          <FirstMore summary="Without the App">
            <FirstHow label="On a server or from the command line">
              <FirstHint>On a server, or from the command line:</FirstHint>
              {WITHOUT_THE_APP.map((line, index) => (
                <CopyCommand key={line} command={line} label={COPY_LABELS[index]} />
              ))}
            </FirstHow>
          </FirstMore>
        </FirstLook>
      </div>
    </div>
  )
}
