---
kind: upgrade-guide
description: "The Conversation scrollport reads scroll marks only on itself; QiLin has no composer overlay mark."
---

# Set Conversation scroll marks on the scrollport

English | [中文](guide.zh.md)

## Change

A `conversation.view` contribution used to be able to set `data-conversation-overscroll` and `data-conversation-scroll-anchor` on its own elements. Attributes inside the View have no effect now: ui-conversation reads both marks only on the scrollport, its `[data-conversation-scroll]` element. The Chat content sets them there in layout effects and removes them in cleanup, so the next View does not inherit them.

QiLin never carried `data-conversation-composer-overlay`. The composer's overlay anchor is `data-composer-overlay` on the input bar's `conversation.input.overlay` slot, which only keeps presses away from the overlay; it is unrelated to Conversation scroll marks and unchanged.

## Migration

1. Move `data-conversation-overscroll` and `data-conversation-scroll-anchor` to the scrollport. In a layout effect, find `element.closest('[data-conversation-scroll]')` and set the attribute under the same condition as before. Remove it in the effect's cleanup.
2. Open a Session and show the View. In the browser's developer tools, the scrollport carries the marks that you set, and loses them when you switch to another View.
