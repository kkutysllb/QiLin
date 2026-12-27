/** Conversation-scoped Agent Teams control beside the composer permission chip. */
import { useCallback, useState } from 'react'
import { IconAgentsOutlineRegular, Switch } from '@qilin-agent/client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-conversation/client'
import type { NS } from './locales.ts'
import css from './TeamModeControl.module.css'

/** Save the conversation-level Team mode through the mounted agentTeams bridge. */
export interface TeamModeControlInjected {
  /** Save one Session selection; null means success, otherwise a localized warning about the new-Session default. */
  selectTeamMode: (enabled: boolean) => Promise<string | null>
  /** Open the Session-targeted disable confirmation when the conversation has used a model. */
  requestDisableConfirmation: () => void
}

/** Complete props derived from the composer team slot, injected callbacks, and locale. */
export type TeamModeControlProps = PropsRuntime<'conversation.input.team'>
  & InjectFace<TeamModeControlInjected> & PropsLocale<typeof NS>

/** Read the saved Team mode from the shared Session projection. */
function useTeamMode(props: Pick<TeamModeControlProps, 'sessionId' | 'useSessions'>): 'off' | 'on' | undefined {
  return props.useSessions(state => (state.projectionsBySession[props.sessionId]?.values.agentTeam)?.mode)
}

/**
 * Render the Team collaboration icon label and switch for a Lead conversation.
 * Addressed and listed subagent Sessions render nothing: collaboration belongs to the Lead.
 * @param props - Session projection, composer lock, write callbacks, and locale.
 * @returns the control, or null when Team mode is unavailable for this Session.
 */
export function TeamModeControl(props: TeamModeControlProps) {
  const addressedChild = props.useSession(snapshot => snapshot.subagent !== null)
  const listedChild = props.useSessions(state => state.byId[props.sessionId]?.origin === 'subagent')
  if (addressedChild || listedChild) return null
  return <RootTeamModeControl {...props} />
}

/** Read and change the persisted mode for one root Session. */
function RootTeamModeControl(props: TeamModeControlProps) {
  const { sessionId, locked, selectTeamMode, requestDisableConfirmation, t } = props
  const mode = useTeamMode(props)
  // A missing modelSelection projection means the Host has not published the
  // conversation controls yet; keep the switch disabled until it does.
  const modelSelection = props.useSessions(state => state.projectionsBySession[sessionId]?.values.modelSelection)
  const lastUsed = modelSelection?.lastUsed ?? null
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const select = useCallback((enabled: boolean): void => {
    if (!enabled && modelSelection !== undefined && lastUsed !== null) {
      requestDisableConfirmation()
      return
    }
    setPending(true)
    setError(null)
    void selectTeamMode(enabled).then((warning) => {
      if (warning !== null) setError(warning)
    }, (reason: unknown) => {
      setError(t('mode.failed', { message: reason instanceof Error ? reason.message : String(reason) }))
    }).finally(() => { setPending(false) })
  }, [lastUsed, modelSelection, requestDisableConfirmation, selectTeamMode, t])
  if (mode === undefined) return null
  return (
    <div className={css.control} role="group" aria-label={t('command.title')} title={t('mode.description')}>
      <span className={css.label}>
        <span className={css.icon} aria-hidden><IconAgentsOutlineRegular /></span>
        <span className={css.text}>{t('mode.controlLabel')}</span>
      </span>
      <Switch
        className={css.toggle}
        checked={mode === 'on'}
        disabled={locked || pending || modelSelection === undefined}
        label={t('mode.label')}
        onChange={select}
      />
      {error !== null && <span role="alert" className={css.error}>{error}</span>}
    </div>
  )
}
