/**
 * Transport factory: creates the appropriate MCP transport based on the
 * plugin's resolved config. Stdio spawns a child process (with credential
 * scrubbing); Streamable HTTP connects to a URL, optionally authenticated by
 * the saved OAuth grant's provider and fetch.
 *
 * @module
 */

import type { AuthProvider, FetchLike, Transport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { scrubbedParentEnv } from '@qilin-agent/subprocess'
import type { Config } from './index.ts'

/** Authentication the supervisor resolved from the saved OAuth grant, applied to the Streamable HTTP transport. */
export interface TransportAuth {
  /** Supplies the current bearer token and refreshes on a 401 before one retry. */
  authProvider: Required<AuthProvider>
  /** Sends every request through the grant-checked fetch. */
  fetch: FetchLike
}

/**
 * The subprocess seam's scrubbed parent env (credential-shaped and stale
 * `QILIN_*` names dropped), plus the spec's explicit env. The MCP SDK owns the
 * actual spawn, so this transport shares the scrub definition rather than the
 * spawn path.
 */
function buildChildEnv(extra: Record<string, string>): Record<string, string> {
  return { ...scrubbedParentEnv(), ...extra }
}

/**
 * Create an MCP transport from the resolved plugin config.
 *
 * @param config - Resolved plugin config discriminated on `transport`.
 * @param auth - OAuth grant authentication for `streamable-http`; ignored for stdio.
 * @returns A connected-ready MCP Transport (stdio or Streamable HTTP).
 */
export function createTransport(config: Config, auth?: TransportAuth): Transport {
  switch (config.transport) {
    case 'stdio':
      return new StdioClientTransport({
        command: config.command,
        args: config.args,
        env: buildChildEnv(config.env),
        cwd: config.cwd,
      })
    case 'streamable-http':
      return new StreamableHTTPClientTransport(
        new URL(config.url),
        {
          requestInit: { headers: config.headers },
          ...auth === undefined ? {} : { authProvider: auth.authProvider, fetch: auth.fetch },
        },
      )
  }
}
