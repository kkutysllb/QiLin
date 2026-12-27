/** Attach a capture's receive channel to the element a preview panel draws it in. */
import type { FrameForwardingClient, FrameRx } from '@qilin-agent/frame-forwarding/client'
import type { AppCastMedia } from '../types.ts'

/**
 * Connect a capture's receive channel and mount its frames in an element.
 * @param element Element the frames fill.
 * @param media Transport the capture's Host issued.
 * @param failed Receives the message of a failure that ends the display.
 * @returns Detach the video while the Host retains the capture.
 */
export type AttachDisplay = (element: HTMLElement, media: AppCastMedia, failed: (message: string) => void) => () => void

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Create the attach operation over the Desktop frame service. Frame errors that leave the display running go to
 * `report`; a failure that ends it goes to the caller's `failed`.
 * @param frames Renderer-side frame forwarding.
 * @param report Diagnostics sink for nonterminal frame errors and close failures.
 * @returns The attach operation.
 */
export function frameAttacher(frames: FrameForwardingClient, report: (error: unknown) => void): AttachDisplay {
  const receivers = new Map<AppCastMedia['rx'], FrameRx>()
  return (element, media, failed) => {
    let rx = receivers.get(media.rx)
    if (!rx) {
      rx = frames.connect(media.rx)
      receivers.set(media.rx, rx)
    }
    const unsubscribe = rx.onEvent((event) => {
      if (event.kind === 'failure') failed(event.error)
      else if (event.kind === 'error') report(event.error)
    })
    let unmount: (() => void) | undefined
    try {
      unmount = rx.mount(element, (error) => { failed(error.message) })
    } catch (error) { failed(messageOf(error)) }
    return () => {
      unmount?.()
      unsubscribe()
      // The panel is gone, so the Host-opened channel has no consumer left; a close failure is nonterminal.
      receivers.delete(media.rx)
      void rx.close().catch((error: unknown) => { report(error) })
    }
  }
}
