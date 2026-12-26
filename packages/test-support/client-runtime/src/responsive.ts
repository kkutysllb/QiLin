/**
 * Fixed browser Hooks for hand-built component props and the Slot test renderer.
 * @module @qilin-agent/client-test-runtime/responsive
 */
import { Service, type Context } from '@qilin-agent/kylin'
import type { GlobalStandardProps } from '@qilin-agent/client-ui-slots'
import type {} from '@qilin-agent/client-ui-plugin-manager/src/client/document-portal.tsx'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-responsive/client'

/** The responsive Hooks every Slot component receives. */
export type ResponsiveStandardProps = Pick<GlobalStandardProps, 'useMediaQuery' | 'useMobile' | 'useDocumentPortal'>

type PortalComponent = ReturnType<ResponsiveStandardProps['useDocumentPortal']>
const InlinePortal: PortalComponent = ({ children }) => children

/** Fixed answers of {@link responsiveHooks}. */
export interface ResponsiveHookOptions {
  /** The `useMobile` answer; false when omitted. */
  readonly mobile?: boolean
  /** The `useMediaQuery` answer for each query; no query matches when omitted. */
  readonly matches?: (query: string) => boolean
  /** The component returned by `useDocumentPortal`; the default renders children inline. */
  readonly portal?: PortalComponent
}

/**
 * Supply responsive Hooks without subscribing to browser events.
 * @param options - fixed answers; omitted fields use the fixture defaults.
 * @returns the responsive standard props with stable hook functions.
 */
export function responsiveHooks(options: ResponsiveHookOptions = {}): ResponsiveStandardProps {
  const { mobile = false, matches = () => false, portal = InlinePortal } = options
  return {
    useMediaQuery: query => matches(query),
    useMobile: () => mobile,
    useDocumentPortal: () => portal,
  }
}

/**
 * Publishes the media-query and device props for the lifetime of the `uiResponsive` stand-in service.
 */
export class StaticUiResponsive extends Service {
  /** Root standard props are published through the Slot registry. */
  static inject = ['slots']

  /**
   * @param ctx - Context the service is provided on.
   * @param options - fixed answers passed to {@link responsiveHooks}.
   */
  constructor(ctx: Context, options: ResponsiveHookOptions = {}) {
    super(ctx, 'uiResponsive')
    const { useMediaQuery, useMobile } = responsiveHooks(options)
    ctx.slots.provideRoot({ props: { useMediaQuery, useMobile } })
  }
}
