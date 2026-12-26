/** Default sent-user-text Factory entry: the shared text projection with Chat's labels. */
import { useMemo } from 'react'
import type { FactoryComponentPropsOf } from '@qilin-agent/client-ui-slots'
import { projectUserText } from '@qilin-agent/client-ui-primitives'

/**
 * Reveal the message a quote names. Every Chat row already carries its node
 * key, so the jump stays inside the rendered flow and does nothing while the
 * quoted message is not loaded.
 * @param source - Chat node key decoded from the quote's marker line.
 */
function revealQuoteSource(source: string): void {
  const row = document.querySelector(`[data-chat-node-key="${source.replace(/["\\]/gu, '\\$&')}"]`)
  if (row === null) return
  row.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

/**
 * Render one sent user text through the shared projection: session mention
 * chips, loaded-skill slash tokens, masked credentials, and quote surfaces.
 * @param props - original text, transform facts, display policy, and locale seat.
 * @returns the projected inline content.
 */
export function UserTextEntry({ text, facts, ellipsis = false, t }:
FactoryComponentPropsOf<'conversation.user.text'>) {
  const quotes = useMemo(() => ({
    labels: { copy: t('quote.copy'), copied: t('quote.copied'), jump: t('quote.jump') },
    onJump: revealQuoteSource,
  }), [t])
  const content = projectUserText(
    text,
    facts.sessionLabels ?? [],
    facts.skillNames ?? [],
    'skill',
    facts.references,
    { reveal: t('secret.reveal'), hide: t('secret.hide') },
    quotes,
  )
  return <span data-user-text-ellipsis={ellipsis || undefined}>{content}</span>
}
