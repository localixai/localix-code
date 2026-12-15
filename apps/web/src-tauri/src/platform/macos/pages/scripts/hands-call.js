/**
 * One call of the agent's hands to the probe in a page (TERM-136), run in Localix's own content
 * world: the probe's one way in handed the call's key, its ask, the word its reply carries back
 * (the page's load), the call's name and its arguments. Answers `called` when the probe took it,
 * `missing` when this document has no probe yet (the shell puts one in and calls again), and
 * `refused` when the probe would not take it.
 */
;(function (entry, key, ask, word, name, args) {
  const call = globalThis[entry]
  if (typeof call !== 'function') return 'missing'
  return call(key, ask, word, name, args) ? 'called' : 'refused'
})
