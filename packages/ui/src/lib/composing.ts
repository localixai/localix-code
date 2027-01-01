/** Whether an input method has that key: Return takes what it offers, and Escape drops it. WebKit tells the one that ends a
 *  composition after its end, known only by the number every such key has. */
export const isComposed = (event: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>): boolean =>
  event.isComposing || event.keyCode === 229
