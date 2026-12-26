/** Session-bound availability for compaction-row summary previews. */
import type { Context } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/client-ui-sidebar-documentpreview/client'
import { createSnapshotStore } from '@qilin-agent/client-store'
import type { SessionId } from '@qilin-agent/session/types'
import type { CompactionRowInjected } from './CompactionItem.tsx'

/**
 * Bind preview availability to the document viewer's lifetime. QiLin renders
 * compaction summaries inline from the marker node, so the injected face only
 * reports whether the preview host that could open checkpoints is live.
 * @param ctx - Chat plugin context.
 * @returns the injected share for one Session.
 */
export function compactionRows(ctx: Context): (sessionId: SessionId) => CompactionRowInjected {
  const compactionPreview = createSnapshotStore(false)
  ctx.inject(['documentPreviews'], scope => scope.effect(() => {
    compactionPreview.set(true)
    return () => { compactionPreview.set(false) }
  }))
  return () => ({ hooks: { compactionPreview } })
}
