// @vitest-environment jsdom
/** UserContent renders file cards, image slots, JSON blocks, and the reference summary through its slots. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { brandString } from '@qilin-agent/brand'
import type { AttachmentId, FileAttachmentRef, ImageAttachmentRef } from '@qilin-agent/attachment/types'
import type { PropsRenderFactories, PropsRenderSlots } from '@qilin-agent/client-ui-slots'
import type { UserContentData, UserContentInput } from '../src/client/contract/slots.ts'
import { UserContent } from '../src/client/chat/UserContent.tsx'
import { UserTextEntry } from '../src/client/chat/UserTextEntry.tsx'
import { zh } from '../src/client/locale.ts'

const AnyUserContent = UserContent as unknown as React.ComponentType<Record<string, unknown>>
const AnyUserTextEntry = UserTextEntry as unknown as React.ComponentType<Record<string, unknown>>


afterEach(cleanup)

const t = (key: string, values?: Record<string, unknown>): string => {
  let text = (zh as Record<string, string>)[key] ?? key
  for (const [name, value] of Object.entries(values ?? {})) {
    text = text.split('{' + name + '}').join(String(value))
  }
  return text
}

const image: ImageAttachmentRef = {
  attachmentId: brandString<AttachmentId>('sha256:' + 'a'.repeat(64)),
  mediaType: 'image/png', bytes: 68, width: 640, height: 320, name: 'history.png',
}
const file: FileAttachmentRef = {
  attachmentId: brandString<AttachmentId>('sha256:' + 'b'.repeat(64)), name: 'notes.txt', bytes: 23,
}

function renderUserContent(content: UserContentData, renderSlotStub?: (owner: { images: readonly unknown[] }) => React.ReactNode) {
  const imageOwners: Array<{ images: readonly unknown[]; compact: boolean }> = []
  const renderSlot = (renderSlotStub ?? ((_name: string, owner: { images: readonly unknown[]; compact?: boolean }) => {
    imageOwners.push({ images: owner.images, compact: owner.compact === true })
    return <div data-testid="user-image" data-count={owner.images.length} />
  })) as unknown as PropsRenderSlots<'conversation.chat.user.images'>['renderSlot']
  const renderFactorySlot = ((name: string, inner: Record<string, unknown>) => {
    if (name === 'conversation.user.text') return <AnyUserTextEntry {...(inner as unknown as Record<string, unknown>)} t={t as never} />
    return null
  }) as PropsRenderFactories['renderFactorySlot']
  const input = {
    content,
    loadImage: Object.assign(() => 'loaded', { peek: () => undefined }),
    facts: {}, interactive: false, ellipsis: false,
  } as unknown as UserContentInput
  const view = render(
    <AnyUserContent
      {...(input as unknown as Record<string, unknown>)}
      renderSlot={renderSlot} renderFactorySlot={renderFactorySlot} t={t as never}
    />,
  )
  return { view, imageOwners }
}

describe('UserContent', () => {
  it('renders a durable file card with its extension and size', () => {
    renderUserContent({ text: '', attachments: [{ type: 'file', file }], extraBlocks: [] })
    const card = screen.getByTitle('notes.txt')
    expect(card.textContent).toContain('TXT')
    expect(card.textContent).toContain('23B')
  })

  it('renders one compact image slot for several images and none for files only', () => {
    const one = renderUserContent({ text: '', attachments: [{ type: 'image', image: { attachment: image } }], extraBlocks: [] })
    expect(one.imageOwners[0]?.compact).toBe(false)
    const two = renderUserContent({
      text: '',
      attachments: [
        { type: 'image', image: { attachment: image } },
        { type: 'image', image: { attachment: image } },
      ],
      extraBlocks: [],
    })
    expect(two.imageOwners.every(owner => owner.compact)).toBe(true)
    const textOnly = renderUserContent({ text: 'hello', attachments: [], extraBlocks: [] })
    expect(textOnly.imageOwners).toHaveLength(0)
    expect(screen.getByText('hello')).toBeTruthy()
  })

  it('renders extra JSON blocks and the reference summary', () => {
    const { view } = renderUserContent({
      text: 'body',
      attachments: [],
      extraBlocks: [{ kind: 'todo' }],
      referenceLabels: ['你好', '研究笔记'],
    })
    expect(screen.getByText('body')).toBeTruthy()
    expect(view.container.textContent).toContain(t('message.extraBlock'))
    expect(view.container.textContent).toContain('研究笔记')
  })

  it('UserTextEntry decorates a confirmed session mention chip', () => {
    Element.prototype.scrollIntoView = vi.fn() as never
    const view = render(
      <AnyUserTextEntry
        {...({ text: '@你好在讲啥', facts: { sessionLabels: ['你好'] }, interactive: false, ellipsis: false } as unknown as Record<string, unknown>)}
        t={t as never}
      />,
    )
    expect(view.container.textContent).toContain('你好在讲啥')
    expect(view.container.querySelector('svg')).not.toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
  })

  it('UserTextEntry keeps unknown slash tokens plain and masks a credential', () => {
    const view = render(
      <AnyUserTextEntry
        {...({ text: '运行 /not-a-skill 然后看看 sk-a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6', facts: {}, interactive: false, ellipsis: false } as unknown as Record<string, unknown>)}
        t={t as never}
      />,
    )
    expect(view.container.textContent).toContain('/not-a-skill')
    expect(view.container.textContent).not.toContain('sk-a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6')
  })
})
