/**
 * Where a person gets Localix Code onto a computer, the same words in every host: the one line
 * that installs localixd (the page's connection screen and its join line, Chrome's setup, the VS
 * Code extension's terminal), the places the Mac app and the VS Code extension come from, and the
 * lines for a computer without the app.
 */

/** The one command that installs localixd on a computer, the latest release, signature checked. */
export const INSTALL_COMMAND = 'curl -fsSL https://dl.localix.ai/install.sh | sh'

/** Where the Mac app is downloaded from: the product's page, until a download of its own. */
export const MAC_DOWNLOAD = 'https://localix.ai/code/'

/** Localix Code for VS Code, where the editor's own marketplace lists it. */
export const VSCODE_LISTING =
  'https://marketplace.visualstudio.com/items?itemName=localix.localix-code'

/** Without the app (a server, the command line, TERM-150): the install, the sign-in, and remote
 *  access turned on, in the order they are run. The one place the engine is named. */
export const WITHOUT_THE_APP = [INSTALL_COMMAND, 'localixd login', 'localixd remote on'] as const
