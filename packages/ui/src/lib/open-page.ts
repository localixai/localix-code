/**
 * A web address the ui opens outside by itself (Manage Account…, a sign-in's page, a web page's
 * Open in Browser): a link put in the document and pressed, so every host opens it its own way, as
 * any link of the ui (a browser's tab, VS Code's and the shell's own handlers, which hear only a
 * link in the document), marked as already chosen (`data-lx-asked`).
 */

/** Opens a web address the way every link of the ui does, the person having chosen it. */
export function openPage(url: string): void {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noreferrer'
  link.setAttribute('data-lx-asked', '')
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
}
