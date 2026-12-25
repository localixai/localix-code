/**
 * Code scrolled sideways ends where its line numbers begin. The numbers stay and the code passes
 * under them; on the window's glass their column has no ground to cover it, so the code, its
 * selection and its carets are cut there instead, by how far they were scrolled.
 */
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

/** How far the code is scrolled, and where it begins to show in its own places. */
const SCROLLED = '--lx-code-scrolled'
const SHOWN_FROM = '--lx-code-from'
/** Farther than any code goes. */
const FAR = '9999999px'
const from = `var(${SHOWN_FROM}, -${FAR})`

export const UNDER_NUMBERS: Extension = [
  EditorView.domEventObservers({
    // Written on the scroller: a style of the content's own would read as a change of its text.
    scroll: (_event, { scrollDOM, contentDOM }) => {
      const by = scrollDOM.scrollLeft
      if (by <= 0) {
        scrollDOM.style.removeProperty(SCROLLED)
        scrollDOM.style.removeProperty(SHOWN_FROM)
        return
      }
      scrollDOM.style.setProperty(SCROLLED, `${by}px`)
      scrollDOM.style.setProperty(SHOWN_FROM, `${by + contentDOM.offsetLeft}px`)
    },
  }),
  EditorView.theme({
    '.cm-content': { clipPath: `inset(0 0 0 var(${SCROLLED}, 0px))` },
    // A layer is a point its marks stand around: its cut is a side, open every other way.
    '.cm-layer': {
      clipPath: `polygon(${from} -${FAR}, ${FAR} -${FAR}, ${FAR} ${FAR}, ${from} ${FAR})`,
    },
  }),
]
