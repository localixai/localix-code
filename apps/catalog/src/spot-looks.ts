/** An answer the catalogue draws in the small window. */
export const SAYS = `The checkout sums what is in the cart in three places, and two of them round before the discount:

- **\`cart.ts\`** rounds each line, then adds
- **\`total.ts\`** adds, takes the discount and rounds once
- **The receipt** asks \`cart.ts\`, so it can differ from the page by a cent

I would keep the one in \`total.ts\`: it is what the payment is made by.`
