/** Shared rendering of plugin-owned panel row trailing content in the sidebar. */
import type { FactoryComponentPropsOf } from '@qilin-agent/client-ui-slots'
import type {} from './contract/slots.ts'

/**
 * Render the trailing content registered for one panel in its navigation row.
 * @param props - Panel identity, row state, and the authorized child renderer.
 * @returns The matching trailing content, or nothing without a registration.
 */
export function PanelTrailing({ id, wide, active, renderSlot }: FactoryComponentPropsOf<'sidebar.panel.trailing'>) {
  return renderSlot('sidebar.panellist.trailing', { wide, active }, { only: id })
}
