/**
 * Figma's theme, light or dark, told to the ui as its appearance: Figma keeps a class on the
 * document's root and changes it as the person changes theirs; its colours follow by themselves
 * (`theme.css` takes them from Figma's own variables).
 */
export function followTheme(root: HTMLElement): void {
  const dress = (): void => {
    root.dataset['appearance'] = root.classList.contains('figma-light') ? 'light' : 'dark'
  }
  dress()
  new MutationObserver(dress).observe(root, { attributeFilter: ['class'] })
}
