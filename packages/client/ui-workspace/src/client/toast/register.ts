/** Business-owned mappings into the keyed Workspace Toast slot. */
import type { Context } from '@qilin-agent/kylin'
import type { PropsRuntime } from '@qilin-agent/client-ui-slots'
import type { ToastDisplayInjected } from '../contract/toast.ts'
import { ToastEntry, WorkspaceToast } from './Toast.tsx'

/**
 * Register notice presentations with their business-owned display fields.
 * @param ctx - Workspace plugin context.
 */
export function registerToasts(ctx: Context): void {
  ctx.slots.registerFactory({ name: 'workspace.toast.content', scope: 'root' }, WorkspaceToast)
  ctx.slots.inject('workspace.toast', function* () {
    yield ctx.slots.register({
      name: 'workspace.toast', key: 'sessionIdCopied', locale: 'workspace',
      inject: (): ToastDisplayInjected<'sessionIdCopied'> => ({
        display: (_notice, t) => ({ text: t('toast.sessionIdCopied'), tone: 'success' }),
      }),
    }, ToastEntry<PropsRuntime<'workspace.toast', 'sessionIdCopied'>>)
    yield ctx.slots.register({
      name: 'workspace.toast', key: 'createFailed', locale: 'workspace',
      inject: (): ToastDisplayInjected<'createFailed'> => ({
        display: notice => ({ text: notice.message, tone: 'warning' }),
      }),
    }, ToastEntry<PropsRuntime<'workspace.toast', 'createFailed'>>)
    yield ctx.slots.register({
      name: 'workspace.toast', key: 'sessionIdCopyFailed', locale: 'workspace',
      inject: (): ToastDisplayInjected<'sessionIdCopyFailed'> => ({
        display: (_notice, t) => ({ text: t('toast.sessionIdCopyFailed'), tone: 'warning' }),
      }),
    }, ToastEntry<PropsRuntime<'workspace.toast', 'sessionIdCopyFailed'>>)
    yield ctx.slots.register({
      name: 'workspace.toast', key: 'sessionDeleted', locale: 'workspace',
      inject: (): ToastDisplayInjected<'sessionDeleted'> => ({
        display: (_notice, t) => ({ text: t('toast.sessionDeleted'), tone: 'success' }),
      }),
    }, ToastEntry<PropsRuntime<'workspace.toast', 'sessionDeleted'>>)
    yield ctx.slots.register({
      name: 'workspace.toast', key: 'sessionDeleteBusy', locale: 'workspace',
      inject: (): ToastDisplayInjected<'sessionDeleteBusy'> => ({
        display: (_notice, t) => ({ text: t('toast.sessionDeleteBusy'), tone: 'warning' }),
      }),
    }, ToastEntry<PropsRuntime<'workspace.toast', 'sessionDeleteBusy'>>)
    yield ctx.slots.register({
      name: 'workspace.toast', key: 'sessionDeleteFailed', locale: 'workspace',
      inject: (): ToastDisplayInjected<'sessionDeleteFailed'> => ({
        display: (_notice, t) => ({ text: t('toast.sessionDeleteFailed'), tone: 'warning' }),
      }),
    }, ToastEntry<PropsRuntime<'workspace.toast', 'sessionDeleteFailed'>>)
  })
}
