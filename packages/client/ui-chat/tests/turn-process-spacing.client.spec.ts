/** CSS checks for the process-row spacing the transcript flow rhythm documents. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const read = (name: string): string =>
  readFileSync(fileURLToPath(new URL(`../src/client/chat/${name}`, import.meta.url)), 'utf8')

describe('process-row spacing', () => {
  it('keeps every flow row on the shared flow-gap rhythm and caps a closed group body', () => {
    const sheet = read('ChatView.module.css')
    expect(sheet).toMatch(/margin-top:\s*var\(--qilin-chat-flow-gap,\s*4px\)/)
    // The uncapped expanded body keeps the same rhythm: no wider secondary gap exists.
    const group = read('ChatGroupSeat.module.css')
    expect(group).not.toMatch(/flow-gap/s)
    expect(group).toMatch(/\.body\s*\{[^}]*max-height:\s*min\(400px, 50vh\)/s)
  })
})
