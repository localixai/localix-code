/**
 * Whether the last thing the person did was a key or a touch, on the page's root
 * (`data-keys`), so a focus ring shows for the keyboard alone. A tap that moves the focus (a
 * button pressed, a sheet that takes the focus as it opens or gives it back as it shuts) draws
 * no ring; otherwise the WebView draws its own, in the system's accent colour.
 */
export function watchFocusRing(): void {
  const root = document.documentElement
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' || event.key.startsWith('Arrow')) root.dataset['keys'] = ''
    },
    true,
  )
  document.addEventListener('pointerdown', () => delete root.dataset['keys'], true)
}
