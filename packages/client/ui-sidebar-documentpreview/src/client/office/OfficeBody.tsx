/** Office owns source loading, conversion failures, and font notices around the shared PDF view. */
import { useCallback, useEffect, type ReactNode } from 'react'
import type { PropsLocale, PropsRenderSlots, PropsRuntime, PropsStore, SlotHookFactory } from '@qilin-agent/client-ui-slots'
import type { RemoteFailure } from '@qilin-agent/api-remotes/client'
import type { TabId } from '@qilin-agent/client-ui-dockkit'
import { Button, FileTypeIcon, classifyFileType } from '@qilin-agent/client-ui-primitives'
import { pathPartsOf } from '@qilin-agent/util-workspace-path'
import type { UseSidebarRightTabInfo } from '@qilin-agent/client-ui-sidebar-right/client'
import type { DocumentBodyOwner, DocumentContent, DocumentPreviewProps } from '../document/contract.ts'
import { hostFileOf } from '../rpc.ts'
import { LoadingIndicator } from '../LoadingIndicator.tsx'
import type { ReadOfficeDocument } from './cache.ts'
import type { OfficeStore } from './store.ts'
import { FontNotice } from './FontNotice.tsx'
import common from '../TextPreview.module.css'
import css from './OfficeBody.module.css'

/** Inputs of the optional native Office renderer; the document preview keeps the format-specific fallback. */
export interface OfficeNativeOwner extends Pick<DocumentBodyOwner, 'resourceAddress' | 'content'> {
  /**
   * Report that native rendering of this owner's content revision cannot open or stopped rendering after opening; call
   * it from an event or failure callback, never during render. The body replaces this slot with the format-specific
   * fallback until the content revision changes, including through reload. Calls for a superseded revision or a closed
   * tab are ignored.
   */
  readonly onNativeUnavailable: () => void
}

declare module '@qilin-agent/client-ui-slots' {
  interface SlotMap {
    /** Native controls alongside the shared document reload action. */
    'sidebar.right.tab.document.office.native.action': {
      kind: 'single'
      scope: 'session'
      owner: { readonly content: DocumentContent }
      hookContext: UseSidebarRightTabInfo
      inject: { hooks: { tabInfo: SlotHookFactory<'sidebar.right.tab.document', UseSidebarRightTabInfo> } }
    }
    /**
     * Optional Desktop renderer for DOCX and PPTX sources. The body renders the format-specific fallback itself:
     * without a registration, for other formats, and after the renderer reports that native rendering cannot open
     * or stopped rendering after opening.
     */
    'sidebar.right.tab.document.office.native': {
      kind: 'single'
      scope: 'session'
      owner: OfficeNativeOwner
      hookContext: UseSidebarRightTabInfo
      inject: { hooks: { tabInfo: SlotHookFactory<'sidebar.right.tab.document', UseSidebarRightTabInfo> } }
    }
    /** PDF presentation supplied with Office-owned converted bytes. */
    'sidebar.right.tab.document.office.spreadsheet': {
      kind: 'keyed'
      scope: 'session'
      owner: DocumentBodyOwner
      hookContext: UseSidebarRightTabInfo
      inject: { hooks: { tabInfo: SlotHookFactory<'sidebar.right.tab.document', UseSidebarRightTabInfo> } }
    }
    /** PDF presentation supplied with Office-owned converted bytes. */
    'sidebar.right.tab.document.office.pdf': {
      kind: 'keyed'
      scope: 'session'
      owner: DocumentBodyOwner
      hookContext: UseSidebarRightTabInfo
      inject: { hooks: { tabInfo: SlotHookFactory<'sidebar.right.tab.document', UseSidebarRightTabInfo> } }
    }
  }
}

/** Office loading callbacks supplied by the registration's services. */
export interface OfficeBodyInjected {
  readonly read: ReadOfficeDocument
  /** @param failure - declared file-read failure or conversion exception message. @returns localized display text. */
  readonly describeFailure: (failure: RemoteFailure | { readonly message: string }) => string
  /** @param tab - owning tab. @param signal - tab lifetime, including hidden bodies. */
  readonly retainTab: (tab: TabId, signal: AbortSignal) => void
}

/** Office body inputs and its private PDF child. */
export type OfficeBodyProps = DocumentPreviewProps & PropsStore<OfficeStore> & OfficeBodyInjected
  & PropsLocale<'sidebarOffice'> & PropsRenderSlots<'sidebar.right.tab.document.office.pdf' | 'sidebar.right.tab.document.office.spreadsheet' | 'sidebar.right.tab.document.office.native'>

/**
 * Load one Office revision and preserve its result while its tab remains open.
 * @param props - renderer loading request, tab state, conversion callbacks, and PDF slot.
 * @returns conversion status or the font notice and PDF scrollport.
 */
function OfficeFallbackBody(props: OfficeBodyProps): ReactNode {
  const { tab } = props.useTabInfo()
  const { actions, read, retainTab, describeFailure, resourceAddress, t } = props
  const request = props.content.kind === 'renderer' ? props.content : undefined
  const revision = request?.revision
  const held = props.useStore(state => state.byTab[tab.id])
  const view = held?.revision === revision ? held : undefined
  const settled = view?.file !== undefined || view?.failure !== undefined
  useEffect(() => { retainTab(tab.id, tab.signal) }, [retainTab, tab.id, tab.signal])
  useEffect(() => {
    if (revision === undefined || settled || tab.signal.aborted) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tab.signal])
    actions.loading(tab.id, revision)
    void read(hostFileOf(resourceAddress), signal).then((result) => {
      if (signal.aborted) return
      if (result.ok) actions.complete(tab.id, revision, result.value)
      else actions.failed(tab.id, revision, { code: result.error.code, message: describeFailure(result.error) })
    }, (error: unknown) => {
      if (!signal.aborted) actions.failed(tab.id, revision, {
        code: 'gateway/internal', message: describeFailure({ message: error instanceof Error ? error.message : String(error) }),
      })
    })
    return () => { controller.abort() }
  }, [revision, resourceAddress, tab.id, tab.signal, read, actions, describeFailure, settled])
  const file = view?.file
  const failure = view?.failure
  useEffect(() => { if (file !== undefined) request?.loaded(file.version) }, [file, request?.loaded])
  // A settled failure ends the shared load, so a later file change can start another revision.
  useEffect(() => { if (failure !== undefined) request?.failed() }, [failure, request?.failed])
  if (request === undefined) return null
  if (view?.failure !== undefined) {
    const { name } = pathPartsOf(resourceAddress)
    return <div className={common.empty} data-textpreview-failed={view.failure.code}>
      <FileTypeIcon kind={classifyFileType(name)} size={36} />
      <p className={common.emptyLine}>{view.failure.message}</p>
      <Button size="sm" onClick={request.reload}>{t('retry')}</Button>
    </div>
  }
  if (file === undefined) return <LoadingIndicator className={common.statusLine} label={t('loading')} />
  return <div className={css.body}>
    <FontNotice resourceAddress={resourceAddress} sourceVersion={file.version} fonts={file.missingFonts} t={t} />
    {props.renderSlot(/\.xlsx?$/i.test(hostFileOf(resourceAddress).path) ? 'sidebar.right.tab.document.office.spreadsheet' : 'sidebar.right.tab.document.office.pdf', {
      resourceAddress, content: { kind: 'bytes', data: file.data }, wrap: props.wrap, scrollportRef: props.scrollportRef,
      addResource: props.addResource, setResources: props.setResources,
    }, { entryKey: '@qilin-agent/client-ui-sidebar-documentpreview/office', hookContext: props.useTabInfo })}
  </div>
}

/**
 * Offer Desktop native rendering while retaining the existing PDF implementation.
 * @param props - Versioned document request and renderer-owned fallback state.
 * @returns Native body when registered and available for this revision, otherwise the PDF fallback.
 */
export function OfficeBody(props: OfficeBodyProps): ReactNode {
  const { tab } = props.useTabInfo()
  const { actions, retainTab } = props
  const revision = props.content.kind === 'renderer' ? props.content.revision : undefined
  const unavailable = props.useStore(state => state.nativeUnavailable[tab.id])
  useEffect(() => { retainTab(tab.id, tab.signal) }, [retainTab, tab.id, tab.signal])
  const onNativeUnavailable = useCallback(() => {
    if (revision !== undefined && !tab.signal.aborted) actions.nativeUnavailable(tab.id, revision)
  }, [actions, revision, tab.id, tab.signal])
  const fallback = <OfficeFallbackBody {...props} />
  if (typeof props.resourceAddress !== 'string' || !/\.(?:docx|xlsx|pptx)$/i.test(props.resourceAddress)) return fallback
  if (revision !== undefined && unavailable === revision) return fallback
  return props.renderSlot('sidebar.right.tab.document.office.native', {
    resourceAddress: props.resourceAddress, content: props.content, onNativeUnavailable,
  }, { hookContext: props.useTabInfo, fallback })
}

/** Inputs of the Office toolbar seat: the loaded content plus the native control slot. */
export type OfficeNativeActionProps = PropsRuntime<'sidebar.right.tab.document.action'>
  & PropsRenderSlots<'sidebar.right.tab.document.office.native.action'>

/**
 * Forward the native toolbar seat for the loaded Office revision.
 * @param props - toolbar content, tab reader, and slot dispatcher.
 * @returns native header controls, if a native renderer registered them.
 */
export function OfficeNativeAction(props: OfficeNativeActionProps): ReactNode {
  const { content, useTabInfo, renderSlot } = props
  return renderSlot('sidebar.right.tab.document.office.native.action', { content }, { hookContext: useTabInfo })
}
