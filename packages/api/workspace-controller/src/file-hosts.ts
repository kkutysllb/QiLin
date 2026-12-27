/**
 * File-host discovery and per-Session binding Remote owner: the hosts a
 * Session’s workspace file operations may target, and the binding that routes
 * them, over the `ctx.execHosts` seam and the workspace-files scope.
 */

import type { Context } from '@qilin-agent/kylin'
// Merges the services' Context members and the file-host error codes into this program.
import type {} from '@qilin-agent/fs-exec-host'
import type {} from '@qilin-agent/api-workspace-files/types'
import type {} from '@qilin-agent/api-workspace-files'
import type {} from '@qilin-agent/sandbox-policy'
import type { SessionId } from '@qilin-agent/session/types'
import { Remote, RemoteError, TypertRemoteService } from '@qilin-agent/typert-protocol'
import type { FileHostBindRequest, FileHostChoice, FileHostsValue } from './types.ts'

declare module '@qilin-agent/kylin' {
  interface Context {
    /** File-host discovery and binding Remote namespace owner. */
    fileHostsController: FileHostsController
  }
}

/**
 * Host service backing the generated `ctx.remote.fileHosts` namespace. The
 * exec-host registry is an optional composition: a host without one keeps the
 * namespace pending rather than answering an unservable verb.
 */
export class FileHostsController extends TypertRemoteService {
  static inject = ['execHosts', 'workspaceFiles']

  /** @param ctx - Host context carrying the exec-host registry and workspace files. */
  constructor(ctx: Context) {
    super(ctx, 'fileHostsController', { namespace: 'fileHosts' })
  }

  /**
   * List the file hosts one Session may target: the local filesystem first,
   * then each configured execution host in declaration order, with the host the
   * Session currently targets.
   * @param sessionId - the Session whose authorized roots name the local choice.
   * @returns the choices and the current binding.
   */
  @Remote('list')
  async list(sessionId: SessionId): Promise<FileHostsValue> {
    const scope = await this.ctx.workspaceFiles.scopeOf(sessionId)
    const local: FileHostChoice = {
      rootDir: scope?.roots.find(root => root.host.kind === 'local')?.rootDir ?? this.ctx.sandboxPolicy.workspaceRoot,
    }
    const hosts: FileHostChoice[] = [local, ...this.ctx.execHosts.list().map(host => ({ hostId: host.id, rootDir: host.rootDir }))]
    const bound = this.ctx.execHosts.hostOf(sessionId)
    return {
      hosts,
      ...(bound === undefined ? {} : { boundHostId: bound }),
    }
  }

  /**
   * Bind one Session to an execution host, or unbind it back to the local
   * filesystem. The binding is live-session state: it dies with the Session,
   * and a restarted Host keeps no record of it.
   * @param request - the Session and the host to target, or none to unbind.
   * @returns the choices and the binding after the change.
   */
  @Remote('bind')
  async bind(request: FileHostBindRequest): Promise<FileHostsValue> {
    const sessionId = request.sessionId as SessionId
    const hostId = request.hostId
    if (hostId !== undefined) {
      try {
        this.ctx.execHosts.bind(sessionId, hostId)
      } catch (error: unknown) {
        if (error instanceof Error && error.name === 'ExecHostUnknownError') {
          throw new RemoteError(
            'workspace-file/host-not-authorized',
            `Execution host "${hostId}" is not authorized for this Session`,
            { host: hostId },
            { cause: error },
          )
        }
        throw error
      }
    } else {
      this.ctx.execHosts.unbind(sessionId)
    }
    return await this.list(sessionId)
  }
}

export default FileHostsController
