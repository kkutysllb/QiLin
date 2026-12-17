import type { HTMLAttributes } from 'react'

declare module 'react' {
  interface HTMLAttributes<T> {
    /** Keep the subtree in the document but out of interaction and focus, as React 19 types natively. */
    inert?: boolean | undefined
  }
}
