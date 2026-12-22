/** A count with its word, in the plural where it is not one: `1 file`, `3 files`. */
export const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? '' : 's'}`
