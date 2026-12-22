/** A text as a search that tells no accents apart compares it: no case, no accents. */
export const fold = (text: string): string =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
