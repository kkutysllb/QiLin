// @vitest-environment jsdom
/** UserContent renders file cards, image slots, JSON blocks, and the reference summary through its slots. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { brandString } from '@qilin-agent/brand'
import type { AttachmentId, FileAttachmentRef, ImageAttachmentRef } from '@qilin-agent/attachment/types'
import type { MessageImageLoader, MessageImageSource } from '@qilin-agent/client-ui-conversation/client'
import type { GlobalStandardProps, PropsRenderFactories, PropsRenderSlots, SessionStandardProps, SlotFactoryMap } from '@qilin-agent/client-ui-slots'
import type { UserContentData } from '../src/client/contract/slots.ts'
import { UserContent } from '../src/client/chat/UserContent.tsx'
import { UserTextEntry } from '../src/client/chat/UserTextEntry.tsx'
import { zh } from '../src/client/locale.ts'
import { zh as commonZh } from '@qilin-agent/client-locale/src/locales/zh.ts'
import { contextMenuHook, makeTranslate, responsiveHooks, themeHooks } from '@qilin-agent/client-test-runtime'

type UserContentProps = React.ComponentProps<typeof UserContent>
type UserTextEntryProps = React.ComponentProps<typeof UserTextEntry>

afterEach(cleanup)

const t: UserContentProps['t'] = makeTranslate(zh, commonZh)

const image: ImageAttachmentRef = {
  attachmentId: brandString<AttachmentId>('sha256:' + 'a'.repeat(64)),
  mediaType: 'image/png', bytes: 68, width: 640, height: 320, name: 'history.png',
}
const file: FileAttachmentRef = {
  attachmentId: brandString<AttachmentId>('sha256:' + 'b'.repeat(64)), name: 'notes.txt', bytes: 23,
}

/** Fail-loud stand-in for framework hooks an isolated render never reads. */
const unused = (): never => { throw new Error('This isolated component does not consume framework hooks') }

const standard: GlobalStandardProps & SessionStandardProps = {
  ...themeHooks(),
  ...responsiveHooks(),
  sessionId: 'session-user-content' as UserContentProps['sessionId'],
  useSession: unused, useProjection: unused, useConversation: unused,
  useInput: unused, useChat: unused, useSessions: unused,
  useSessionRetainInfo: unused, useSessionAccess: unused, useWorkspaces: unused,
  useAccess: unused, usePanelInfo: unused, useRemoteAccess: unused,
  useSessionStatus: unused, useResource: unused, useWorkspaceAccess: unused,
  useTrajectory: unused, useContextMenu: contextMenuHook(),
  inputActions: { captureInsertion: unused, insertText: unused, setDraft: unused,
    persistDraft: () => {}, addAttachments: unused, removeAttachment: unused, pruneAttachments: unused, submit: unused },
}

/** Framework factory seats: an isolated render selects no local Components. */
const useContentFactorySlot: UserContentProps['useFactorySlot'] = () => () => null
const useTextFactorySlot: UserTextEntryProps['useFactorySlot'] = () => () => null
const SessionProvider: UserContentProps['SessionProvider'] = ({ children }) => children
const noopFactorySlot: PropsRenderFactories['renderFactorySlot'] = () => null
/** Every Factory input props visible to this program, for `'in'` narrowing in test dispatchers. */
type FactoryInputOf<F extends keyof SlotFactoryMap> =
  SlotFactoryMap[F] extends { props: infer P extends object } ? P : object
type FactoryInputs = { [F in keyof SlotFactoryMap]: FactoryInputOf<F> }[keyof SlotFactoryMap]

/**
 * Serve the sent-user-text Factory with its typed input; other Factory names
 * render nothing, matching the isolated render's declaration surface.
 */
function renderServedFactories(name: keyof SlotFactoryMap, inner: FactoryInputs): React.ReactNode {
  if (name === 'conversation.user.text' && 'text' in inner && 'facts' in inner && 'interactive' in inner) {
    return <UserTextEntry {...standard} useFactorySlot={useTextFactorySlot} {...inner} t={t} renderFactorySlot={noopFactorySlot} />
  }
  return null
}

function renderUserContent(
  content: UserContentData,
  renderSlotStub?: (key: string, owner: { images?: readonly MessageImageSource[]; compact?: boolean }) => React.ReactNode,
) {
  const imageOwners: Array<{ images: readonly MessageImageSource[]; compact: boolean }> = []
  const recordedRenderSlot = (_key: string, owner: { images?: readonly MessageImageSource[]; compact?: boolean }): React.ReactNode => {
    const images = owner.images ?? []
    imageOwners.push({ images, compact: owner.compact === true })
    return <div data-testid="user-image" data-count={images.length} />
  }
  const renderSlot: PropsRenderSlots<'conversation.chat.user.images'>['renderSlot'] = renderSlotStub ?? recordedRenderSlot
  const renderFactorySlot: PropsRenderFactories['renderFactorySlot'] = renderServedFactories
  const loadImage: MessageImageLoader = Object.assign(async () => 'loaded', { peek: () => undefined })
  const input: UserContentProps = {
    ...standard, SessionProvider, useFactorySlot: useContentFactorySlot,
    content, loadImage, facts: {}, interactive: false, ellipsis: false,
    renderSlot, renderFactorySlot, t,
  }
  const view = render(<UserContent {...input} />)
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
      <UserTextEntry {...standard} useFactorySlot={useTextFactorySlot} renderFactorySlot={noopFactorySlot}
        text="@你好在讲啥" facts={{ sessionLabels: ['你好'] }} interactive={false} ellipsis={false} t={t} />,
    )
    expect(view.container.textContent).toContain('你好在讲啥')
    expect(view.container.querySelector('svg')).not.toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
  })

  it('UserTextEntry keeps unknown slash tokens plain and masks a credential', () => {
    const view = render(
      <UserTextEntry {...standard} useFactorySlot={useTextFactorySlot} renderFactorySlot={noopFactorySlot}
        text="运行 /not-a-skill 然后看看 sk-a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6" facts={{}} interactive={false} ellipsis={false} t={t} />,
    )
    expect(view.container.textContent).toContain('/not-a-skill')
    expect(view.container.textContent).not.toContain('sk-a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6')
  })
})
