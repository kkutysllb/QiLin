import { describe, expect, it } from 'vitest'
import { installationDirectoryEnvironment } from '../src/installation-directory.ts'

describe('Desktop installation directory', () => {
  it('names the executable directory of the installed Windows application', () => {
    expect(installationDirectoryEnvironment('win32', true, 'D:\\QiLin\\QiLin.exe'))
      .toEqual({ QILIN_DESKTOP_INSTALLATION_DIRECTORY: 'D:\\QiLin' })
  })

  it.each([
    ['a Windows development run', 'win32', false, 'C:\\repo\\node_modules\\electron\\dist\\electron.exe'],
    ['the installed macOS application', 'darwin', true, '/Applications/QiLin.app/Contents/MacOS/QiLin'],
    ['the installed Linux application', 'linux', true, '/opt/QiLin/qilin'],
  ] as const)('names no directory for %s', (_case, platform, packaged, executable) => {
    expect(installationDirectoryEnvironment(platform, packaged, executable)).toEqual({})
  })
})
