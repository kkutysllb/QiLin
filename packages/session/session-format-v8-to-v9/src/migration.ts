/** V8-to-V9 adjacency: the released rewind origin completes its version successor. */

import { SessionFormatError, defineSessionFormatMigration } from '@qilin-agent/session-format'
import type { SessionFormatEvent, SessionFormatEventRun, SessionFormatMigrationStage, SessionFormatMigrationStageInput } from '@qilin-agent/session-format'
import { assertReleasedV8Header } from '@qilin-agent/session-format-v7-to-v8'
import { assertReleasedV9Header } from './validation.ts'

/**
 * Header transition: pure identity besides the version literal. The rewind
 * origin value shipped inside V8 publications, so no stored field changes.
 */
export const sessionFormatV8ToV9 = defineSessionFormatMigration({
  name: '@qilin-agent/session-format-v8-to-v9',
  fromVersion: 8,
  toVersion: 9,
  migrateHeader(header) {
    assertReleasedV8Header(header)
    return { ...header, version: 9 }
  },
  createStage(input) { return new ReleasedV8ToV9Stage(input) },
  validateTargetHeader: assertReleasedV9Header,
})

class ReleasedV8ToV9Stage implements SessionFormatMigrationStage {
  readonly headerInheritedEventCount?: number
  private lastInheritedMarker: number | undefined

  constructor(private readonly input: SessionFormatMigrationStageInput) {
    assertReleasedV8Header(input.sourceHeader)
    // An unseeded source has a zero cut before EOF; a seeded cut waits for its end-seed marker.
    if (!input.sourceHeader.isSeeded) this.headerInheritedEventCount = 0
  }

  transformEvent(event: SessionFormatEvent, context: { emitEvent(event: SessionFormatEvent): void }): void {
    if (event.type === 'session/end-seed' && typeof event.data === 'object' && event.data !== null
      && (event.data as Record<string, unknown>)['inherited'] === true) {
      this.lastInheritedMarker = event.seq
    }
    context.emitEvent(event)
  }

  transformRun(run: SessionFormatEventRun, context: { emitRun(run: SessionFormatEventRun): void }): void {
    context.emitRun(run)
  }

  finish(): number {
    if (!this.input.sourceHeader.isSeeded) return 0
    if (this.lastInheritedMarker === undefined) {
      throw new SessionFormatError('format v8 seeded Session has no inherited end-seed marker')
    }
    return this.lastInheritedMarker
  }
}
