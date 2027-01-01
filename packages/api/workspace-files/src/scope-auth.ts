/**
 * Session scope resolution and host/directory authorization for workspace file
 * and directory RPCs. Every operation verifies the addressed host against the
 * Session’s authorized `(host, rootDir)` bindings here, and directory
 * operations confine their target to the matched host’s roots here, so no
 * RPC authorizes on its own.
 *
 * Bindings resolve once per Session lookup: the primary local root is the
 * Session header’s cwd (or the deployment fallback), further local roots are
 * the directories of the workspace environment the Session follows, and the
 * execution host the registry binds the Session to contributes its own root.
 * @module @qilin-agent/api-workspace-files/scope-auth
 */

import { posix, win32 } from 'node:path'
import type { Context } from '@qilin-agent/kylin'
import type { FsTarget } from '@qilin-agent/fs'
import type {} from '@qilin-agent/sandbox-policy'
import type {} from '@qilin-agent/session-persistence'
import type {} from '@qilin-agent/session'
import type { SessionId } from '@qilin-agent/session/types'
import { RemoteError } from '@qilin-agent/typert-protocol'
import type { WorkspaceRegistry } from '@qilin-agent/workspace'
import type { WorkspaceLocation } from './types.ts'

/** Verified execution host that an authorized file or directory operation targets. */
export type WorkspaceFileHost =
  | { readonly kind: 'local' }
  | { readonly kind: 'exec-host'; readonly id: string }

/** One authorized (host, rootDir) binding of a Session. */
export interface WorkspaceRootBinding {
  /** Verified execution host for this binding. */
  readonly host: WorkspaceFileHost
  /** Authorized absolute directory root on `host`. */
  readonly rootDir: string
}

/** Authorized filesystem context resolved from a SessionId at the lookup gate. */
export interface WorkspaceFileScope {
  /** Session identity received on the wire. */
  readonly sessionId: SessionId
  /** Authorized (host, rootDir) bindings for this Session, the Session’s own root first. */
  readonly roots: readonly WorkspaceRootBinding[]
}

/** The byte no hostId, path, or text page may carry. */
export const NUL = String.fromCharCode(0)

/** Whether a root binding belongs to the requested hostId (`undefined` for local). */
function matchesHost(host: WorkspaceFileHost, hostId: string | undefined): boolean {
  return hostId === undefined ? host.kind === 'local' : host.kind === 'exec-host' && host.id === hostId
}

/**
 * Verify `location.hostId` and return the matched host with its authorized roots.
 * A hostId carrying an empty string or a NUL byte is a wire refusal, and a
 * hostId no binding matches is refused with the host named in the details.
 * @param scope - Session scope whose authorized bindings are matched.
 * @param location - File location carrying the optional wire hostId.
 * @returns the matched host and its authorized root directories.
 */
export function matchAuthorizedHost(
  scope: WorkspaceFileScope,
  location: WorkspaceLocation,
): { readonly host: WorkspaceFileHost; readonly rootDirs: readonly string[] } {
  const { hostId } = location
  if (hostId !== undefined && (hostId.length === 0 || hostId.includes(NUL))) {
    throw new RemoteError('gateway/bad-request', 'hostId must be a non-empty string when provided', {})
  }
  const matched = scope.roots.filter(binding => matchesHost(binding.host, hostId))
  const first = matched[0]
  if (first === undefined) {
    throw new RemoteError(
      'workspace-file/host-not-authorized',
      hostId === undefined
        ? 'Local host is not authorized for this Session'
        : `Execution host "${hostId}" is not authorized for this Session`,
      hostId === undefined ? {} : { host: hostId },
    )
  }
  return { host: first.host, rootDirs: matched.map(binding => binding.rootDir) }
}

/**
 * Verify a file location’s host. The path is returned untouched: relative
 * paths resolve against the matched host’s first authorized root in the
 * caller, absolute paths pass as written.
 * @param scope - Session scope whose authorized bindings are matched.
 * @param location - File location whose host is verified.
 * @returns the verified execution host for the location.
 */
export function authorizeLocation(scope: WorkspaceFileScope, location: WorkspaceLocation): WorkspaceFileHost {
  return matchAuthorizedHost(scope, location).host
}

/** An authorized directory: its matched host, resolved target, and workspace-relative path. */
export interface AuthorizedDirectory {
  /** Verified execution host for the authorized location. */
  readonly host: WorkspaceFileHost
  /** Resolved directory target on `host`. */
  readonly target: FsTarget
  /** `/`-joined path relative to the most specific matching authorized root, or empty string for the root itself. */
  readonly workspacePath: string
}

/** Host filesystem operations directory authorization resolves and confines with. */
export interface DirectoryAuthFs {
  resolve(path: string, opts?: { cwd?: string; signal?: AbortSignal }): Promise<FsTarget>
  processPath(target: FsTarget): string
}

/**
 * `/`-joined path of `targetPath` below `rootPath`, compared in the path syntax
 * of the host that resolved both. Empty for the root; undefined outside it.
 * @param rootPath - authorized root directory in the host path syntax.
 * @param targetPath - resolved target path on the same host.
 * @returns the `/`-joined relative path, `''` for the root, or `undefined` outside it.
 */
export function relativeWorkspacePath(rootPath: string, targetPath: string): string | undefined {
  const paths = rootPath.startsWith('/') ? posix : win32
  if (!paths.isAbsolute(rootPath)) return undefined
  const rel = paths.relative(rootPath, targetPath)
  if (rel === '..' || rel.startsWith(`..${paths.sep}`) || paths.isAbsolute(rel)) return undefined
  return rel.split(paths.sep).join('/')
}

/**
 * Confine a resolved directory target to the authorized roots of its matched
 * host and return its workspace path. Each root resolves first, so a symlinked
 * root compares by its physical path. Nested roots resolve to the most
 * specific one, whose relative path is shortest.
 * @param fs - host filesystem whose path syntax compares the paths.
 * @param rootPaths - resolved authorized root directories of the matched host.
 * @param target - resolved directory target to confine.
 * @param requestedPath - caller-supplied path named in an outside-workspace refusal.
 * @returns the workspace-relative path below the most specific root.
 */
export function confineTargetToRoots(
  fs: DirectoryAuthFs,
  rootPaths: readonly string[],
  target: FsTarget,
  requestedPath: string,
): string {
  const targetPath = fs.processPath(target)
  let best: string | undefined
  for (const rootPath of rootPaths) {
    const workspacePath = relativeWorkspacePath(rootPath, targetPath)
    if (workspacePath !== undefined && (best === undefined || workspacePath.length < best.length)) {
      best = workspacePath
    }
  }
  if (best === undefined) {
    throw new RemoteError('workspace-file/outside-workspace', `"${requestedPath}" is outside the workspace`, { path: requestedPath })
  }
  return best
}

/**
 * Authorize a directory location: verify its host, resolve `location.path`
 * against the matched host's first authorized root, resolve that host's roots,
 * and confine the resolved target to them.
 * @param scope - Session scope whose authorized bindings are matched.
 * @param location - directory location to authorize.
 * @param fs - host filesystem resolving the location and its roots.
 * @param signal - aborts path resolution.
 * @returns the matched host, resolved target, and workspace-relative path.
 */
export async function authorizeDirectory(
  scope: WorkspaceFileScope,
  location: WorkspaceLocation,
  fs: DirectoryAuthFs,
  signal: AbortSignal,
): Promise<AuthorizedDirectory> {
  const { host, rootDirs } = matchAuthorizedHost(scope, location)
  const target = await fs.resolve(location.path, { ...(rootDirs[0] === undefined ? {} : { cwd: rootDirs[0] }), signal })
  const rootPaths: string[] = []
  for (const rootDir of rootDirs) {
    rootPaths.push(fs.processPath(await fs.resolve(rootDir, { signal })))
  }
  const workspacePath = confineTargetToRoots(fs, rootPaths, target, location.path)
  return { host, target, workspacePath }
}

/**
 * Lookup resolver for `workspaceFileScope`: verify the Session exists (live or
 * stored) and collect its authorized bindings — the header cwd root, the
 * followed environment’s further directories, and the bound execution host.
 * @param ctx - Host context carrying Session, persistence, workspace, and exec-host services.
 * @param sessionId - Wire Session identity.
 * @returns the authorized scope, or `undefined` when no live or stored Session has that identity.
 */
export async function resolveWorkspaceFileScope(ctx: Context, sessionId: SessionId): Promise<WorkspaceFileScope | undefined> {
  const live = ctx.get('sessions')?.get(sessionId)?.header
  const stored = live === undefined ? await ctx.get('sessionPersistence')?.stat(sessionId) : undefined
  const header = live ?? stored?.header
  if (header === undefined) return undefined
  // A live execution-host binding replaces the local directory: the Session's
  // authorized root is that host's workspace, never the local path spelled the same.
  const execHosts = ctx.get('execHosts') as
    | { hostOf(sessionId: SessionId): string | undefined; resolve(hostId: string): { rootDir: string } }
    | undefined
  const bound = execHosts?.hostOf(sessionId)
  if (execHosts !== undefined && bound !== undefined) {
    const access = execHosts.resolve(bound)
    return { sessionId, roots: [{ host: { kind: 'exec-host', id: bound }, rootDir: access.rootDir }] }
  }
  const workspaceRoot = header.cwd ?? ctx.sandboxPolicy.workspaceRoot
  const roots: WorkspaceRootBinding[] = [{ host: { kind: 'local' }, rootDir: workspaceRoot }]
  const registry: WorkspaceRegistry | undefined = ctx.get('workspaceRegistry')
  const workspace = registry?.resolveBySession(sessionId)
  if (workspace !== undefined && registry !== undefined) {
    const environment = registry.environments.get(workspace.defaultEnvironmentId)
    if (environment !== undefined) {
      for (const resource of environment.resources) {
        if (resource.path !== workspaceRoot && !roots.some(root => root.rootDir === resource.path)) {
          roots.push({ host: { kind: 'local' }, rootDir: resource.path })
        }
      }
    }
  }
  return { sessionId, roots }
}
