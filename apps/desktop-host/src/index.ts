/** Launch the Desktop profile through the Web application and report its URL to Electron. */

import { delimiter, isAbsolute, join } from 'node:path'
import { parseArgs } from 'node:util'
import { inspect } from 'node:util'
import { packageManagerNode } from './package-node.ts'
import { loadLayeredEnv, loadProfileDirectory, reportSkippedBundles } from '@qilin-agent/app-boot'
import { resolveQilinDesktopHome, resolveQilinHome } from '@qilin-agent/home-paths'
import { runProfile } from '@qilin-agent/cli/profile-boot'
import type {} from '@qilin-agent/client-connection'
import type {} from '@qilin-agent/host-webserver'

import * as desktopOffice from './office.ts'
import * as sharedTexture from './shared-texture.ts'
import { installOfficeEngineResolution } from './office-engine.ts'
import { runtimeArchivePath } from './office-engine.ts'
import { installationDirectoryEnvironment } from './installation-directory.ts'
import { installDesktopUpdateTaskControl } from './update-tasks.ts'
import { installDesktopQuitInspection } from './quit-inspection.ts'

async function main(): Promise<void> {
  const runtimeDir = process.argv[2] as string
  installOfficeEngineResolution(runtimeDir)
  const projectDir = process.argv[3] as string
  const primaryRuntime = process.argv[4] ?? join(runtimeDir, '..', 'runtime', 'primary-runtime')
  const { values } = parseArgs({
    args: process.argv.slice(5),
    allowPositionals: true,
    options: { 'frame-receiver-path': { type: 'string' } },
  })
  const receiverPath = values['frame-receiver-path']
  if (receiverPath !== undefined && !isAbsolute(receiverPath)) throw new Error('--frame-receiver-path must be absolute')
  const installAnchor = join(runtimeDir, 'node_modules', '@qilin-agent', 'cli', 'package.json')
  const profile = loadProfileDirectory('qilin', projectDir, installAnchor)
  reportSkippedBundles('qilin', profile)
  // The Desktop product isolates its user data from the Web deployment, which
  // resolves ~/.qilin: default the home to ~/.qilin-desktop before the layered
  // environment resolves, unless the launcher's process environment already
  // named one.
  process.env.QILIN_HOME ??= resolveQilinDesktopHome()
  // The installed Windows application's installer replaces the executable's directory on every update; the
  // desktop profile asks before a Workspace is created inside it.
  Object.assign(process.env, installationDirectoryEnvironment(
    process.platform, runtimeArchivePath(runtimeDir) !== undefined, process.execPath,
  ))
  const environment = loadLayeredEnv('qilin')
  const application = runProfile({
    environment,
    profile: 'desktop',
    resolvedProfile: { profile, installAnchor },
    patchFiles: [],
    args: ['--no-open', '--host', '127.0.0.1', '--port', '0'],
    ...(process.argv[5] === undefined ? {} : {
      packageManager: {
        command: packageManagerNode(primaryRuntime, process.execPath),
        args: ['--expose-internals', process.argv[5]],
        env: {
          ELECTRON_RUN_AS_NODE: '1',
          QILIN_DESKTOP_NODE_EXECUTABLE: process.execPath,
          PATH: `${process.argv[6] ?? ''}${delimiter}${process.env.PATH ?? ''}`,
        },
      },
    }),
  })
  let stopping: Promise<void> | undefined
  const control: {
    updateTasks?: ReturnType<typeof installDesktopUpdateTaskControl>
    quitInspection?: ReturnType<typeof installDesktopQuitInspection>
  } = {}
  const send = (message: object): Promise<void> => new Promise((resolve, reject) => {
    if (!process.connected || process.send === undefined) { resolve(); return }
    process.send(message, (error) => { if (error === null) resolve(); else reject(error) })
  })
  const stop = (): Promise<void> => stopping ??= (async () => {
    // Startup failure is reported by main; shutdown only owns a tree that booted.
    const running = await application.catch(() => undefined)
    await running?.shutdown.shutdown(0)
    await send({ type: 'shutdown-complete' })
    if (process.connected) process.disconnect()
  })()
  process.on('message', (message: unknown) => {
    if (typeof message !== 'object' || message === null || !('type' in message)) return
    if (message.type === 'shutdown') { void stop(); return }
    if (message.type === 'quit-inspection') {
      if (!('requestId' in message) || !Number.isSafeInteger(message.requestId)) return
      const requestId = message.requestId
      void (async () => {
        try {
          if (stopping !== undefined || control.quitInspection === undefined) throw new Error('desktop quit: Host is unavailable')
          const inspection = await control.quitInspection()
          await send({ type: 'quit-inspection', requestId, ...inspection })
        } catch (error) {
          // The shell treats an unknown state as interruptible work and asks before quitting.
          await send({ type: 'quit-inspection', requestId, activeTasks: true, scheduledTasks: false,
            error: error instanceof Error ? error.message : String(error) })
        }
      })().catch((error: unknown) => { console.error(error) })
      return
    }
    if (message.type !== 'update-tasks' || !('requestId' in message) || !Number.isSafeInteger(message.requestId)
      || !('action' in message) || !['inspect', 'lock', 'unlock'].includes(String(message.action))) return
    void (async () => {
      try {
        if (stopping !== undefined || control.updateTasks === undefined) throw new Error('desktop update: Host is unavailable')
        const active = await control.updateTasks(message.action as 'inspect' | 'lock' | 'unlock')
        await send({ type: 'update-tasks', requestId: message.requestId, active })
      } catch (error) {
        await send({ type: 'update-tasks', requestId: message.requestId, active: true,
          error: error instanceof Error ? error.message : String(error) })
      }
    })().catch((error: unknown) => { console.error(error) })
  })
  process.once('disconnect', () => { void stop() })
  const { ctx } = await application
  control.updateTasks = installDesktopUpdateTaskControl(ctx)
  control.quitInspection = installDesktopQuitInspection(ctx)
  await ctx.use(desktopOffice, {
    runtimeDir,
    source: primaryRuntime,
    root: join(resolveQilinHome(), 'qilin-runtimes', 'qilin-primary-runtime'),
  })
  if (receiverPath !== undefined) ctx.provide('desktopFrameReceiver', { path: receiverPath })
  await ctx.use(sharedTexture)
  // The listener may bind after the tree settles; the service owns that readiness signal.
  await ctx.webServer.whenListened()
  const url = ctx.connection.authenticatedUrl(`${ctx.webServer.protocol}//127.0.0.1:${String(ctx.webServer.port)}`)
  if (process.connected) process.send?.({ type: 'ready', url, injections: ctx.webServer.collectIndexInjections() }, (error) => { if (error !== null) console.error(error) })
}

/** Upper bound of the startup diagnostic carried over IPC; the head holds the message and stack. */
const MAX_FATAL_DIAGNOSTIC_CHARS = 64 * 1024

if (import.meta.main) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    // The shell receives the complete inspected error here, not through stderr:
    // stderr bytes and this IPC message race, and the shell reports the first
    // failure it sees.
    const diagnostic = inspect(error, { depth: 4, maxArrayLength: 50 }).slice(0, MAX_FATAL_DIAGNOSTIC_CHARS)
    if (process.connected) process.send?.({ type: 'fatal', message, diagnostic }, (error) => { if (error !== null) console.error(error) })
    console.error(error)
    process.exitCode = 1
    if (process.connected) process.disconnect()
  })
}
