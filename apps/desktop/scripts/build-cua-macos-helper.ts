/** Build, verify, and notarize the macOS Computer Use helper application that the Desktop runtime ships. */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { resolveMacOSNotarizationEnvironment } from './desktop-release-environment.mjs'
import { notarizeMacOS } from './notarize-macos.mjs'
import { nativeExecutablePath } from '../../../packages/computer-use/cua-macos/src/native-build.ts'
import { nativeBuildEnvironment } from './native-package-builds.mjs'
import { verifyMacOSNotarizedApplication } from './verify-macos-signature.mjs'

type NotaryCredentials = ReturnType<typeof resolveMacOSNotarizationEnvironment>
type NotarizationRequest = { appPath: string } & NotaryCredentials
/** Release identity a stapled helper must carry. */
export type ReleaseIdentity = { readonly signingIdentity: string; readonly teamId: string }

/** File in the packaging run directory that names the helper published by runtime preparation. */
const HELPER_RECORD = 'cua-macos-helper.json'

/** Release certificate that signs the helper; `undefined` selects an ad-hoc signature. */
export interface CuaHelperSigning {
  /** Certificate qualifier exactly as `codesign -s` accepts it. */
  readonly signingIdentity: string
  /** Keychain holding the certificate, when the package command prepared one. */
  readonly keychain?: string
}

/** Locations of the helper inside one materialized runtime. */
export interface CuaHelperLayout {
  /** Installed provider package whose `native/` directory carries the build script and sources. */
  readonly plugin: string
  /** Directory holding the receipt and the application generations. */
  readonly directory: string
}

/** Architecture names the helper is published under. */
export type CuaHelperArch = 'arm64' | 'x64'

/** One helper build command. */
export interface CuaHelperBuildPlan {
  /** Working directory: the installed provider package. */
  readonly cwd: string
  /** Arguments that follow `xcrun`. */
  readonly argv: readonly string[]
}

/**
 * Resolve the helper's locations in a runtime.
 * @param runtimeRoot - Self-contained production runtime.
 * @param arch - Target architecture.
 * @returns The installed provider package and its architecture-specific publication directory.
 */
export function cuaMacOSHelperLayout(runtimeRoot: string, arch: CuaHelperArch): CuaHelperLayout {
  const plugin = join(runtimeRoot, 'node_modules/@qilin-agent/cua-macos')
  return { plugin, directory: join(plugin, 'native', 'bin', `darwin-${arch}`) }
}

/**
 * Report whether a runtime composes the macOS Computer Use provider.
 * @param runtimeRoot - Self-contained production runtime.
 * @returns True when the provider package is installed.
 */
export function cuaMacOSHelperComposed(runtimeRoot: string): boolean {
  return existsSync(join(cuaMacOSHelperLayout(runtimeRoot, 'arm64').plugin, 'package.json'))
}

/**
 * Compose the release-variant build: the signed application is published into the runtime and
 * compiler scratch stays outside it.
 * @param layout - Helper locations in the runtime.
 * @param arch - Target architecture.
 * @param scratch - Compiler scratch directory.
 * @param signing - Release certificate, or `undefined` for an ad-hoc signature.
 * @param sources - Checkout directory of the provider whose native build script and workspace resolve the companion SDK.
 * @returns The command the build runs.
 */
export function cuaMacOSHelperBuildPlan(
  layout: CuaHelperLayout, arch: CuaHelperArch, scratch: string, signing: CuaHelperSigning | undefined, sources: string,
): CuaHelperBuildPlan {
  return {
    cwd: sources,
    argv: [
      'python3', join(sources, 'native', 'build_app.py'),
      '--arch', arch === 'x64' ? 'x86_64' : 'arm64', '--variant', 'release',
      '--identity', signing?.signingIdentity ?? '-',
      '--output-directory', layout.directory,
      '--scratch-path', scratch,
      ...signing?.keychain === undefined ? [] : ['--keychain', signing.keychain],
    ],
  }
}

/**
 * Resolve the published helper executable.
 * @param layout - Helper locations in the runtime.
 * @returns Executable inside the published application.
 * @throws Naming the publication directory when no application generation is published.
 */
export async function verifyCuaMacOSHelper(layout: CuaHelperLayout): Promise<string> {
  try {
    return await nativeExecutablePath(layout.directory, 'release')
  } catch (error) {
    throw new Error(`desktop runtime: macOS Computer Use helper application is missing from ${layout.directory}`, { cause: error })
  }
}

/**
 * Require the checkout provider to be the version the runtime installed: the helper is compiled from
 * checkout sources because its companion build reads a workspace-only SDK, and it must match the installed provider.
 * @param plugin - Installed provider package.
 * @param sources - Checkout provider directory.
 * @throws When the two providers declare different versions.
 */
function assertProviderMatches(plugin: string, sources: string): void {
  const installed = (JSON.parse(readFileSync(join(plugin, 'package.json'), 'utf8')) as { version?: unknown }).version
  const checkout = (JSON.parse(readFileSync(join(sources, 'package.json'), 'utf8')) as { version?: unknown }).version
  if (installed !== checkout) {
    throw new Error(`desktop runtime: Computer Use helper sources ${String(checkout)} differ from the installed provider ${String(installed)}`)
  }
}

/**
 * Build the helper from the checkout provider's sources and publish it into the runtime.
 * @param runtimeRoot - Self-contained production runtime.
 * @param target - Packaging platform and CPU.
 * @param signing - Release certificate, or `undefined` for an ad-hoc signature.
 * @param sources - Checkout provider directory; its companion build resolves a workspace-only SDK.
 * @param environment - Environment the native toolchain reads.
 * @returns The published application, or `undefined` when the runtime composes no macOS provider.
 * @throws When the sources differ from the installed provider, the build fails, or no application is published.
 */
export async function buildCuaMacOSHelper(
  runtimeRoot: string,
  target: { readonly platform: string; readonly arch: string },
  signing: CuaHelperSigning | undefined,
  sources: string,
  environment: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  if (target.platform !== 'darwin' || !cuaMacOSHelperComposed(runtimeRoot)) return undefined
  const arch: CuaHelperArch = target.arch === 'x64' ? 'x64' : 'arm64'
  const layout = cuaMacOSHelperLayout(runtimeRoot, arch)
  assertProviderMatches(layout.plugin, sources)
  const scratch = mkdtempSync(join(tmpdir(), 'qilin-cua-helper-'))
  try {
    const plan = cuaMacOSHelperBuildPlan(layout, arch, scratch, signing, sources)
    const env = {
      ...nativeBuildEnvironment(arch, environment),
      // The build script runs Node for the companion helper; it must be the Node running packaging.
      PATH: `${dirname(process.execPath)}:${environment.PATH ?? ''}`,
    }
    execFileSync('/usr/bin/xcrun', [...plan.argv], { cwd: plan.cwd, env, stdio: 'inherit' })
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  return dirname(dirname(dirname(await verifyCuaMacOSHelper(layout))))
}

/**
 * Record the helper runtime preparation published, for the notarization step that follows.
 * @param runDirectory - Packaging run directory shared with the package command.
 * @param appPath - Published helper application.
 */
export function writeCuaHelperRecord(runDirectory: string | undefined, appPath: string): void {
  if (runDirectory === undefined) return
  writeFileSync(join(runDirectory, HELPER_RECORD), `${JSON.stringify({ appPath })}\n`)
}

/**
 * Read the helper recorded by runtime preparation.
 * @param runDirectory - Packaging run directory, when a supervisor owns this run.
 * @returns The published helper application, or `undefined` when preparation published none.
 * @throws When the record carries no application path.
 */
export function readCuaHelperRecord(runDirectory: string | undefined): string | undefined {
  if (runDirectory === undefined) return undefined
  const path = join(runDirectory, HELPER_RECORD)
  if (!existsSync(path)) return undefined
  const record = JSON.parse(readFileSync(path, 'utf8')) as { appPath?: unknown }
  if (typeof record.appPath !== 'string' || record.appPath.length === 0) {
    throw new Error(`desktop runtime: Computer Use helper record names no application: ${path}`)
  }
  return record.appPath
}

/**
 * Notarize and staple the published helper, or report that this package keeps its signature alone.
 * @param appPath - Helper application published into the runtime.
 * @param expected - Release identity the stapled application must carry.
 * @param credentials - Notary service credentials; `undefined` skips notarization.
 * @param submit - Submits one application; tests supply a recorder.
 * @param verify - Verifies the stapled application; tests supply a recorder.
 * @returns After the stapled application is verified, or after reporting the skip.
 * @throws When notarization or verification fails.
 */
export async function notarizeCuaMacOSHelper(
  appPath: string,
  expected: ReleaseIdentity,
  credentials: NotaryCredentials | undefined,
  submit: (request: NotarizationRequest) => Promise<void> = notarizeMacOS,
  verify: (appPath: string, expected: ReleaseIdentity) => void = verifyMacOSNotarizedApplication,
): Promise<void> {
  if (credentials === undefined) {
    process.stdout.write('desktop macOS notarization: Computer Use helper keeps its signature only\n')
    return
  }
  await submit({ appPath, ...credentials } as NotarizationRequest)
  verify(appPath, expected)
  process.stdout.write(`desktop macOS notarization: verified Computer Use helper ${appPath}\n`)
}
