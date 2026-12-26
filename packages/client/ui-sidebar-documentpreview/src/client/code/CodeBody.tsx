/**
 * Code body: with the new-preview switch off (the default, and while the Host section is unavailable or loading) the
 * legacy incrementally highlighted CodeBlock renders; with the switch on, read-only code rendering delegates to the
 * `code.viewer` Component Factory, falling back to the plain-text body when the factory is absent or reports a load or
 * mount failure.
 */
import { useCallback, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type {} from '@qilin-agent/client-ui-code-viewer/client'
import { CodeBlock } from '@qilin-agent/client-ui-primitives'
import type { ObservableSnapshot } from '@qilin-agent/client-store'
import type { ConfigFormSnapshot } from '@qilin-agent/client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRenderFactories } from '@qilin-agent/client-ui-slots'
import { parseFileAddress } from '@qilin-agent/util-workspace-path'
import type { DocumentPreviewProps } from '../document/contract.ts'
import { TextBody } from '../text/TextBody.tsx'
import { languageForPath } from './languages.ts'
import type { NewFilePreviewSettings } from './SettingsRow.tsx'
import type {} from './locales.ts'
import css from './CodeBody.module.css'

/** Registration-side switch that selects between the legacy and new code bodies. */
export interface CodeBodyInjected {
  hooks: { newFilePreview: ObservableSnapshot<ConfigFormSnapshot<NewFilePreviewSettings>> }
}

/** Document owner props, this renderer's localized controls, the Factory renderer, and the new-preview switch. */
export type CodeBodyProps = DocumentPreviewProps
  & PropsLocale<'sidebarCodePreview'>
  & PropsRenderFactories
  & InjectFace<CodeBodyInjected>

/**
 * One file's code viewer occurrence; switches to plain text for this address if the editor fails to load or mount.
 * @param props - document contents, display options, and the Factory renderer.
 * @returns the code viewer occurrence, the plain-text fallback, or nothing.
 */
function CodeFile(props: CodeBodyProps & {
  content: Extract<CodeBodyProps['content'], { kind: 'text' }>
  path: string
}): ReactNode {
  const { content, wrap, scrollportRef, path, renderFactorySlot } = props
  const [failed, setFailed] = useState(false)
  const onLoadFailure = useCallback(() => { setFailed(true) }, [])
  // Re-notify the tab scrollport after plain-text rows mount so a pending initial line navigation lands on them.
  useLayoutEffect(() => {
    if (failed) scrollportRef(null)
  }, [failed, scrollportRef])
  if (failed) return <TextBody {...props} />
  return renderFactorySlot('code.viewer', {
    code: content.text,
    path,
    wrap,
    partial: !content.eof,
    scrollportRef,
    onLoadFailure,
  }, {
    fallback: <TextBody {...props} />,
  })
}

/**
 * Render accumulated text pages: the legacy highlighted CodeBlock by default, the `code.viewer` Factory while the
 * new-preview switch is on, and the plain-text fallback when the factory is absent or fails.
 * @param props - accumulated file contents, framework props, and the new-preview switch.
 * @returns legacy code view, code viewer occurrence, plain-text fallback, or nothing for non-text contents.
 */
export function CodeBody(props: CodeBodyProps): ReactNode {
  const enabled = props.useNewFilePreview(snapshot => snapshot).value?.newFilePreview === true
  if (props.content.kind !== 'text') return null
  const file = parseFileAddress(props.resourceAddress)
  if (file === undefined) {
    throw /* plain-error: the document type only routes file addresses here. */ new Error(
      `ui-sidebar-documentpreview: not a file address "${props.resourceAddress}"`)
  }
  if (!enabled) {
    return (
      <div className={css.renderer} data-code-preview data-wrap={props.wrap}>
        <CodeBlock
          className={css.code}
          contentRef={props.scrollportRef}
          code={props.content.text}
          lang={languageForPath(file.path)}
          streaming={!props.content.eof}
          lineNumbers
          copyLabel={props.t('copy')}
          copiedLabel={props.t('copied')}
        />
      </div>
    )
  }
  return <CodeFile key={props.resourceAddress} {...props} content={props.content} path={file.path} />
}
