/** Session-targeted confirmation that outlives the composer control which opened it. */
import { useCallback, useState } from 'react'
import { Button, IconWarningOutlineRegular, Modal, Toast } from '@qilin-agent/client-ui-primitives'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type { SessionId } from '@qilin-agent/session/types'
import type { NS } from './locales.ts'
import css from './TeamDisableConfirmation.module.css'

/** The originating Session remains the target while the dialog is open. */
export interface TeamDisableRequest {
  sessionId: SessionId
  /** Localized notice shown when the Session saved but the default for new Sessions did not. */
  warning?: string
}

/** Confirmation request and Session-bound selection callbacks supplied by the plugin. */
export interface TeamDisableConfirmationInjected {
  hooks: { disableRequest: HostObservable<TeamDisableRequest | null> }
  /** Close the dialog; a warning replaces it with the transient notice instead of ending the request. */
  cancelDisable: (sessionId: SessionId, warning?: string) => void
  disableTeam: (sessionId: SessionId) => Promise<string | null>
}

/** Overlay props, independent of the composer control lifetime. */
export type TeamDisableConfirmationProps = PropsRuntime<'conversation.input.overlay'>
  & InjectFace<TeamDisableConfirmationInjected> & PropsLocale<typeof NS>

/**
 * Render the requested confirmation outside the composer control.
 * @param props - request observation, command callbacks, and localized text.
 * @returns the confirmation, or nothing when no request is pending.
 */
export function TeamDisableConfirmation(props: TeamDisableConfirmationProps) {
  const request = props.useDisableRequest(value => value)
  if (request === null) return null
  if (request.warning !== undefined) {
    return <Toast key={request.sessionId} text={request.warning} icon={<IconWarningOutlineRegular />}
      onDone={() => { props.cancelDisable(request.sessionId) }} />
  }
  return <DisableConfirmationForm key={request.sessionId} sessionId={request.sessionId}
    cancelDisable={props.cancelDisable} disableTeam={props.disableTeam} t={props.t} />
}

/** One confirmation keeps its failure visible until retry or cancellation. */
function DisableConfirmationForm({ sessionId, cancelDisable, disableTeam, t }: {
  sessionId: SessionId
  cancelDisable: TeamDisableConfirmationInjected['cancelDisable']
  disableTeam: TeamDisableConfirmationInjected['disableTeam']
  t: TeamDisableConfirmationProps['t']
}) {
  const [state, setState] = useState<{ kind: 'ready' | 'saving' } | { kind: 'failed'; message: string }>({ kind: 'ready' })
  const saving = state.kind === 'saving'
  const cancel = useCallback((): void => {
    if (!saving) cancelDisable(sessionId)
  }, [cancelDisable, saving, sessionId])
  const confirm = useCallback((): void => {
    if (saving) return
    setState({ kind: 'saving' })
    void disableTeam(sessionId).then((warning) => {
      if (warning === null) cancelDisable(sessionId)
      else cancelDisable(sessionId, warning)
    }, (error: unknown) => {
      setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
    })
  }, [cancelDisable, disableTeam, saving, sessionId])
  return (
    <Modal open title={t('disable.title')} closeLabel={t('disable.cancel')} onClose={cancel}
      {...(css.content === undefined ? {} : { contentClassName: css.content })}
      footer={(
        <>
          <Button variant="outline" disabled={saving} data-modal-autofocus onClick={cancel}>{t('disable.cancel')}</Button>
          <Button variant="primary" disabled={saving} onClick={confirm}>{t('disable.confirm')}</Button>
        </>
      )}
    >
      <div className={css.copy}>
        <p>{t('disable.description')}</p>
      </div>
      {state.kind === 'failed' && <p role="alert" className={css.error}>{t('mode.failed', { message: state.message })}</p>}
    </Modal>
  )
}
