/**
 * Where a person gets Localix Code onto a computer, the same words in every host: the one line
 * that installs localixd (the page's connection screen and its join line, Chrome's setup, the VS
 * Code extension's terminal), the line that also joins the computer to the account, and the place
 * the Mac app comes from.
 */

/** The one command that installs localixd on a computer, the latest release, signature checked. */
export const INSTALL_COMMAND = 'curl -fsSL https://dl.localix.ai/install.sh | sh'

/** Where the Mac app is downloaded from: the product's page, until a download of its own. */
export const MAC_DOWNLOAD = 'https://localix.ai/code/'

/** The one line for a computer without the app (a server, a phone's Termux): it installs localixd,
 *  signs the computer in and turns its remote access on, so nothing is left to type after it. */
export const JOIN_COMMAND = `${INSTALL_COMMAND} -s -- --remote`
