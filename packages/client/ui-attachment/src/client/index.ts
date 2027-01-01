import type {} from '@qilin-agent/client-ui-context-menu/client'
/** Browser attachment plugin: fills conversation's composer and image slots. */
import type { Context as ClientContext } from '@qilin-agent/kylin'
import type {} from '@qilin-agent/client-ui-chat/client'
import type {} from '@qilin-agent/client-ui-conversation/client'
import type {} from '@qilin-agent/client-ui-renderer/client'
import type {} from '@qilin-agent/client-ui-tool/client'
import type {} from '@qilin-agent/client-ui-trajectory/client'
import { ComposerAttachments } from './ComposerAttachments.tsx'
import { MessageImages, MessageImagesContent } from './MessageImages.tsx'

/** Slot registry required by this presentation plugin. */
export const inject = ['slots']

/** Register attachment presentation without exporting React components as package values. */
export function apply(ctx: ClientContext): void {
  // The shared gallery Factory; dragging images out stays inert until a
  // file-transfer plugin provides actions (QiLin ships none today).
  ctx.slots.registerFactory({
    name: 'conversation.images.content', scope: 'root', locale: 'conversation',
    inject: () => ({
      fileDrag: {
        prepare: () => Promise.resolve({ start: () => false, release: () => {} }),
        reportFailure: () => {},
      },
    }),
  }, MessageImagesContent)
  ctx.slots.inject('conversation.input.attachments', () => ctx.slots.register({
    name: 'conversation.input.attachments',
    locale: 'conversation',
  }, ComposerAttachments))
  ctx.slots.inject('conversation.message.images', () => ctx.slots.register({
    name: 'conversation.message.images',
    locale: 'conversation',
  }, MessageImages))
  // User messages render their own image gallery slot (ordered with pending
  // and local-echo previews), separate from output message images.
  ctx.slots.inject('conversation.chat.user.images', () => ctx.slots.register({
    name: 'conversation.chat.user.images',
    locale: 'conversation',
  }, MessageImages))
  ctx.slots.inject('conversation.trajectory.images', () => ctx.slots.register({
    name: 'conversation.trajectory.images',
    locale: 'conversation',
  }, MessageImages))
  // The tool image gallery reuses the message gallery renderer: its owner
  // carries the same images/loadImage/align share the message arm does.
  ctx.slots.inject('tool.call.images', () => ctx.slots.register({
    name: 'tool.call.images',
    locale: 'conversation',
  }, MessageImages))
}
