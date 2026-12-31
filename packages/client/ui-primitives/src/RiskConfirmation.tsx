/**
 * Controlled risk acknowledgement dialog shared by product surfaces that
 * must gate a sensitive action behind an explicit checkbox.
 */
import type { ReactNode } from 'react'
import { Button } from './Button.tsx'
import { IconWarningOutlineRegular } from './icons/index.tsx'
import { Modal } from './Modal.tsx'
import css from './RiskConfirmation.module.css'

/** Caller-controlled checkbox, below the acknowledgement, that opts out of later confirmations. */
export interface RiskConfirmationRemember {
  /** Localized checkbox label. */
  readonly label: string
  readonly checked: boolean
  readonly onChange: (checked: boolean) => void
}

/** Controlled props for {@link RiskConfirmation}. */
export interface RiskConfirmationProps {
  open: boolean
  title: string
  description: string
  /** Optional middle content rendered between the description and the acknowledgement checkbox. */
  children?: ReactNode | undefined
  acknowledgeLabel: string
  /** Optional opt-out checkbox; it does not gate the confirm button, and the caller applies it on confirm. */
  remember?: RiskConfirmationRemember | undefined
  cancelLabel: string
  closeLabel: string
  confirmLabel: string
  acknowledged: boolean
  disabled?: boolean
  onAcknowledgedChange: (acknowledged: boolean) => void
  onCancel: () => void
  onConfirm: () => void
}

/**
 * Render one in-page confirmation whose primary action is unavailable until
 * the caller-controlled acknowledgement is checked.
 * @param props - Controlled dialog copy, optional middle content, checkbox state, and callbacks.
 * @returns The warning modal element.
 */
export function RiskConfirmation({
  open,
  title,
  description,
  children,
  acknowledgeLabel,
  remember,
  cancelLabel,
  closeLabel,
  confirmLabel,
  acknowledged,
  disabled = false,
  onAcknowledgedChange,
  onCancel,
  onConfirm,
}: RiskConfirmationProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      closeLabel={closeLabel}
      className={css.confirmation ?? ''}
      contentClassName={css.confirmationContent ?? ''}
      footer={(
        <>
          <Button variant="outline" className={css.modalAction} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant="primary"
            className={css.confirmAction}
            disabled={disabled || !acknowledged}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </>
      )}
    >
      <div className={css.warning}>
        <IconWarningOutlineRegular size={18} className={css.warningIcon} />
        <p>{description}</p>
      </div>
      {children}
      <label className={css.acknowledgement}>
        <input
          type="checkbox"
          checked={acknowledged}
          disabled={disabled}
          data-modal-autofocus
          onChange={(event) => { onAcknowledgedChange(event.currentTarget.checked) }}
        />
        <span>{acknowledgeLabel}</span>
      </label>
      {remember !== undefined && (
        <label className={css.remember}>
          <input
            type="checkbox"
            checked={remember.checked}
            disabled={disabled}
            onChange={(event) => { remember.onChange(event.currentTarget.checked) }}
          />
          <span>{remember.label}</span>
        </label>
      )}
    </Modal>
  )
}
