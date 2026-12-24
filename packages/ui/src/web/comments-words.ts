/** How many comments a page has, in words, as its bars say it. */
export const commentsWords = (count: number): string =>
  `${count} ${count === 1 ? 'comment' : 'comments'}`
