/**
 * What an agent's sign-in program asks of the person, read from the lines of its screen: the
 * page to open and the code to type there. A program says them as text among its other words; a
 * person should press a button and read a code, not copy a wrapped address out of a terminal.
 * Only an `https` page is offered, named by its site so the person sees where it leads; a
 * program that names none (a menu, a prompt) is answered on its own screen. Reading is by what
 * every such program prints, never by which agent it is.
 */

/** The page a program asks the person to open. */
export interface SignInPage {
  readonly url: string
  /** Its site, as a person reads it: `github.com`. */
  readonly site: string
  /** It comes back to the machine's own loopback: it ends only in a browser on that machine. */
  readonly loopback: boolean
}

export type SignInPaste = 'url' | 'code' | 'secret'

export interface SignInRead {
  readonly page: SignInPage | null
  /** The code to type on the page, where the program names one. */
  readonly code: string | null
  /** It says it opened the page in a browser itself, on the computer it runs on. */
  readonly browser: boolean
  /** What the program asks the person to paste or type back into its terminal, when it does. */
  readonly paste?: SignInPaste
}

const ADDRESS = /https:\/\/[^\s"'<>`]+/gu
/** What an address in a sentence ends with that is the sentence's, not its own. */
const TAIL = /[.,;:!?)\]}'"]+$/u
/** A code as device sign-ins show one: groups of capitals and digits joined by hyphens. */
const CODE = /\b[A-Z0-9]{4}(?:-[A-Z0-9]{4,5}){1,2}\b/u
const PASTE_URL =
  /\b(?:paste|enter)\b[^\n]*\b(?:redirect|callback)\b[^\n]*\burl\b|\bpaste\b[^\n]*\burl\b/iu
const PASTE_SECRET =
  /\b(?:paste|enter|input|type)\b[^\n]*\b(?:api[- ]?key|secret|access[- ]?token|token|password)\b|\bapi[- ]?key\s*:/iu
const PASTE_CODE =
  /\b(?:paste|enter)\b[^\n]*\b(?:auth(?:orization|entication)?[- ]?code|verification[- ]?code|code\s+from|code\s+here)\b|\bpaste\b[^\n]*\bcode\b/iu
const BROWSER = /\bopen(?:ing|ed)\b[^\n]*\bbrowser\b/iu
const LOOPBACK_HOSTS: readonly string[] = ['127.0.0.1', 'localhost', '[::1]']

/** Whether the page is told to come back to a loopback address (its `redirect_uri`). */
function comesBackHere(url: URL): boolean {
  const back = url.searchParams.get('redirect_uri')
  if (back === null) return false
  try {
    return LOOPBACK_HOSTS.includes(new URL(back).hostname)
  } catch {
    return false
  }
}

/** The site of an address, as a person reads it; the address itself where it names none. */
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, '') || url
  } catch {
    return url
  }
}

function pageOf(text: string): SignInPage | null {
  const said = text.replace(TAIL, '')
  try {
    const url = new URL(said)
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null
    return { url: said, site: siteOf(said), loopback: comesBackHere(url) }
  } catch {
    return null
  }
}

/** The code on a line that says it is one. */
export function codeOf(line: string): string | null {
  if (!/\bcode\b/iu.test(line)) return null
  return CODE.exec(line)?.[0] ?? null
}

/** What the program's prompt asks to paste or enter into its terminal, when it does. */
function pasteOf(lines: readonly string[], hasDeviceCode: boolean): SignInPaste | null {
  const joined = lines.join('\n')
  if (PASTE_URL.test(joined)) return 'url'
  if (PASTE_SECRET.test(joined)) return 'secret'
  if (!hasDeviceCode && PASTE_CODE.test(joined)) return 'code'
  return null
}

/** Reads the screen's lines (`screenLines`: a wrapped address is one line). */
export function readSignIn(lines: readonly string[]): SignInRead {
  const pages = lines.flatMap((line) => line.match(ADDRESS) ?? []).flatMap((at) => pageOf(at) ?? [])
  const codes = lines.flatMap((line) => codeOf(line) ?? [])
  const page = pages.at(-1) ?? null
  const code = page === null ? null : (codes.at(-1) ?? null)
  const paste = pasteOf(lines, code !== null)
  const browser = lines.some((line) => BROWSER.test(line))
  return { page, code, browser, ...(paste ? { paste } : {}) }
}
