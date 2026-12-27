/** Unit tests for `scripts/verify-cordis-context-isolation.ts`. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  compareBaseline, findingSignature, findContextInTypes, listTypesModules, parseBaseline,
  scanClientContext, scanContextIsolation, verifyContextIsolation, type ContextInTypesFinding,
} from './verify-cordis-context-isolation.ts'

const CONTEXT_MERGE = `declare module '@qilin-agent/kylin' {
  interface Context {
    demo: DemoService
  }
}
`
const TYPES_EXPORT = { './types': { types: './lib/types/types.d.ts', default: './lib/types/types.js' } }
const DEMO = 'packages/demo/demo'

/** Write a temporary repository whose `clean` package satisfies the discovery guard; `files` adds to or replaces its content. */
function repository(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'qilin-verify-cordis-context-isolation-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const content: Record<string, string> = {
    'tsconfig.base.json': JSON.stringify({
      compilerOptions: {
        module: 'esnext',
        moduleResolution: 'bundler',
        allowImportingTsExtensions: true,
        paths: { '@qilin-agent/demo': ['./packages/demo/demo/src'], '@qilin-agent/other': ['./packages/demo/other/src'] },
      },
    }),
    'packages/demo/clean/package.json': manifest('clean', TYPES_EXPORT),
    'packages/demo/clean/src/types.ts': 'export interface Clean {}\n',
    ...files,
  }
  for (const [file, text] of Object.entries(content)) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), text)
  }
  return root
}

function manifest(name: string, exports?: object): string {
  return JSON.stringify({ name: `@qilin-agent/${name}`, exports })
}

function scan(files: Record<string, string>): ContextInTypesFinding[] {
  const root = repository(files)
  return findContextInTypes(root, listTypesModules(root))
}

/** Scan a `demo` package whose `./types` export compiles from `src/types.ts` with the given text. */
function scanTypes(text: string, files: Record<string, string> = {}): ContextInTypesFinding[] {
  return scan({ [`${DEMO}/package.json`]: manifest('demo', TYPES_EXPORT), [`${DEMO}/src/types.ts`]: text, ...files })
}

describe('rejected Context merges', () => {
  it('reports the line and keys of a merge in src/types.ts', () => {
    expect(scanTypes(`export interface DemoService {}

declare module '@qilin-agent/kylin' {
  interface Context {
    demo: DemoService
    'demo:nested': DemoService
  }
}
`)).toEqual([{ file: `${DEMO}/src/types.ts`, line: 4, keys: ['demo', 'demo:nested'], chain: [`${DEMO}/src/types.ts`] }])
  })

  it.each([
    ['packages', DEMO],
    ['apps', 'apps/demo'],
  ])('covers a src/types.ts under %s that no export names', (_area, directory) => {
    expect(scan({
      [`${directory}/package.json`]: manifest('demo'),
      [`${directory}/src/types.ts`]: CONTEXT_MERGE,
    }).map(finding => finding.file)).toEqual([`${directory}/src/types.ts`])
  })

  it.each([
    ['a types condition', { types: './lib/types/remote-types.d.ts', default: './lib/remote-types.js' }],
    ['a string target', './lib/types/remote-types.d.ts'],
  ])('follows a ./types export with %s to a differently named source', (_form, target) => {
    expect(scan({
      [`${DEMO}/package.json`]: manifest('demo', { './types': target }),
      [`${DEMO}/src/remote-types.ts`]: CONTEXT_MERGE,
    }).map(finding => finding.file)).toEqual([`${DEMO}/src/remote-types.ts`])
  })

  it.each([
    ['export *', "export * from './service.ts'"],
    ['export type', "export type { DemoService } from './service.ts'"],
    ['import then export', "import type { DemoService } from './service.ts'\nexport type { DemoService }"],
    ['import type', "import type { DemoService } from './service.ts'\nexport type Demo = DemoService[]"],
    ['an import() type', "export type Demo = import('./service.ts').DemoService"],
    ['a side-effect import', "import './service.ts'\nexport {}"],
  ])('reports a package file loaded through %s', (_form, text) => {
    expect(scanTypes(text, { [`${DEMO}/src/service.ts`]: CONTEXT_MERGE })).toEqual([
      { file: `${DEMO}/src/service.ts`, line: 2, keys: ['demo'], chain: [`${DEMO}/src/types.ts`, `${DEMO}/src/service.ts`] },
    ])
  })

  it('follows several re-exports and import cycles', () => {
    expect(scanTypes("export * from './middle.ts'", {
      [`${DEMO}/src/middle.ts`]: "export * from './types.ts'\nexport * from './service.ts'\n",
      [`${DEMO}/src/service.ts`]: CONTEXT_MERGE,
    }).map(finding => finding.chain)).toEqual([
      [`${DEMO}/src/types.ts`, `${DEMO}/src/middle.ts`, `${DEMO}/src/service.ts`],
    ])
  })

  it.each([
    ['a relative specifier', './index.ts'],
    ['the package name', '@qilin-agent/demo'],
  ])('reports a face entry that the types entry loads by %s', (_form, specifier) => {
    expect(scanTypes(`export type { DemoService } from '${specifier}'`, { [`${DEMO}/src/index.ts`]: CONTEXT_MERGE })
      .map(finding => finding.file)).toEqual([`${DEMO}/src/index.ts`])
  })

  it.each([
    ['double quotes', 'declare module "@qilin-agent/kylin" { interface Context { demo: DemoService } }', ['demo']],
    ['intervening comments', "declare /* shared */ module '@qilin-agent/kylin' { interface Context { demo: DemoService } }", ['demo']],
    ['a method member', "declare module '@qilin-agent/kylin' { interface Context { demo(): void } }", []],
    ['an inherited member', "declare module '@qilin-agent/kylin' { interface Context extends DemoServices {} }", []],
    ['an Events merge in the same block', "declare module '@qilin-agent/kylin' { interface Events { 'demo/changed'(): void } interface Context { demo: DemoService } }", ['demo']],
    ['an earlier Events block', `declare module '@qilin-agent/kylin' { interface Events { 'demo/changed'(): void } }\n${CONTEXT_MERGE}`, ['demo']],
  ])('reports a merge written with %s', (_form, text, keys) => {
    expect(scanTypes(text).map(finding => finding.keys)).toEqual([keys])
  })
})

describe('allowed declarations', () => {
  it.each([
    ['a Cordis Events merge', "declare module '@qilin-agent/kylin' {\n  interface Events {\n    'demo/changed'(): void\n  }\n}"],
    ['a SessionEventMap merge', "declare module '@qilin-agent/session/types' {\n  interface SessionEventMap {\n    'demo.changed': { value: string }\n  }\n}"],
    ['a SessionProjectionMap merge', "declare module '@qilin-agent/session-projection' {\n  interface SessionProjectionMap {\n    demo: { value: string }\n  }\n}"],
    ['a Context merge into another module', "declare module '@qilin-agent/other' {\n  interface Context {\n    demo: string\n  }\n}"],
    ['a Context merge into a local context.ts', "declare module './context.ts' {\n  interface Context {\n    demo: string\n  }\n}"],
    ['a local interface named Context', 'export interface Context {\n  demo: string\n}'],
    ['a merge shown in a comment', `/*\n${CONTEXT_MERGE}*/\nexport {}`],
  ])('accepts %s in src/types.ts', (_form, text) => {
    expect(scanTypes(text)).toEqual([])
  })

  it('accepts Context merges in face files the types entry does not load', () => {
    expect(scanTypes('export interface DemoService {}\n', {
      [`${DEMO}/src/index.ts`]: `export * from './types.ts'\n${CONTEXT_MERGE}`,
      [`${DEMO}/src/client/index.ts`]: `export * from '../types.ts'\n${CONTEXT_MERGE}`,
      [`${DEMO}/src/client/types.ts`]: CONTEXT_MERGE,
    })).toEqual([])
  })

  it('leaves a merge in another package to that package', () => {
    expect(scanTypes("export type { OtherService } from '@qilin-agent/other'", {
      'packages/demo/other/package.json': manifest('other'),
      'packages/demo/other/src/index.ts': CONTEXT_MERGE,
    })).toEqual([])
  })
})

const HOST = `${DEMO}/src/index.ts`
const CLIENT = 'packages/demo/ui/src/client/index.tsx'
const TEST = 'checks/demo.client.spec.ts'
const ROOT_IMPORT = "import type { DemoService } from '@qilin-agent/demo'"

function clientRepo(files: Record<string, string>): string {
  return repository({
    'tsconfig.client.json': JSON.stringify({
      extends: './tsconfig.base.json', files: [TEST], references: [{ path: 'packages/demo/ui' }],
    }),
    'packages/demo/ui/tsconfig.json': JSON.stringify({ files: ['src/client/index.tsx'], references: [{ path: '../demo' }] }),
    [`${DEMO}/tsconfig.json`]: JSON.stringify({ include: ['src'] }),
    [`${DEMO}/package.json`]: manifest('demo', TYPES_EXPORT),
    [`${DEMO}/src/types.ts`]: 'export interface DemoService {}',
    [HOST]: `export * from './types.ts'\n${CONTEXT_MERGE}`,
    [CLIENT]: 'export {}',
    [TEST]: 'export {}',
    ...files,
  })
}

describe('Client imports', () => {
  it.each([
    ROOT_IMPORT,
    "import '@qilin-agent/demo'",
    "export type { DemoService } from '@qilin-agent/demo'",
    "type T = import('@qilin-agent/demo').DemoService",
    "void import('@qilin-agent/demo')",
    "require('@qilin-agent/demo')",
    "import demo = require('@qilin-agent/demo')",
    "declare module '@qilin-agent/demo' { interface MessageSourceMap {} }",
    "import '../../../demo/src/index.ts'",
  ])('rejects a Host Context loaded by %s', (text) => {
    const findings = scanClientContext(clientRepo({ [CLIENT]: `export {}\n${text}` }))
    expect(findings).toContainEqual(expect.objectContaining({ file: CLIENT, target: HOST, line: 2 }))
  })

  it('follows shared imports from a Client test into a Host barrel and through cycles', () => {
    const root = clientRepo({
      [TEST]: "import '../packages/demo/demo/src/types.ts'",
      [`${DEMO}/src/types.ts`]: "declare module '@qilin-agent/other' { interface MessageSourceMap {} }",
      'packages/demo/other/src/index.ts': "export * from './service.ts'",
      'packages/demo/other/src/service.ts': `import './index.ts'\n${CONTEXT_MERGE}`,
    })
    expect(scanClientContext(root)).toContainEqual(expect.objectContaining({
      file: 'packages/demo/other/src/index.ts', target: 'packages/demo/other/src/service.ts',
    }))
  })

  it('does not load a referenced Host project when Client code imports only its shared types', () => {
    const root = clientRepo({
      [CLIENT]: `import '../../../demo/src/types.ts'\n${CONTEXT_MERGE}`,
      [TEST]: `// ${ROOT_IMPORT}\nconst text = "@qilin-agent/demo"`,
      [`${DEMO}/src/types.ts`]: "declare module '@qilin-agent/kylin' { interface Events {} }",
      'checks/demo.host.spec.ts': ROOT_IMPORT,
    })
    expect(scanClientContext(root)).toEqual([])
  })

  it('checks plain Client projects and nested Client leaves without seeding every build dependency', () => {
    const root = clientRepo({
      'packages/demo/ui/tsconfig.json': JSON.stringify({ files: ['src/main.ts'], references: [{ path: '../nested/tsconfig.client.json' }] }),
      'packages/demo/ui/src/main.ts': ROOT_IMPORT,
      'packages/demo/nested/tsconfig.client.json': JSON.stringify({ files: ['src/browser.ts'] }),
      'packages/demo/nested/src/browser.ts': ROOT_IMPORT,
    })
    expect(scanClientContext(root).map(site => site.file)).toEqual(expect.arrayContaining([
      'packages/demo/ui/src/main.ts', 'packages/demo/nested/src/browser.ts',
    ]))
  })

  it('allows only typert and invocation at the protocol root regardless of importer count', () => {
    const protocol = 'packages/typert/protocol/src/types.ts'
    const shared = CONTEXT_MERGE.replace('demo: DemoService', 'typert: Registry; readonly invocation: Invocation | undefined')
    const root = clientRepo({
      [TEST]: "import '../packages/typert/protocol/src/types.ts'",
      [CLIENT]: "import '../../../../typert/protocol/src/types.ts'",
      [protocol]: shared,
    })
    expect(scanClientContext(root)).toEqual([])
    writeFileSync(join(root, protocol), shared.replace('typert:', 'extra: string; typert:'))
    expect(scanClientContext(root)).toEqual(expect.arrayContaining([
      { file: protocol, line: 3, target: protocol },
      { file: TEST, line: 1, target: protocol },
      { file: CLIENT, line: 1, target: protocol },
    ]))
    expect(scanClientContext(clientRepo({ [HOST]: shared, [TEST]: ROOT_IMPORT })))
      .toContainEqual({ file: TEST, line: 1, target: HOST })
  })

  it('rejects missing Client project references', () => {
    const root = clientRepo({ 'tsconfig.client.json': JSON.stringify({ files: [TEST] }) })
    expect(() => scanClientContext(root)).toThrow('expected both Client aggregate inputs and Client package sources')
  })
})

describe('discovery guards', () => {
  it('rejects a repository without packages', () => {
    const root = repository({})
    rmSync(join(root, 'packages'), { recursive: true })
    expect(() => listTypesModules(root)).toThrow('found 0 src/types.ts files and 0 ./types exports')
  })

  it('rejects a corpus missing either kind of types entry', () => {
    expect(() => listTypesModules(repository({ 'packages/demo/clean/package.json': manifest('clean') })))
      .toThrow('found 1 src/types.ts files and 0 ./types exports')

    const renamed = repository({
      'packages/demo/clean/package.json': manifest('clean', { './types': './lib/types/events.d.ts' }),
      'packages/demo/clean/src/events.ts': 'export {}\n',
    })
    rmSync(join(renamed, 'packages/demo/clean/src/types.ts'))
    expect(() => listTypesModules(renamed)).toThrow('found 0 src/types.ts files and 1 ./types exports')
  })

  it.each([
    ['names a missing source', { types: './lib/types/absent.d.ts' }],
    ['is outside the build output', { types: './types.d.ts' }],
    ['has no types condition', { default: './lib/types/types.js' }],
  ])('rejects a ./types export that %s', (_problem, target) => {
    const root = repository({ [`${DEMO}/package.json`]: manifest('demo', { './types': target }) })
    expect(() => listTypesModules(root)).toThrow(`${DEMO}/package.json exports["./types"] does not resolve to a source file`)
  })

  it('discovers conventional and differently named entries of this repository', () => {
    const modules = listTypesModules(resolve(import.meta.dirname, '..'))
    expect([...modules.keys()]).toEqual(expect.arrayContaining([
      'apps/desktop-host/src/types.ts',
      'packages/api/gateway/src/types.ts',
      'packages/core/session/src/types.ts',
    ]))
  })
})

describe('baseline', () => {
  /** One types finding in a fresh fixture repository; each caller owns its cleanup. */
  function fixture(): { findings: ReturnType<typeof scanContextIsolation>; signatures: string[] } {
    const scanned = scanContextIsolation(clientRepo({
      [`${DEMO}/src/service.ts`]: CONTEXT_MERGE,
      [`${DEMO}/src/types.ts`]: "export type { DemoService } from './service.ts'",
    }))
    return { findings: scanned, signatures: scanned.map(findingSignature) }
  }

  it('serializes each finding shape as one stable signature', () => {
    expect(fixture().signatures).toEqual([`${DEMO}/src/service.ts demo`])
  })

  it('accepts recorded signatures and rejects one beyond them or in another file', () => {
    const baseline = parseBaseline(fixture().signatures)
    const current = fixture()
    expect(compareBaseline(current.findings, baseline)).toEqual({ added: [], stale: [] })
    // The baseline records signatures, not occurrence counts, so repeats stay accepted.
    expect(compareBaseline([...current.findings, ...current.findings], baseline).added).toHaveLength(0)
    const moved = current.findings.map(finding => ({ ...finding, file: `${DEMO}/src/other.ts` }))
    expect(compareBaseline(moved, baseline).added).toHaveLength(current.findings.length)
  })

  it('reports a recorded signature that no longer exists', () => {
    expect(compareBaseline([], parseBaseline(fixture().signatures)).stale).toEqual(fixture().signatures)
  })

  it('rejects a malformed baseline and tolerates retired signatures until pruned', () => {
    expect(() => parseBaseline(['src/types.ts'])).toThrow(/signature strings/u)
    expect(() => parseBaseline({ signatures: [] })).toThrow(/signature strings/u)
    const root = clientRepo({
      [`${DEMO}/src/service.ts`]: CONTEXT_MERGE,
      [`${DEMO}/src/types.ts`]: "export type { DemoService } from './service.ts'",
      'scripts/cordis-context-isolation.baseline.json': '[]\n',
    })
    const signatures = scanContextIsolation(root).map(findingSignature)
    expect(() => verifyContextIsolation(root)).toThrow(/1 new finding/u)
    writeFileSync(join(root, 'scripts/cordis-context-isolation.baseline.json'), JSON.stringify(signatures, null, 2) + '\n')
    expect(verifyContextIsolation(root)).toBe(1)
    writeFileSync(join(root, `${DEMO}/src/types.ts`), 'export {}\n')
    expect(() => verifyContextIsolation(root)).not.toThrow()
    // With the re-export gone, the service declaration is unreachable from every types entry and Client file.
    expect(verifyContextIsolation(root, true)).toBe(0)
    expect(JSON.parse(readFileSync(join(root, 'scripts/cordis-context-isolation.baseline.json'), 'utf8'))).toEqual([])
  })
})
