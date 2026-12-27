/**
 * Q9 compatibility shim: the command contract moved to
 * @qilin-agent/client-commands. These type aliases keep the old import
 * specifier working for third-party plugins; remove with the shim after the
 * deprecation window (see docs/upgrade-guide/v0.4.0-alpha.2/client-commands).
 */
export type {
  ActionSpec, CommandContribution, CommandDecoration, CommandPopup, CommandUiContract, CommandUiSpec,
  PopupSearchLabels, PopupSearchMode, PopupSelectSpec, SelectConfirmation, SelectOption, SelectOptionGroup,
} from '@qilin-agent/client-commands/client'
