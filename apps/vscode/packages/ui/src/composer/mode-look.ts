/**
 * The glyph a mode is drawn with, read from its value and name the way people name modes: asking
 * first is a lock, accepting edits a pencil, planning a list, deciding alone a sparkle, and full
 * access (permissions bypassed) a shield in the warning colour. Pure.
 */

export interface ModeLook {
  /** A codicon's own name. */
  readonly codicon: string
  /** Full access: drawn in the warning colour. */
  readonly danger: boolean
}

const LOOKS: readonly { readonly words: RegExp; readonly look: ModeLook }[] = [
  {
    words: /bypass|full|yolo|danger|dont.?ask|never.?ask|unrestricted/,
    look: { codicon: 'shield', danger: true },
  },
  { words: /plan/, look: { codicon: 'list-unordered', danger: false } },
  { words: /accept|edit/, look: { codicon: 'edit', danger: false } },
  { words: /auto|agent/, look: { codicon: 'sparkle', danger: false } },
  { words: /build|code|write/, look: { codicon: 'tools', danger: false } },
  { words: /default|ask|supervis|read|manual|review/, look: { codicon: 'lock', danger: false } },
]

const OTHER: ModeLook = { codicon: 'symbol-event', danger: false }

export function modeLook(value: string, name: string): ModeLook {
  const text = `${value} ${name}`.toLowerCase()
  return LOOKS.find((each) => each.words.test(text))?.look ?? OTHER
}
