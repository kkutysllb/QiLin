import type { HTMLAttributes } from 'react'

declare module 'react' {
  interface HTMLAttributes<T> {
    /**
     * Keep the subtree in the document but out of interaction and focus, as React 19 types natively.
     * React 18 writes the attribute only for the empty string, not for a boolean.
     */
    inert?: boolean | '' | undefined
  }
}
