/**
 * Find in a page (TERM-136), run in Localix's own content world, never the page's: the matches of
 * the asked text drawn over it by the CSS Custom Highlight API (the page's DOM is not changed; the
 * look is one stylesheet adopted beside the page's own while the find lasts), else the match shown
 * as the selection where the engine has no highlights. Counted up to a thousand, within each text
 * node a person can see. Answers `{"at","total"}` as JSON.
 */
;(function (ask) {
  const MOST = 1000
  const state = (globalThis.__localixFind ??= { ranges: [], at: 0, sheet: null })
  const marks = globalThis.CSS && CSS.highlights && globalThis.Highlight ? CSS.highlights : null
  const clear = () => {
    marks?.delete('localix-find')
    marks?.delete('localix-find-shown')
    state.ranges = []
    state.at = 0
  }
  const look = () => {
    if (state.sheet !== null || marks === null || !('adoptedStyleSheets' in document)) return
    try {
      const sheet = new CSSStyleSheet()
      sheet.replaceSync(
        '::highlight(localix-find){background-color:rgb(255 214 10 / 45%)}' +
          '::highlight(localix-find-shown){background-color:rgb(255 149 0 / 85%)}',
      )
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
      state.sheet = sheet
    } catch {
      state.sheet = null
    }
  }
  const unlook = () => {
    if (state.sheet === null) return
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((one) => one !== state.sheet)
    state.sheet = null
  }
  const show = () => {
    const shown = state.ranges[state.at - 1]
    if (!shown) return
    if (marks !== null) {
      marks.set('localix-find', new Highlight(...state.ranges))
      marks.set('localix-find-shown', new Highlight(shown))
    } else {
      const selection = getSelection()
      selection?.removeAllRanges()
      selection?.addRange(shown)
    }
    shown.startContainer.parentElement?.scrollIntoView({ block: 'center', inline: 'nearest' })
  }
  const seen = (node) => {
    const parent = node.parentElement
    if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(parent.tagName))
      return false
    return parent.getClientRects().length > 0
  }
  const search = (text, matchCase) => {
    const needle = matchCase ? text : text.toLowerCase()
    const walker = document.createTreeWalker(document.body ?? document.documentElement, 4, {
      acceptNode: (node) => (seen(node) ? 1 : 2),
    })
    for (
      let node = walker.nextNode();
      node && state.ranges.length < MOST;
      node = walker.nextNode()
    ) {
      const hay = matchCase ? node.data : node.data.toLowerCase()
      for (let at = hay.indexOf(needle); at !== -1 && state.ranges.length < MOST;) {
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + needle.length)
        state.ranges.push(range)
        at = hay.indexOf(needle, at + needle.length)
      }
    }
  }
  if (ask.type === 'close') {
    clear()
    unlook()
  } else if (ask.type === 'query') {
    clear()
    if (ask.text !== '') search(ask.text, ask.matchCase === true)
    look()
    state.at = state.ranges.length > 0 ? 1 : 0
    show()
  } else if (ask.type === 'step' && state.ranges.length > 0) {
    const total = state.ranges.length
    state.at = ask.back
      ? state.at <= 1
        ? total
        : state.at - 1
      : state.at >= total
        ? 1
        : state.at + 1
    show()
  }
  return JSON.stringify({ at: state.at, total: state.ranges.length })
})
