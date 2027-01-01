/** Stateless text-area presentation over the InputBar's borrowed editor. */
import type { CSSProperties, KeyboardEventHandler, ReactNode } from 'react'
import type { LexicalEditor } from 'lexical'
import clsx from 'clsx'
import type { PropsRenderSlots } from '@qilin-agent/client-ui-slots'
import type { InputState } from '../../contract/input.ts'
import { ComposerContentEditable } from './ComposerContentEditable.tsx'
import { DecoratorPortals } from './DecoratorPortals.tsx'

/** Presentation values for the draft inside the InputBar scrollport. */
export interface DraftEditorProps {
  readonly classNames: Readonly<Record<string, string>>
  readonly editor: LexicalEditor | null
  readonly expanded: boolean
  readonly editable: boolean
  readonly editorDisabled: boolean
  readonly phase: InputState['phase'] | 'inert'
  readonly placeholderText: string
  readonly ariaLabel: string
  readonly workspaceTrigger: boolean
  readonly workspacePickerOpen: boolean
  readonly onWorkspaceKeyDown: KeyboardEventHandler<HTMLDivElement>
  readonly hint: string | null
  readonly showPlaceholder: boolean
  readonly renderSlot: PropsRenderSlots<'conversation.input.reference.icon'>['renderSlot']
}

/**
 * Render the editable surface, placeholder, and chip portals.
 * @param props - borrowed editor and presentation values; this component owns no Hooks.
 * @returns the draft content that grows with the text.
 */
export function DraftEditor({
  classNames: css, editor, expanded, editable, editorDisabled, phase, placeholderText, ariaLabel,
  workspaceTrigger, workspacePickerOpen, onWorkspaceKeyDown, hint, showPlaceholder, renderSlot,
}: DraftEditorProps): ReactNode {
  return (
    <div className={css.grow}>
      <ComposerContentEditable
        editor={workspaceTrigger ? null : editor}
        editable={editable}
        enterKeyHint={expanded ? 'enter' : undefined}
        className={clsx(css.input, editorDisabled && css.inputDisabled)}
        data-phase={phase}
        aria-disabled={editorDisabled || undefined}
        data-placeholder={placeholderText}
        // The placeholder was the textarea's accessible name; a div's
        // data attribute is not, so the label restores it.
        aria-label={ariaLabel}
        aria-haspopup={workspaceTrigger ? 'menu' : undefined}
        aria-expanded={workspaceTrigger ? workspacePickerOpen : undefined}
        tabIndex={workspaceTrigger ? 0 : undefined}
        onKeyDown={workspaceTrigger ? onWorkspaceKeyDown : undefined}
        style={hint === null ? undefined : { '--qilin-composer-hint': JSON.stringify(hint) } as CSSProperties}
      />
      {showPlaceholder && (
        <div aria-hidden className={css.placeholder} data-composer-placeholder>
          {placeholderText}
        </div>
      )}
      <DecoratorPortals editor={workspaceTrigger ? null : editor} renderSlot={renderSlot} />
    </div>
  )
}
