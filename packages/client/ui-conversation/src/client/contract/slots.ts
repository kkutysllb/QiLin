/** Target-neutral Conversation slot declarations and composed component props. */
import type { ReactNode, RefObject } from 'react'
import type { FileAttachmentRef, ImageAttachmentRef } from '@qilin-agent/attachment'
import type { SessionSnapshot } from '@qilin-agent/api-session-controller/client'
import type { FileUploadReceiptId } from '@qilin-agent/client-file-upload/client'
import type { WorkspaceSnapshot } from '@qilin-agent/api-workspace-controller/client'
import type {
  MaybeSnapshotSelectorHook, ObservableSnapshot, SnapshotSelectorHook,
} from '@qilin-agent/client-store'
import type { FileDragActions } from '@qilin-agent/client-ui-primitives'
import type {
  FactoryComponentPropsOf, FactoryLocalComponentPropsOf,
  InjectFace, PropsLocale, PropsRenderFactories, PropsRenderSlots, PropsRuntime, PropsStore, SlotMap,
} from '@qilin-agent/client-ui-slots'
import type { SessionPendingInteraction } from '@qilin-agent/client-ui-session/client'
import type {} from '@qilin-agent/client-ui-layout/client'
import type { SessionId } from '@qilin-agent/session/types'
import type { WorkspaceId } from '@qilin-agent/workspace/types'
import type { ComposerBlock } from './composer-blocks.ts'
import type { DraftAttachmentId, InputActions, InputNotice, InputState } from './input.ts'
import type { ComposerKeyboard, DraftSnapshot, EditSelection } from './draft-editor.ts'
import type { createConversationStore } from '../stores.ts'
import type { BusyEnterBehavior } from './composer-submission.ts'
import type { ConversationSnapshot } from './snapshot.ts'
import type { ViewTab } from './views.ts'

/** Browser-owned draft attachment that has not crossed the durable Host boundary. */
export type ComposerAttachment = ComposerImageAttachment | ComposerFileAttachment

/** Browser-owned image, base64-encoded into the prompt at send time. */
export interface ComposerImageAttachment {
  kind: 'image'
  id: DraftAttachmentId
  file: File
  previewUrl: string
  /** Intrinsic pixel width, filled asynchronously by the intake header probe. */
  width?: number
  /** Intrinsic pixel height, filled asynchronously by the intake header probe. */
  height?: number
}

/** Browser-owned generic file whose bytes upload to the Host as soon as it is picked. */
export interface ComposerFileAttachment {
  kind: 'file'
  id: DraftAttachmentId
  file: File
}

/** Upload lifecycle of one picked file draft (files upload on pick, not on send). */
export type DraftFileUpload =
  | { readonly status: 'uploading'; readonly loaded: number; readonly total?: number }
  | { readonly status: 'ready'; readonly receiptId: FileUploadReceiptId; readonly file: FileAttachmentRef }
  | { readonly status: 'error'; readonly message: string }

/** Per-draft upload states keyed by draft attachment id. */
export type DraftFileUploads = Readonly<Record<string, DraftFileUpload>>

/** Input state handed to the optional attachment presentation plugin. */
export interface ComposerAttachmentsOwnerProps {
  /** Browser-owned draft attachments in input order. */
  attachments: readonly ComposerAttachment[]
  /** Whether a document-level file drop may add attachments now. */
  canAcceptDrop: boolean
  /** Add one dropped batch through the composer's validation path. */
  onAddFiles: (files: readonly File[], directories?: ReadonlySet<File>) => void
  /** Remove one draft attachment through the Conversation service. */
  onRemoveAttachment: (id: DraftAttachmentId) => void
  /** Current per-draft upload states for file-kind attachments. */
  uploads: DraftFileUploads
  /** Restart one failed file upload. */
  onRetryFile: (id: DraftAttachmentId) => void
  /** Display-ready limits for the drop invitation. */
  dropLimits?: { readonly count: number; readonly size: string } | undefined
}

/**
 * One image inside a message record: a durable admitted reference, the local
 * preview of a submission echo whose admission is still in flight, or an image
 * on the web that a result names.
 */
export type MessageImageSource =
  | {
    readonly attachment: ImageAttachmentRef
    /** Presentation-only name for the thumbnail and lightbox; loading uses the original reference. */
    readonly label?: string
  }
  | {
    readonly preview: {
      /** Browser-owned preview URL (lifecycle stays with the submitter). */
      readonly url: string
      readonly name?: string
      /** Intrinsic pixel width, when the intake probe has resolved it. */
      readonly width?: number
      /** Intrinsic pixel height, when the intake probe has resolved it. */
      readonly height?: number
    }
  }
  | {
    /** An image on the web. Only the `inline` layout draws it; the other layouts leave it out. */
    readonly remote: {
      /** http(s) address the browser loads without a Referer; the producer rejects every other scheme. */
      readonly url: string
      readonly name?: string
      /** http(s) page the image was found on, which activating the image opens in place of the original. */
      readonly href?: string
    }
  }

/** Durable image loader with an optional synchronous cache read. */
export type MessageImageLoader = ((attachment: ImageAttachmentRef) => Promise<string>) & {
  peek?: (attachment: ImageAttachmentRef) => string | undefined
}

/** Message image group handed to the optional attachment presentation plugin. */
export interface MessageImagesOwnerProps {
  /** Durable references, submission-echo previews, or images on the web in source order. */
  images: readonly MessageImageSource[]
  /** Session-authorized image URL loader for the durable arm. */
  loadImage: MessageImageLoader
  /** Horizontal placement inside the owning record. */
  align: 'start' | 'end'
  /** Force every image into the compact message-attachment tile size. */
  compact?: boolean
  /** Fixed, uncropped thumbnail for an attachment list row. */
  thumbnail?: boolean
  /**
   * Text-height thumbnails for the end of a one-line row, each magnified on hover; the first three distinct images,
   * then a count. A container of at most 460px keeps the first only, and an image on the web that fails to load is
   * left out.
   */
  inline?: boolean
}

/** Root-scoped image gallery input with explicit reading authority. */
export interface MessageImagesContentInput extends MessageImagesOwnerProps {}

/** Slot-backed renderer used by Conversation targets without importing an attachment implementation. */
export type RenderMessageImages = (owner: Omit<MessageImagesOwnerProps, 'loadImage'>) => ReactNode

/** Selector hook over the current Session's assembled Conversation. */
export type UseConversation = SnapshotSelectorHook<ConversationSnapshot>
/** Selector hook over the registered Conversation View roster. */
export type UseConversationViews = SnapshotSelectorHook<readonly ViewTab[]>

declare module '@qilin-agent/client-ui-slots' {
  interface SlotMap {
    /** Conversation shell beneath its root-scoped main-panel entry. */
    'main.conversation': { kind: 'single'; scope: 'session-maybe' }
    /** Strict per-Session Conversation body. */
    'conversation.session': {
      kind: 'single'
      scope: 'session'
      owner: { view?: string }
    }
    /** Resident navigation container, including when no Session is selected. */
    'conversation.header': { kind: 'single'; scope: 'session-maybe' }
    /** Strict per-Session title, actions, and View navigation. */
    'conversation.session.header': {
      kind: 'single'
      scope: 'session'
      owner: {
        /** Parent-owned visibility shared with the header container styling. */
        hideChrome: boolean
      }
    }
    /** Optional replacement for one Session breadcrumb title. */
    'conversation.session.header.lineage': {
      kind: 'single'
      scope: 'session'
      owner: ConversationHeaderLineageOwnerProps
    }
    /** Title-adjacent Session actions in ascending order. */
    'conversation.session.header.actions': {
      kind: 'list'
      scope: 'session'
      owner: ConversationHeaderActionOwnerProps
    }
    /** Right-aligned Session utilities in ascending order. */
    'conversation.session.header.utilities': {
      kind: 'list'
      scope: 'session'
      owner: ConversationHeaderActionOwnerProps
    }
    /**
     * Global navigation before the Session title, available without a Session,
     * for window-chrome-adjacent controls (macOS desktop sidebar reopen and
     * New Session while the sidebar is hidden). The seat is laid out only while
     * its occupant renders something.
     */
    'conversation.header.leading': {
      kind: 'single'
      scope: 'root'
      owner: ConversationHeaderLeadingOwnerProps
    }
    /**
     * The header's far-right corner, past the utilities' edge and into the
     * header's own padding, for one control. The corner is laid out only while
     * its occupant renders something; an occupant with nothing to show renders
     * nothing, and the utilities take the header's edge.
     */
    'conversation.session.header.corner': {
      kind: 'single'
      scope: 'session'
      owner: ConversationHeaderCornerOwnerProps
    }
    /** Rows of the View tab row's More menu; the header shows More only while this list has registrations. */
    'conversation.session.header.views.actions': { kind: 'list'; scope: 'root'; owner: ConversationViewActionsOwnerProps }
    /** Registered Conversation target Views, rendered one at a time. */
    'conversation.view': { kind: 'list'; scope: 'session'; owner: ConvViewOwnerProps }
    /** Selector-routed replacements for the current Session's resident composer;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.composer': { kind: 'chain'; scope: 'session'; owner: ComposerChainProps }
    /** Workspace picker shown by the blank-session Hero. */
    'conversation.hero.workspace': { kind: 'single'; scope: 'root'; owner: EmptyWorkspaceOwnerProps }
    /**
     * Marks inside the New Session workspace control, before its folder icon: what a plugin adds to the workspace's
     * name for this Session, such as the machine its tool calls run on. Rendered only for a Session whose workspace
     * the control names, and only while a mark is registered. The root element of a mark is a flex item of the
     * control: it gives way before the workspace title (a large `flex-shrink` and its own `min-width`), and it holds
     * phrasing content without a control of its own, because the control is one button. The text of the marks comes
     * first in the control's accessible name. A control that shows a mark gives way before the row's other controls
     * and may exceed the 360px a control without one is limited to; a control that shows none is laid out as it is
     * without this list. A mark is not a second control: it holds no focusable or clickable element, and a pointer
     * over it, a press on it, and the keyboard's focus belong to the control.
     */
    'conversation.hero.workspace.mark': { kind: 'list'; scope: 'session'; inline: true }
    /** Brand mark shown before the blank-session headline. */
    'conversation.hero.brand.mark': { kind: 'single'; scope: 'root'; owner: HeroBrandMarkOwnerProps }
    /** Agent-preset control staged for a New Session. */
    'conversation.hero.agentPreset': { kind: 'single'; scope: 'session-maybe'; owner: HeroAgentPresetOwnerProps }
    /** Compact options right-aligned in the New Session row after the workspace and preset controls; rendered only with a Session. */
    'conversation.hero.options': { kind: 'list'; scope: 'session' }
    /** Full-width entries above the composer card;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.dock': { kind: 'list'; scope: 'session'; owner: InputZone }
    /** Floating entries rendered inside the resident composer card;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.overlay': { kind: 'list'; scope: 'session' }
    /**
     * Decorative draft reference icon keyed by source name. The entry receives the source's
     * `reference` ID, the icon `size` in CSS pixels and the placement `className`.
     * Invalid references skip the slot. For invalid references or unmatched sources, the chip
     * shows the standard icon for its appearance or `@` when it has no appearance.
     */
    'conversation.input.reference.icon': {
      kind: 'keyed'
      scope: 'session'
      inline: true
      owner: ConversationInputReferenceIconOwnerProps
    }
    /** Ambient entries below the composer card;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.composer.dock': { kind: 'list'; scope: 'session' }
    /** Compact controls at the left of the composer tool row;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.left': { kind: 'list'; scope: 'session' }
    /** Compact controls before the composer submit action;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.right': { kind: 'list'; scope: 'session' }
    /**
     * Compact action after the model selector; it can expand across the toolbar while
     * retaining the editor and submit action. Fixed overlays must portal to the document
     * body because the docked composer contains them.
     */
    'conversation.input.activity': { kind: 'single'; scope: 'session'; owner: InputActivityOwnerProps }
    /** Resident composer body, including the no-Session inert state;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.composer.bar': { kind: 'single'; scope: 'session-maybe'; owner: ComposerBarOwnerProps }
    /** Optional draft-attachment rail and drop target;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.attachments': {
      kind: 'single'
      scope: 'session-maybe'
      owner: ComposerAttachmentsOwnerProps
    }
    /** Plan control inside the composer tool row;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.plan': { kind: 'single'; scope: 'session'; owner: InputControlOwnerProps }
    /** Current-session permission control inside the composer tool row;
    /** fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.permission': { kind: 'single'; scope: 'session'; owner: InputControlOwnerProps }
    /** Current-session collaboration control immediately right of the permission control;
     * fixed overlays must portal to the document body because the docked composer contains them. */
    'conversation.input.team': { kind: 'single'; scope: 'session'; owner: InputControlOwnerProps }
    /**
     * Model selector inside the composer tool row. When expanded controls cannot
     * share a line, the row sets --dsh-composer-model-text-display to none and
     * --dsh-composer-model-icon-display to block for an occupant's compact display.
     * Fixed overlays must portal to the document body because the docked
     * composer contains them.
     */
    'conversation.input.model': { kind: 'single'; scope: 'session'; owner: InputControlOwnerProps }
  }

  interface SlotFactoryMap {
    /** Reusable Conversation content instantiated by presentation hosts. */
    'conversation.content': {
      scope: 'session-maybe'
      props: ConversationContentInputProps
      children: {
        'conversation.session': { kind: 'single'; scope: 'session' }
        'conversation.composer': { kind: 'chain'; scope: 'session' }
        'conversation.composer.bar': { kind: 'single'; scope: 'session-maybe' }
        'conversation.input.dock': { kind: 'list'; scope: 'session' }
        'conversation.hero.brand.mark': { kind: 'single'; scope: 'root' }
        'conversation.hero.workspace': { kind: 'single'; scope: 'root' }
        'conversation.hero.workspace.mark': { kind: 'list'; scope: 'session'; inline: true }
        'conversation.hero.agentPreset': { kind: 'single'; scope: 'session-maybe' }
        'conversation.hero.options': { kind: 'list'; scope: 'session' }
      }
      inject: ConversationInjected
      locale: 'conversation'
      slots: {
        views: { scope: 'session' }
        widthControls: { scope: 'root'; props: ConversationWidthControlsInputProps }
      }
    }
    /** Official reusable gallery, with explicit authorized loading and optional caller copy. */
    'conversation.images.content': {
      scope: 'root'
      props: MessageImagesContentInput
      inject: { readonly fileDrag: FileDragActions }
      locale: 'conversation'
    }
  }

  interface GlobalStandardProps {
    /** Workspace selector supplied by the independently loaded Workspace UI. */
    useWorkspaces: SnapshotSelectorHook<WorkspaceSnapshot>
  }

  interface SessionStandardProps {
    /** Selector hook over target-neutral Conversation assembly. */
    useConversation: UseConversation
    /** Selector hook over the Session input machine. */
    useInput: SnapshotSelectorHook<InputState>
    /** Stable public input actions for this Session. */
    inputActions: InputActions
  }

  interface SessionMaybeStandardProps {
    /** Selector hook whose values are absent without a current Session. */
    useConversation: MaybeSnapshotSelectorHook<ConversationSnapshot>
    /** Input values are absent without a current Session. */
    useInput: MaybeSnapshotSelectorHook<InputState>
    /** Input actions are absent without a current Session. */
    inputActions: InputActions | undefined
  }
}

/** Owner share of the Hero agent-preset control. */
export interface HeroAgentPresetOwnerProps {
  /** Marker field: the occupant owns its roster and staged selection. */
  children?: never
}

/** Header actions derive their state from standard Session props. */
export interface ConversationHeaderActionOwnerProps {
  /** Marker field: entries receive no owner-specific values. */
  children?: never
}

/** The header corner's occupant derives its state from standard Session props. */
export interface ConversationHeaderCornerOwnerProps {
  /** Marker field: the occupant receives no owner-specific values. */
  children?: never
}

/** The leading seat's occupant derives its state from standard Session props. */
export interface ConversationHeaderLeadingOwnerProps {
  /** Marker field: the occupant receives no owner-specific values. */
  children?: never
}

/** Plain breadcrumb data handed to the optional lineage renderer. */
export interface ConversationHeaderLineageOwnerProps {
  /** Session represented by this breadcrumb title. */
  lineageSessionId: SessionId
  /** Display title available to a combined title/control renderer. */
  displayTitle: string
  /** Navigate to an ancestor title when present. */
  openTitle?: () => void
}

/** Point-in-time owner values for composer extension entries. */
export interface InputZone {
  readonly session: SessionSnapshot
  readonly input: InputState
}

/** Conversation View entries obtain their data from registered standard hooks. */
export interface ConvViewOwnerProps {
  /** Focus request addressed to the selected View. */
  viewRequest: import('./views.ts').ConversationViewRequest | null
  /** Select a View and address one opaque focus identity to it. */
  openView: (view: string, focus: string) => void
  /** Acknowledge the current one-shot focus request. */
  completeViewRequest: () => void
  /** Marker field: the shell gives Views no owner-specific values. */
  children?: never
}

/** Base props of one target-owned Conversation View entry. */
export type ConvViewProps = PropsRuntime<'conversation.view'>

/** Business callbacks injected into the resident Conversation shell. */
export interface ConversationInjected {
  /** Connect and open a blank Session in the selected Workspace. */
  selectWorkspace: (workspaceId: WorkspaceId) => Promise<void>
  /** Session-addressed composer block source, or the stable absent source. */
  hooks: {
    composerBlock: ObservableSnapshot<ComposerBlock | undefined>
    /** True while a mark is registered for the New Session workspace control. */
    workspaceMark: ObservableSnapshot<boolean>
    /** Live transcript content width (px, or 0 for the adaptive column clamp). */
    contentWidth: ObservableSnapshot<number>
  }
  /** Persist a transcript content width requested by a width-handle drag. */
  setContentWidth: (px: number) => void
}

/** Business callbacks injected into the strict Session body. */
export interface ConversationSessionInjected {
  /** Package-owned View roster source bound only for the Conversation body. */
  readonly hooks: { readonly conversationViews: ObservableSnapshot<readonly ViewTab[]> }
  /** Bind input draft persistence to the Session-owned store instance. */
  bindDraftPersistence: (write: (draft: DraftSnapshot) => void) => () => void
  /** Select and activate one View while addressing an opaque focus request to it. */
  openView: (view: string, focus: string) => void
}

/** One customizable View tab listed in the More menu. */
export interface ConversationViewActionEntry {
  /** View id. */
  readonly id: string
  /** Resolved View label. */
  readonly label: string
  /** False while the View is manually unpinned. A pinned View still enters More when the header's width budget cannot hold it. */
  readonly pinned: boolean
  /** Whether this View is selected in this Session, independently of its pin state. */
  readonly active?: boolean
}

/** Owner share of the View tab row's More menu rows. */
export interface ConversationViewActionsOwnerProps {
  /** Views outside the header in registration order. */
  readonly entries: readonly ConversationViewActionEntry[]
  /**
   * Select a View in this Session without changing its pin state.
   * @param id - Listed View id.
   */
  readonly onOpen: (id: string) => void
  /**
   * Pin or unpin a View in every Session.
   * @param id - Listed View id.
   * @param pinned - Whether the View is manually pinned; the width budget can still fold it into More.
   */
  readonly onPinnedChange: (id: string, pinned: boolean) => void
  /** Close the More menu. */
  readonly onDismiss: () => void
}

/** Business callbacks injected into the strict Session header. */
export interface ConversationSessionHeaderInjected {
  /** Package-owned View roster source bound only for the Conversation header. */
  readonly hooks: {
    readonly conversationViews: ObservableSnapshot<readonly ViewTab[]>
    /** Ids of unpinned View tabs held in memory and shared by every Session until plugin reload. */
    readonly entryPins: ObservableSnapshot<readonly string[]>
    /** Whether `conversation.session.header.views.actions` has registrations. */
    readonly entryActions: ObservableSnapshot<boolean>
  }
  /**
   * Pin or unpin one View tab in every Session; Chat is ignored.
   * @param id - View id.
   * @param pinned - Whether the View is manually pinned; the width budget can still fold it into More.
   */
  setPinned: (id: string, pinned: boolean) => void
  /** Select a Session through the Session Controller. */
  open: (sessionId: SessionId) => void
  /** Select and activate one registered Conversation View. */
  selectView: (view: string) => void
}

/** Owner share of the resident composer bar. */
export interface ComposerBarOwnerProps {
  /** Hero uses centered placement; composer uses the active bottom placement. */
  variant: 'hero' | 'composer'
  /** A feature-owned reason that makes message input inert while leaving model selection live. */
  blocked?: { readonly reason: string }
  /** Lock all message actions while preserving the resident composer surface. */
  disabled?: boolean
  /** Whether the shared Workspace picker is expanded. */
  workspacePickerOpen?: boolean
  /** Open the Workspace picker from the inert composer surface. */
  onRequestWorkspace?: () => void
  placeholder?: string
  /** Optional content rendered above the composer surface. */
  accessory?: ReactNode
}

/** One mounted composer that can receive files pasted outside its editor. */
export interface ComposerFileIntakeTarget {
  /** The composer card; its presence decides whether the target is on screen. */
  readonly card: HTMLElement
  /** Whether this composer is the main Conversation input, the fallback address. */
  readonly main: boolean
  /** Whether this composer can accept files right now. */
  accepts(): boolean
  /**
   * Add pasted files to the draft.
   * @param files - clipboard files in clipboard order.
   * @param directories - the members reported as directories, when any.
   */
  add(files: readonly File[], directories?: ReadonlySet<File>): void
}

/**
 * Register one composer with the plugin's document-level paste router.
 * @param target - the composer card, its intake predicate, and its add gesture.
 * @returns the registration's disposer.
 */
export type ComposerFileIntake = (target: ComposerFileIntakeTarget) => () => void

/** Package-private operations injected into the resident composer bar. */
export interface ComposerBarInjected {
  keyboard: ComposerKeyboard | undefined
  addFiles: ((files: readonly File[], directories?: ReadonlySet<File>) => string | null) | undefined
  removeAttachment: ((id: DraftAttachmentId) => void) | undefined
  resolveDraftAttachments: ((ids: readonly DraftAttachmentId[]) => readonly ComposerAttachment[]) | undefined
  /** Restart one failed file upload; absent without a session. */
  retryFileUpload: ((id: DraftAttachmentId) => void) | undefined
  toggleCommandMenu: ((selection: EditSelection) => void) | undefined
  stop: (() => void) | undefined
  /** Wake the session to consume its already-pending queued messages; absent without a session. */
  resumeQueue: (() => Promise<void>) | undefined
  /**
   * Join this composer to the plugin's paste router, so a file pasted while the
   * editor is unfocused still lands in the most recently used composer.
   */
  registerFileIntake?: ComposerFileIntake | undefined
  hooks: {
    /** Readable sequence while the fixed Stop command is registered. */
    stopShortcut: ObservableSnapshot<readonly string[]>
    /**
     * Delivery mode for the Send button and for plain Enter in the collapsed
     * composer while the addressed agent is busy.
     */
    busyEnter: ObservableSnapshot<BusyEnterBehavior>
    /** Live per-draft upload states for file-kind drafts. */
    fileUploads: ObservableSnapshot<DraftFileUploads>
    notices: ObservableSnapshot<InputNotice | null>
    lexicon: ObservableSnapshot<ReadonlyMap<'/' | '@', readonly string[]>>
    menuLauncher: ObservableSnapshot<string | null>
  }
}

/** Owner share of the named plan, permission, and model controls. */
export interface InputControlOwnerProps {
  /** Whether the composer currently refuses interaction. */
  locked: boolean
}

/** Inputs from the draft reference chip to its source's icon renderer. */
export interface ConversationInputReferenceIconOwnerProps {
  /** Reference ID scoped to the source. */
  readonly reference: string
  /** Icon width and height in CSS pixels. */
  readonly size: number
  /** Class for positioning the icon within the chip. */
  readonly className: string | undefined
}

/** A toolbar activity hides ordinary accessory controls while expanded; its occupant must release expansion on unmount. */
export interface InputActivityOwnerProps extends InputControlOwnerProps {
  /** @param active - whether the occupant needs the toolbar width before the submit action. */
  onActiveChange: (active: boolean) => void
}

/**
 * Full props of the resident composer bar. The default child keys are the ones
 * the built-in composer bar declares, so a plugin replacement keeps its type
 * when the built-in composer gains a slot; a replacement can pass
 * `keyof typeof children` to derive its render keys from its own child table.
 */
export type ComposerBarProps<K extends keyof SlotMap & string =
  | 'conversation.input.attachments' | 'conversation.input.overlay'
  | 'conversation.input.reference.icon'
  | 'conversation.input.permission' | 'conversation.input.team'
  | 'conversation.input.left' | 'conversation.input.plan'
  | 'conversation.input.right' | 'conversation.input.model' | 'conversation.input.activity'
  | 'conversation.composer.dock'> =
  PropsRuntime<'conversation.composer.bar'>
  & PropsRenderSlots<K>
  & InjectFace<ComposerBarInjected>
  & PropsLocale<'conversation'>

/** Owner values used to elect a composer takeover. */
export interface ComposerChainProps {
  /** Current Session identity used by temporary business-owned entries. */
  sessionId: SessionId | undefined
  /** Current Session lifecycle state, absent without a selected Session. */
  session: SessionSnapshot | undefined
  /** Effective business-owned interaction awaiting the user in this Session. */
  pendingInteraction: SessionPendingInteraction | undefined
}

/** Presentation props supplied to the blank-session brand mark. */
export interface HeroBrandMarkOwnerProps {
  /** Requested square edge in pixels. */
  size: number
  /** Host class preserving the surrounding mark geometry. */
  className?: string | undefined
}

/** Full props of the resident optional-Session Conversation shell. */
export type ConversationSlotProps =
  PropsRuntime<'main.conversation'>
  & PropsRenderSlots<'conversation.header'>
  & PropsRenderFactories

/** Full props of the resident navigation header. */
export type ConversationHeaderProps =
  PropsRuntime<'conversation.header'>
  & PropsRenderSlots<'conversation.header.leading' | 'conversation.session.header'>

/** Inputs shared by main and embedded Conversation content occurrences. */
export interface ConversationContentInputProps {
  variant: 'main' | 'embedded'
  phase: 'settling' | 'hero' | 'active'
  hero: boolean
}

/** Values passed from shared content to its occurrence-selected width controls. */
export interface ConversationWidthControlsInputProps {
  /** Mounted Conversation body measured and styled by the selected controls. */
  container: HTMLDivElement | null
  /** Current body phase; handles render only for an active transcript. */
  phase: ConversationContentInputProps['phase']
}

/** Full props of the reusable Conversation Factory definition. */
export type ConversationContentProps = FactoryComponentPropsOf<'conversation.content'>

/** Shared target-neutral Conversation store handle. */
export type ConversationStore = ReturnType<typeof createConversationStore>

/** Full props of the Factory's caller-selectable Conversation View position. */
export type ConversationViewsProps = FactoryLocalComponentPropsOf<'conversation.content', 'views'>

/** Full props of the Factory's caller-selected width-control position. */
export type ConversationWidthControlsProps =
  FactoryLocalComponentPropsOf<'conversation.content', 'widthControls'>

/** Full props of the strict Session body. */
export type ConversationSessionSlotProps =
  PropsRuntime<'conversation.session'>
  & PropsRenderSlots<'conversation.view'>
  & PropsStore<ConversationStore>
  & InjectFace<ConversationSessionInjected>

/** Full props of the strict Session header. */
export type ConversationSessionHeaderSlotProps =
  PropsRuntime<'conversation.session.header'>
  & PropsRenderSlots<
    'conversation.session.header.lineage'
    | 'conversation.session.header.actions'
    | 'conversation.session.header.utilities'
    | 'conversation.session.header.corner'
    | 'conversation.session.header.views.actions'
  >
  & PropsStore<ConversationStore>
  & InjectFace<ConversationSessionHeaderInjected>
  & PropsLocale<'conversation'>

/** Full props of the draft-attachment renderer. */
export type ComposerAttachmentsProps =
  PropsRuntime<'conversation.input.attachments'> & PropsLocale<'conversation'>

/** Owner share common to blank-session Workspace pickers. */
export interface EmptyWorkspaceOwnerProps {
  open: boolean
  anchorRef?: RefObject<HTMLElement | null>
  /** Currently selected Workspace, when available. */
  selectedId?: WorkspaceId | undefined
  onPick: (workspaceId: WorkspaceId) => void
  onClose: () => void
}
