/** Native toolchain environment for shared-texture test addons. */
import { createRequire } from 'node:module'
import { dirname } from 'node:path'

/**
 * Resolve the Node-API header directory for native test compilation.
 * @param arch - Target architecture.
 * @param environment - Packaging environment.
 * @returns environment with the headers path.
 */
export function nativeBuildEnvironment(arch: string, environment: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  void arch
  const headers = dirname(createRequire(import.meta.url).resolve('node-api-headers/package.json'))
  return { ...environment, DSH_NODE_API_HEADERS: headers }
}
