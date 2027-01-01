/** Whitespace-preserving text formatting for fitted user-message bubbles. */
import { createContext, useContext, type ReactNode } from 'react'
import css from './UserMessageBubble.module.css'

const MAX_SPLIT_TEXT_LENGTH = 12_000

/**
 * Preserve whitespace that `white-space: pre-line` would collapse. Runs longer than
 * {@link MAX_SPLIT_TEXT_LENGTH} stay one text node so a long message is measured in one range.
 * @param text - Plain text or a reference label inside a fitted bubble.
 * @returns The text with whitespace-only runs wrapped in their own box.
 */
export function fittedText(text: string): ReactNode {
  if (text.length > MAX_SPLIT_TEXT_LENGTH) return <span className={css.unsplit}>{text}</span>
  const parts: ReactNode[] = []
  let start = 0
  for (const match of text.matchAll(/[ \t]{2,}|\t|^ | $/gm)) {
    parts.push(text.slice(start, match.index), <span key={match.index} className={css.spaces}>{match[0]}</span>)
    start = match.index + match[0].length
  }
  if (start === 0) return text
  parts.push(text.slice(start))
  return parts
}

/** Formatter supplied by a fitted bubble to the text projection rendered inside it. */
export const UserTextFit = createContext<(text: string) => ReactNode>(text => text)

/**
 * Render one projected text run through the enclosing fitted bubble's formatter.
 * @param props.text - Plain text or reference label.
 * @returns The formatted inline content.
 */
export function FittedText({ text }: { text: string }): ReactNode {
  const format = useContext(UserTextFit)
  return <>{format(text)}</>
}
