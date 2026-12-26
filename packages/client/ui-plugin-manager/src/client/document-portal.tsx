/** Document-level listeners and a portal that retains its source's package style scope. */
import { useLayoutEffect, useState, type FC, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type {} from '@qilin-agent/client-ui-slots'

/** Each keyboard handler receives the native event even when focus is outside the portal. */
export interface DocumentPortalProps {
  readonly children?: ReactNode
  readonly onKeyDown?: (event: KeyboardEvent) => void
  readonly onKeyDownCapture?: (event: KeyboardEvent) => void
}

declare module '@qilin-agent/client-ui-slots' {
  interface GlobalStandardProps {
    /** @returns A stable portal component for this application mount. Its native keydown handlers listen on the document. */
    useDocumentPortal: () => FC<DocumentPortalProps>
  }
}

function useKeyDown(doc: Document, handler: DocumentPortalProps['onKeyDown'], capture: boolean): void {
  useLayoutEffect(() => {
    if (!handler) return
    // Each mounted portal owns its listener, even if two portals receive the same callback.
    const listen = (event: KeyboardEvent): void => { handler(event) }
    doc.addEventListener('keydown', listen, capture)
    return () => { doc.removeEventListener('keydown', listen, capture) }
  }, [capture, doc, handler])
}

/**
 * Bind one stable component to the application's mount document.
 * @param doc - Document of this application mount.
 * @returns Component that places its children in the document body without imposing a layout box. Its
 *   `[data-document-portal]` wrapper is a direct body child, so document-wide rules for body children address
 *   the wrapper's children instead.
 */
export function createDocumentPortal(doc: Document): FC<DocumentPortalProps> {
  return function DocumentPortal({ children, onKeyDown, onKeyDownCapture }) {
    const [layer] = useState(() => {
      const wrapper = doc.createElement('div')
      wrapper.setAttribute('data-document-portal', '')
      wrapper.style.display = 'contents'
      return wrapper
    })
    useKeyDown(doc, onKeyDownCapture, true)
    useKeyDown(doc, onKeyDown, false)
    useLayoutEffect(() => {
      if (!layer.isConnected) doc.body.append(layer)
      return () => { layer.remove() }
    }, [layer])
    return createPortal(children, layer)
  }
}
