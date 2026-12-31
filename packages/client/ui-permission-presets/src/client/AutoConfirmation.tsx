/**
 * Auto mode's content in the permission confirmation: the review model with a
 * link to its setting, and the token cost of reviewing with the
 * conversation's model.
 */
import type { ReactNode } from 'react'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type { AuxiliaryTaskPreference } from '@qilin-agent/auxiliary-model/types'
import type { ConfigFormSnapshot } from '@qilin-agent/client-ui-settings/client'
import type { ModelCatalog } from '@qilin-agent/api-session-controller/types'
import type { PERMISSION_ACCESS_NS } from './locales.ts'
import css from './AutoConfirmation.module.css'

/** Shared auxiliary-model value fields the review model row reads. */
export interface SharedModelPreference {
  readonly model?: { readonly provider: string; readonly model: string } | 'automatic'
}

/** Catalog state the review model name resolves from. */
export interface AutoConfirmationCatalogState {
  readonly value: ModelCatalog | null
}

/** Business face of the confirmation content. */
export interface AutoConfirmationInjected {
  readonly hooks: {
    readonly settings: HostObservable<ConfigFormSnapshot<AuxiliaryTaskPreference>>
    readonly shared: HostObservable<ConfigFormSnapshot<SharedModelPreference>>
    readonly catalog: HostObservable<AutoConfirmationCatalogState>
    /** Whether the current Peer can open the Plugins page; bound as `useSettingsNavigation`. */
    readonly settingsNavigation: HostObservable<boolean>
  }
  /** Open Auto mode settings on the Plugins page; call only while `settingsNavigation` holds. */
  readonly openSettings: () => void
}

/** Full props of the confirmation content. */
export type AutoConfirmationProps = Pick<PropsRuntime<'permission.confirmation.content'>, 'dismiss' | 'target'>
  & InjectFace<AutoConfirmationInjected> & PropsLocale<typeof PERMISSION_ACCESS_NS>

/** A missing override follows the current conversation, even with a fixed shared model. */
function routeOf(snapshot: ConfigFormSnapshot<AuxiliaryTaskPreference>) {
  if (snapshot.status !== 'ready' || snapshot.value === undefined) return undefined
  return snapshot.value.model ?? 'primary'
}

function ModelName({ route, useShared, useCatalog, t }: {
  readonly route: Exclude<NonNullable<AuxiliaryTaskPreference['model']>, 'primary'>
} & Pick<AutoConfirmationProps, 'useShared' | 'useCatalog' | 't'>): ReactNode {
  const shared = useShared(snapshot => snapshot.status === 'ready' ? snapshot.value?.model : undefined)
  return useCatalog(({ value }) => {
    const choice = route === 'auxiliary' ? shared : route
    const model = choice === 'automatic' ? value?.auxiliaryAutomatic : choice
    if (!model) return t('auto.confirm.auxiliaryModel')
    if (model === 'primary') return t('auto.confirm.sessionModel')
    const group = value?.groups.find(entry => entry.id === model.provider)
    return group?.models.find(entry => entry.id === model.model)?.name ?? model.model
  })
}

/**
 * Render the review model row and the cost note of the Auto confirmation.
 * @param props - the dialog's dismissal and target, the settings, catalog, and navigation hooks, and copy.
 * @returns the content; the row is absent while the settings are unknown, and its action while the
 * Plugins page is unreachable or would open behind the settings dialog.
 */
export function AutoConfirmation({
  dismiss, target, openSettings, useSettings, useShared, useCatalog, useSettingsNavigation, t,
}: AutoConfirmationProps): ReactNode {
  const route = useSettings(routeOf)
  // A default is chosen inside the settings dialog, which would stay open over the Plugins page.
  const navigable = useSettingsNavigation(present => present) && target === 'session'
  // The dialog covers the page, so it closes without switching modes before the settings open.
  const open = (): void => {
    dismiss()
    openSettings()
  }
  return (
    <div className={css.content} data-auto-review-confirmation="">
      {route !== undefined && (
        <div className={css.model}>
          <span className={css.modelText}>
            <span className={css.modelLabel}>{t('auto.confirm.reviewModel')}</span>
            <span className={css.modelName}>
              {route === 'primary'
                ? t('auto.confirm.sessionModel')
                : <ModelName route={route} useShared={useShared} useCatalog={useCatalog} t={t} />}
            </span>
          </span>
          {navigable && (
            <button type="button" className={css.settings} onClick={open}>
              {t('auto.confirm.settings')}
            </button>
          )}
        </div>
      )}
      <p className={css.cost}>{t('auto.confirm.cost')}</p>
    </div>
  )
}
