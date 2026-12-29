/** Executable selection for the bundled package manager in Desktop hosts. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Choose the process that runs the bundled pnpm entry.
 *
 * On Windows, Electron is a GUI-subsystem process with no console; pnpm 12's
 * JavaScript entry starts its console-subsystem native binary with inherited
 * stdio and no hidden-window flag, so Windows opens a visible terminal for every
 * pnpm invocation. Running pnpm under the bundled Node — a console process the
 * caller starts hidden — gives that child a hidden console and no visible window.
 * Other platforms create no console windows and keep Electron.
 * @param primaryRuntime - Primary-runtime directory carrying `dependencies/node`.
 * @param electron - Electron executable used when no bundled Node applies.
 * @param platform - Host platform deciding whether the bundled Node is required.
 * @returns Executable path that runs the pnpm entry.
 */
export function packageManagerNode(
  primaryRuntime: string,
  electron: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform !== 'win32') return electron
  const node = join(primaryRuntime, 'dependencies', 'node', 'bin', 'node.exe')
  return existsSync(node) ? node : electron
}
