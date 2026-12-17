/** The application preview layer: each displayed capture in its own floating panel above the application. */
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@qilin-agent/client-ui-slots'
import type { CastLayerInjected } from './mount.ts'
import { Panel } from './Panel.tsx'
import css from './FloatLayer.module.css'

/** Props of the `shell.overlay` preview layer. */
export type FloatLayerProps = PropsRuntime<'shell.overlay'> & PropsRenderSlots<'app-cast.overlay'> & PropsLocale<'appCast'> & InjectFace<CastLayerInjected>

function whole<T>(value: T): T {
  return value
}

/**
 * Draw one panel per displayed capture in a layer portalled to the document body, so the panels stack above the
 * application frame and the right Sidebar's floating panels. Panels keep their DOM order; raising one changes only
 * its stacking rank.
 * @param props Captures, panel records, the document portal, copy and the layer operations.
 * @returns The layer, or nothing while no capture is displayed.
 */
/**
 * Renders children directly under the document body. Upstream injects a document
 * portal through standard props; QiLin's renderer does not provide one yet, so
 * the layer supplies its own.
 */
function BodyPortal({ children }: { children: ReactNode }): ReactNode {
  return createPortal(children, document.body)
}

export function FloatLayer(props: FloatLayerProps): ReactNode {
  const { useWindows, useFloats, t, raise, move, resize, dismiss, retry, openPermissions, attach, reducedMotion, renderSlot } = props
  const windows = useWindows(whole)
  const { bounds, panels } = useFloats(whole)
  const shown = panels.flatMap((panel) => {
    const state = windows.find(item => item.id === panel.id)
    return state === undefined ? [] : [{ panel, state }]
  })
  if (shown.length === 0) return null
  const stacking = panels.toSorted((a, b) => a.layer - b.layer)
  return (
    <BodyPortal>
      <div className={css.layer}>
        {shown.map(({ panel, state }) => (
          <Panel key={panel.id} state={state} panel={panel} bounds={bounds} depth={stacking.indexOf(panel) + 1}
            {...{ renderSlot, t, raise, move, resize, dismiss, retry, openPermissions, attach, reducedMotion }} />
        ))}
      </div>
    </BodyPortal>
  )
}
