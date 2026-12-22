/**
 * Lets go of the pick under way (`pick.js`): its outline leaves the page, which the pick hears and
 * ends by, posting that nothing was picked. Without one it does nothing.
 */
;(() => {
  for (const outline of document.querySelectorAll('localix-pick')) outline.remove()
  return 'let go'
})()
