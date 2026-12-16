/** Text extraction from model content blocks, for shell result evidence. */

import type { ContentBlock } from '@qilin-agent/llm'

/** Options of {@link extractTextContent}. */
export interface ExtractTextContentOptions {
  /** Text between consecutive blocks; defaults to `''`. */
  readonly separator?: string
  /** Trim each text block and skip the ones left empty; defaults to false. */
  readonly trim?: boolean
}

/**
 * Concatenate the `text` of every text block in order, keeping whitespace and empty text blocks and ignoring all other
 * block types without a placeholder.
 * @param content - read-only content blocks.
 * @param options - separator between blocks and per-block trimming.
 * @returns the text, or `''` without text blocks.
 */
export function extractTextContent(content: readonly ContentBlock[], options: ExtractTextContentOptions = {}): string {
  const separator = options.separator ?? ''
  const blocks = options.trim
    ? content.flatMap(block => block.type === 'text' && block.text.trim() !== '' ? [block.text.trim()] : [])
    : content.flatMap(block => block.type === 'text' ? [block.text] : [])
  return blocks.join(separator)
}
