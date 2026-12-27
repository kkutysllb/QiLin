---
kind: upgrade-guide
description: "Chat 纪要内的内容不再继承 --qilin-chat-content-width 与 --qilin-composer-card-max-width；气泡上限是 --qilin-chat-bubble-max-width。"
---

# 从消息列取纪要内容的宽度

[English](guide.md) | 中文

## 变更

插件的样式表过去可以在 Conversation 内任意位置读取 `--qilin-chat-content-width` 与 `--qilin-composer-card-max-width`。Chat 纪要的消息列现在把两者重置为 `initial`，因为窗口、侧栏或宽度把手的每一次变化都会重排整条纪要。在 `conversation.chat.node` 或消息内其他槽位的渲染器里，`var()` 因此取其回退值，没有回退值的声明会被丢弃。

用户气泡的上限有自己的变量：ui-conversation 发布 `--qilin-chat-bubble-max-width`（消息列宽乘 0.702，下限为列宽的 70.2% 或最小宽度），气泡渲染为 `min(var(--qilin-chat-bubble-max-width, calc(748px * 0.702)), 82%)`。消息列之外的贡献仍继承这两个内容宽度变量。

## 迁移

1. 在纪要渲染器的样式表里搜索这两个变量名。
2. 把宽度 `var(--qilin-chat-content-width)` 改为 `100%`：纪要行与消息列同宽。
3. 把跟随用户气泡的上限改为 `min(var(--qilin-chat-bubble-max-width, calc(748px * 0.702)), 82%)`。其他占比写成对行的百分比。
4. 打开一个会话显示你的内容，并拖动纪要旁的宽度把手：你的内容保持其在消息列中的占比。
