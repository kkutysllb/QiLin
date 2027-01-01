/** Official image gallery Factory and default image Slot adapters. */
import type { FactoryComponentPropsOf } from '@qilin-agent/client-ui-slots'
import type { MessageImagesProps } from '@qilin-agent/client-ui-chat/client'
import { ImageGallery } from '../MessageImage.tsx'
import { messageImageLabels } from './labels.ts'

/**
 * Render the shared gallery through the root-scoped Factory: explicit image
 * sources, authorized loader, layout hints, default copy, and the optional
 * file-transfer actions.
 * @param props - gallery input, injected file transfer, locale seat, and menu hook.
 * @returns the official gallery; no Session binding is needed by this component.
 */
export function MessageImagesContent({
  images, loadImage, align, compact = false, thumbnail = false, inline = false, fileDrag, t, useContextMenu,
}: FactoryComponentPropsOf<'conversation.images.content'>) {
  const { getTriggerProps } = useContextMenu()
  return (
    <ImageGallery
      images={images}
      load={loadImage}
      align={align}
      compact={compact}
      thumbnail={thumbnail}
      inline={inline}
      labels={messageImageLabels(t)}
      fileDrag={fileDrag}
      getTriggerProps={getTriggerProps}
    />
  )
}

/** Historical message-image slot entry. */
export function MessageImages({
  images, loadImage, align, compact = false, thumbnail = false, inline = false, t, useContextMenu,
}: MessageImagesProps) {
  const { getTriggerProps } = useContextMenu()
  return (
    <ImageGallery
      images={images}
      load={loadImage}
      align={align}
      compact={compact}
      thumbnail={thumbnail}
      inline={inline}
      labels={messageImageLabels(t)}
      getTriggerProps={getTriggerProps}
    />
  )
}
