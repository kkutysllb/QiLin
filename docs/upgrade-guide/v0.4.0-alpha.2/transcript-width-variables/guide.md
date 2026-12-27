---
kind: upgrade-guide
description: "Content inside the Chat transcript no longer inherits --qilin-chat-content-width and --qilin-composer-card-max-width; the bubble cap is --qilin-chat-bubble-max-width."
---

# Size transcript content from the message column

English | [中文](guide.zh.md)

## Change

A plugin's stylesheet could read `--qilin-chat-content-width` and `--qilin-composer-card-max-width` anywhere in a Conversation. The message column of the Chat transcript now resets both to `initial`, because every change of the window, a sidebar, or a width handle restyled the whole transcript. In a renderer for `conversation.chat.node` or another slot inside a message, `var()` therefore takes its fallback, and a declaration without a fallback is dropped.

The user's bubble cap is its own variable: ui-conversation publishes `--qilin-chat-bubble-max-width` (the message-column width times 0.702, floored at 70.2% of the column or the minimum width), and the bubble renders `min(var(--qilin-chat-bubble-max-width, calc(748px * 0.702)), 82%)`. Contributions outside the message column still inherit the two content-width variables.

## Migration

1. In the stylesheets of your transcript renderers, search for the two names.
2. Replace a width of `var(--qilin-chat-content-width)` with `100%`: a transcript row is as wide as the message column.
3. Replace a cap that follows the user's bubble with `min(var(--qilin-chat-bubble-max-width, calc(748px * 0.702)), 82%)`. Write any other share as a percentage of the row.
4. Open a Session that shows your content and drag a width handle beside the transcript. Your content keeps its share of the message column.
