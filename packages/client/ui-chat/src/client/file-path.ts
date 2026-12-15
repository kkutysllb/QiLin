/** Gesture-time path resolution for Chat-owned file references. */
import type { Context } from '@qilin-agent/kylin'
import type { SessionId } from '@qilin-agent/session/types'
import { resolveWorkspacePath } from '@qilin-agent/util-workspace-path'
import type { ISessions, SessionListState } from '@qilin-agent/api-session-controller/client'
import type {} from '@qilin-agent/api-session-controller/client'

/**
 * Bind path resolution to the originating Session without capturing its current directory.
 * @param ctx - Chat plugin context.
 * @param sessionId - Original Session identity.
 * @returns Resolver using the live working directory, falling back to the workspace root.
 */
export function sessionFilePath(ctx: Context, sessionId: SessionId): (path: string) => string {
  return (path) => {
    const cwd = ctx.sessions.list.getSnapshot().byId[sessionId]?.cwd
    const current = ctx.sessions.binding(sessionId)?.session.projections.faceOf('workingDirectory').getSnapshot() as string | null | undefined
    return resolveWorkspacePath(current ?? cwd, path)
  }
}

/** A projected string value by key, from a values object whose keys the Client compilation does not declare. */
function projectedString(values: object | undefined, key: string): string | undefined {
  if (values === undefined) return undefined
  const value: unknown = Reflect.get(values, key)
  return typeof value === 'string' ? value : undefined
}

/**
 * Select a Session's directory from a list snapshot, for `useSessions` selectors. File views, address
 * bases, and relative paths all use it; the header directory stays the original project.
 * @param state - the sessions list snapshot.
 * @param sessionId - the Session whose directory is selected.
 * @returns the projected `workingDirectory`, else the header directory, else undefined for an unknown row.
 */
export function selectSessionDirectory(state: SessionListState, sessionId: SessionId): string | undefined {
  return projectedString(state.projectionsBySession[sessionId]?.values, 'workingDirectory')
    ?? projectedString(state.byId[sessionId]?.projectionValues, 'workingDirectory')
    ?? state.byId[sessionId]?.cwd
}

/**
 * Read a Session's directory at gesture time: the connected Session's projection face first, then the list snapshot.
 * @param sessions - the sessions service.
 * @param sessionId - the Session whose directory is read.
 * @returns the directory, or undefined when unknown.
 */
export function sessionDirectory(sessions: ISessions, sessionId: SessionId): string | undefined {
  const live: unknown = sessions.binding(sessionId)?.session.projections.faceOf('workingDirectory').getSnapshot()
  return (typeof live === 'string' ? live : undefined) ?? selectSessionDirectory(sessions.list.getSnapshot(), sessionId)
}
