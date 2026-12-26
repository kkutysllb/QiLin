// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { createSnapshotStore } from '@qilin-agent/client-store'
import { bindSnapshotSelector, makeTranslate } from '@qilin-agent/client-test-runtime'
import { zh as commonZh } from '@qilin-agent/client-locale/src/locales/zh.ts'
import { AssistantMarkdown, type AssistantMarkdownProps } from '../src/client/chat/AssistantMarkdown.tsx'
import { ActivityPill, UsagePill, type StatPillProps } from '../src/client/chat/StatsPills.tsx'
import { zh } from '../src/client/locale.ts'
import { useSearchableHidden } from '../src/client/chat/searchable-hidden.ts'

const t: AssistantMarkdownProps['t'] = makeTranslate(zh, commonZh)
const renderMessageImages: AssistantMarkdownProps['renderMessageImages'] = () => null

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})


describe('render branch tails', () => {
  it('AssistantMarkdown reasoning row is ok-state when not the streaming tail', () => {
    const view = render(
      <AssistantMarkdown
        renderSlot={() => null}
        t={t}
        blocks={[{ kind: 'reasoning', text: 'done thinking' }, { kind: 'text', text: 'answer' }]}
        streaming
        renderMessageImages={renderMessageImages} useGroupAction={useSearchableHidden}
      />,
    )
    // reasoning at index 0 with a later block: running is false → ok state.
    expect(view.container.querySelector('[data-state="ok"]')).not.toBeNull()
  })

  it('omits composer statistics when neither projection is available', () => {
    const pillProps: StatPillProps = {
      usePerformanceUsage: bindSnapshotSelector(createSnapshotStore('detailed')),
      t,
      useProjection: () => undefined,
    }
    const view = render(
      <>
        <ActivityPill {...pillProps} />
        <UsagePill {...pillProps} />
      </>,
    )
    expect(view.container.textContent).toBe('')
  })

  it('AssistantMarkdown reasoning as the streaming tail renders the running ring', () => {
    const view = render(
      <AssistantMarkdown
        renderSlot={() => null}
        t={t}
        blocks={[{ kind: 'reasoning', text: 'still thinking' }]}
        streaming
        renderMessageImages={renderMessageImages} useGroupAction={useSearchableHidden}
      />,
    )
    expect(view.container.querySelector('[data-state="running"]')).not.toBeNull()
  })

})
